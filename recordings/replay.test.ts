import { expect, test } from 'bun:test';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { RUN_EXTENSION, decodeRecording } from '../tools/recorded-runs/codec';
import { describeReplayFailure, replayRun } from '../tools/recorded-runs/run';
import { RUN_SOURCES } from '../tools/recorded-runs/sources';

// A bot replay takes about 30 to 40 s locally and CI machines are slower.
const REPLAY_TIMEOUT_MS = 300_000;

test('every stored recording has a source, and every source a recording', () => {
  const stored = readdirSync(import.meta.dir)
    .filter((entry) => entry.endsWith(RUN_EXTENSION))
    .map((entry) => entry.slice(0, -RUN_EXTENSION.length))
    .sort();
  expect(stored).toEqual(RUN_SOURCES.map((source) => source.name).sort());
});

for (const source of RUN_SOURCES) {
  test(
    `recorded run ${source.name} replays without a difference`,
    () => {
      const file = `${import.meta.dir}/${source.name}${RUN_EXTENSION}`;
      if (!existsSync(file))
        throw new Error(
          `No recording for ${source.name}. Run \`bun run record ${source.name}\` to make it.`,
        );
      const recording = decodeRecording(readFileSync(file, 'utf8'));
      expect(recording.config).toEqual(source.config);
      const started = performance.now();
      const result = replayRun(recording);
      const seconds = ((performance.now() - started) / 1000).toFixed(1);
      console.log(`replayed ${source.name}: ${recording.frames.length} frames in ${seconds} s`);
      if (!result.ok) throw new Error(describeReplayFailure(source.name, result));
    },
    REPLAY_TIMEOUT_MS,
  );
}
