import type { WorldCommand } from '../../src/game/core/commands';
import type { InputFrame } from '../../src/game/core/types';
import type { World } from '../../src/game/simulation/world';
import { fingerprint } from './fingerprint';
import {
  FINGERPRINT_EVERY,
  checkpointFrames,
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
  structuredClone(commands) as WorldCommand[];

export function recordRun(runConfig: RunConfig, driver: Driver, options: RecordOptions): Recording {
  // The recording holds its own copy: the caller changing theirs later changes nothing here.
  const config = structuredClone(runConfig);
  const world = createWorld(config);
  const frames: RecordedFrame[] = [];
  const fingerprints: Fingerprint[] = [];
  let stopped = false;

  // A recording holds each frame's commands beside its input, and a replay applies them first
  // thing in the frame. Two kinds of command cannot be replayed that way, so they are refused:
  // one issued while a frame runs (the World applies it after the frame but files it under the
  // next), and one issued by a driver that then stops (it belongs to no frame). This wraps
  // only this run's private world, never the one `replayRun` builds.
  let inFrame = false;
  let issued = 0;
  const issue = world.command.bind(world);
  world.command = (command) => {
    if (inFrame)
      throw new Error(
        'A recorded run cannot take a command issued during a frame (from a World callback); issue it from the driver',
      );
    issued++;
    return issue(command);
  };
  const frame = (run: () => void) => {
    inFrame = true;
    try {
      run();
    } finally {
      inFrame = false;
    }
  };

  while (frames.length < options.maxFrames) {
    issued = 0;
    const choice = driver(world, frames.length);
    if (choice === 'stop') {
      if (issued)
        throw new Error(
          `The driver issued a command and then stopped at frame ${frames.length}; the command belongs to no frame`,
        );
      stopped = true;
      break;
    }
    if (choice === 'artwork') {
      frame(() => world.artworkFrame());
      frames.push({ kind: 'artwork', commands: copyCommands(world.lastStepCommands) });
    } else {
      frame(() => world.step(choice));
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
  const { frames, fingerprints } = recording;
  const expected = checkpointFrames(frames.length);
  for (let i = 0; i < Math.max(expected.length, fingerprints.length); i++) {
    const want = expected[i],
      have = fingerprints[i]?.frame;
    if (want === have) continue;
    throw new Error(
      want !== undefined && (have === undefined || want < have)
        ? `Checkpoint at frame ${want} is missing (${frames.length} frames)`
        : `Unexpected checkpoint at frame ${have} (${frames.length} frames; expected ${want === undefined ? 'none' : `one at ${want}`})`,
    );
  }
  const world = createWorld(recording.config);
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
  return { ok: true, frames: frames.length };
}

/** One line for a failing replay. */
export function describeReplayFailure(name: string, result: ReplayResult): string {
  if (result.ok) return `Recorded run ${name} replays without a difference.`;
  return `Recorded run ${name} differs at frame ${result.frame} (last matching fingerprint at frame ${result.lastMatchingFrame}). Re-record on purpose with \`bun run record\` and say why in the pull request.`;
}
