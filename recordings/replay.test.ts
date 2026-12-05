import { afterAll, expect, test } from 'bun:test';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { World } from '../src/game/simulation/world';
import { RUN_EXTENSION, decodeRecording } from '../tools/recorded-runs/codec';
import { describeReplayFailure, replayRun } from '../tools/recorded-runs/run';
import { RUN_SOURCES } from '../tools/recorded-runs/sources';

// A bot replay takes about 30 to 40 s locally and CI machines are slower.
const REPLAY_TIMEOUT_MS = 300_000;

// One aligned table at the end instead of a line in the middle of each test's output.
const timings: { name: string; frames: number; seconds: number }[] = [];
afterAll(() => {
  if (!timings.length) return;
  const width = Math.max(...timings.map((row) => row.name.length));
  const total = timings.reduce((sum, row) => sum + row.seconds, 0);
  console.log(
    [
      `replayed ${timings.length} recorded runs in ${total.toFixed(1)} s`,
      ...timings.map(
        (row) =>
          `  ${row.name.padEnd(width)}  ${String(row.frames).padStart(7)} frames  ${row.seconds.toFixed(1).padStart(5)} s`,
      ),
    ].join('\n'),
  );
});

test('every stored recording has a source, and every source a recording', () => {
  const stored = readdirSync(import.meta.dir)
    .filter((entry) => entry.endsWith(RUN_EXTENSION))
    .map((entry) => entry.slice(0, -RUN_EXTENSION.length))
    .sort();
  expect(stored).toEqual(RUN_SOURCES.map((source) => source.name).sort());
});

for (const source of RUN_SOURCES) {
  // disabled until replays check outcomes, not frames — see #145
  test.skip(
    `recorded run ${source.name} replays without a difference`,
    () => {
      const file = join(import.meta.dir, `${source.name}${RUN_EXTENSION}`);
      if (!existsSync(file))
        throw new Error(
          `No recording for ${source.name}. Run \`bun run record ${source.name}\` to make it.`,
        );
      const recording = decodeRecording(readFileSync(file, 'utf8'));
      expect(recording.config).toEqual(source.config);
      const end: { world?: World } = {};
      // The same `observe` as when recording sees every replayed frame, so the facts are kept.
      const { observe, reached } = source.start();
      const started = performance.now();
      const result = replayRun(recording, {
        onFrame: observe,
        onEnd: (world) => (end.world = world),
      });
      const seconds = (performance.now() - started) / 1000;
      timings.push({ name: source.name, frames: recording.frames.length, seconds });
      if (!result.ok) throw new Error(describeReplayFailure(source.name, result));
      // A replay that matches its fingerprints is not yet the run: it must also reach the end.
      expect(recording.frames.length).toBeGreaterThan(0);
      expect(recording.frames.length).toBeLessThanOrEqual(source.maxFrames);
      if (!end.world || !reached(end.world))
        throw new Error(
          `Recorded run ${source.name} replays but does not reach its end state; re-record with \`bun run record ${source.name}\` and check the run.`,
        );
    },
    REPLAY_TIMEOUT_MS,
  );
}
