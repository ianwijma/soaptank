import type { WorldCommand } from '../../src/game/core/commands';
import type { InputFrame } from '../../src/game/core/types';
import type { World } from '../../src/game/simulation/world';
import { fingerprint } from './fingerprint';
import {
  FINGERPRINT_EVERY,
  createWorld,
  type Fingerprint,
  type RecordedFrame,
  type Recording,
  type RunConfig,
} from './recording';

/**
 * Looks at the world before each frame. It may issue choices only through `world.command`, and
 * answers with the frame's input, or `'artwork'` for an artwork-only frame, or `'stop'`.
 */
export type Driver = (world: World, frame: number) => InputFrame | 'artwork' | 'stop';

export interface RecordOptions {
  /** The run ends here if the driver has not stopped it. */
  maxFrames: number;
  /** When given, the run fails unless this holds at the end (for example, the run was won). */
  reached?: (world: World) => boolean;
  /** Called after each frame, for progress. */
  onFrame?: (world: World, frame: number) => void;
}

const copyCommands = (commands: readonly WorldCommand[]) =>
  JSON.parse(JSON.stringify(commands)) as WorldCommand[];

export function recordRun(config: RunConfig, driver: Driver, options: RecordOptions): Recording {
  const world = createWorld(config);
  const frames: RecordedFrame[] = [];
  const fingerprints: Fingerprint[] = [];
  let stopped = false;
  while (frames.length < options.maxFrames) {
    const choice = driver(world, frames.length);
    if (choice === 'stop') {
      stopped = true;
      break;
    }
    if (choice === 'artwork') {
      world.artworkFrame();
      frames.push({ kind: 'artwork', commands: copyCommands(world.lastStepCommands) });
    } else {
      world.step(choice);
      frames.push({
        kind: 'step',
        input: { ...choice, aim: { x: choice.aim.x, y: choice.aim.y } },
        commands: copyCommands(world.lastStepCommands),
      });
    }
    world.drainEvents();
    if (frames.length % FINGERPRINT_EVERY === 0)
      fingerprints.push({ frame: frames.length, value: fingerprint(world) });
    options.onFrame?.(world, frames.length);
  }
  if (frames.length && frames.length % FINGERPRINT_EVERY !== 0)
    fingerprints.push({ frame: frames.length, value: fingerprint(world) });
  if (options.reached && !options.reached(world))
    throw new Error(
      `Recorded run did not reach its end state after ${frames.length} frames (${stopped ? 'the driver stopped' : 'the frame limit'}): mode ${world.mode}, level ${world.progression.level}, life ${world.player.life}`,
    );
  return { config, frames, fingerprints };
}

export type ReplayResult =
  | { ok: true; frames: number }
  | {
      ok: false;
      /** The first checkpoint that differs, as a frame count. */
      frame: number;
      expected: string;
      actual: string;
      /** The latest checkpoint before it that matched; 0 is the start of the run. */
      lastMatchingFrame: number;
    };

export function replayRun(recording: Recording): ReplayResult {
  const world = createWorld(recording.config);
  const { frames, fingerprints } = recording;
  let next = 0,
    lastMatchingFrame = 0;
  for (let index = 0; index < frames.length; index++) {
    const frame = frames[index];
    if (frame.kind === 'artwork') world.artworkFrame(frame.commands);
    else world.step(frame.input, frame.commands);
    world.drainEvents();
    const count = index + 1;
    if (fingerprints[next]?.frame !== count) continue;
    const expected = fingerprints[next++].value,
      actual = fingerprint(world);
    if (actual !== expected)
      return { ok: false, frame: count, expected, actual, lastMatchingFrame };
    lastMatchingFrame = count;
  }
  if (next < fingerprints.length)
    throw new Error(
      `Fingerprint at frame ${fingerprints[next].frame} is not on a frame of the run (${frames.length} frames)`,
    );
  return { ok: true, frames: frames.length };
}

/** One line for a failing replay. */
export function describeReplayFailure(name: string, result: ReplayResult): string {
  if (result.ok) return `Recorded run ${name} replays without a difference.`;
  return `Recorded run ${name} differs at frame ${result.frame} (last matching fingerprint at frame ${result.lastMatchingFrame}). Re-record on purpose with \`bun run record\` and say why in the pull request.`;
}
