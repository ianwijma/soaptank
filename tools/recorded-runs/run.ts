import type { WorldCommand } from '../../src/game/core/commands';
import type { InputFrame } from '../../src/game/core/types';
import type { World } from '../../src/game/simulation/world';
import { fingerprint } from './fingerprint';
import {
  FINGERPRINT_EVERY,
  MAX_RUN_FRAMES,
  checkpointFrames,
  createWorld,
  withoutUndefined,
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
  if (!(options.maxFrames <= MAX_RUN_FRAMES))
    throw new Error(`maxFrames ${options.maxFrames} is above the limit of ${MAX_RUN_FRAMES}`);
  // The recording holds its own copy: the caller changing theirs later changes nothing here.
  // Members that are `undefined` (a creator's `sourceCode`) are left out: the only reader,
  // `tankRosterIdentity`, tests `typeof === 'string'`, so absent and undefined are the same.
  const config = withoutUndefined(structuredClone(runConfig));
  const world = createWorld(config);
  const frames: RecordedFrame[] = [];
  const fingerprints: Fingerprint[] = [];
  let stopped = false;

  // A recording holds each frame's commands beside its input, and a replay applies them first
  // thing in the frame. A command can only be replayed that way if it is issued by the driver
  // before the frame, so any other (in a frame, `onFrame`, `reached`, after the loop) is
  // refused, and so is one issued by a driver that then stops (it belongs to no frame). This
  // wraps only this run's private world, never the one `replayRun` builds; calling
  // `World.prototype.command` directly is out of scope.
  let driving = false;
  let issued = 0;
  const issue = world.command.bind(world);
  world.command = (command) => {
    if (!driving)
      throw new Error('A recorded run takes commands only from the driver, before a frame');
    issued++;
    // Absent and undefined members are the same to the World; the record holds the absent form.
    return issue(withoutUndefined(command));
  };

  while (frames.length < options.maxFrames) {
    issued = 0;
    driving = true;
    let choice: ReturnType<Driver>;
    try {
      choice = driver(world, frames.length);
    } finally {
      driving = false;
    }
    if (choice === 'stop') {
      if (issued)
        throw new Error(
          `The driver issued a command and then stopped at frame ${frames.length}; the command belongs to no frame`,
        );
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
        // A driver may go on changing its input object: the frame keeps its own copy.
        input: structuredClone(choice),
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
      `Recorded run did not reach its end state after ${frames.length} frames (${stopped ? 'the driver stopped' : 'the frame limit'}): mode ${world.mode}, level ${world.progression.level}, life ${world.player.life}, growth ${world.growth}`,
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

export interface ReplayOptions {
  /** Called after each replayed frame, with the number of frames replayed so far. */
  onFrame?: (world: World, frame: number) => void;
  /**
   * Called for every checkpoint compared, the differing one included, with the frame count, the
   * stored fingerprint and the one this replay computed.
   */
  onCheckpoint?: (frame: number, expected: string, actual: string) => void;
  /** Called once with the final world, when the whole replay had no difference. */
  onEnd?: (world: World) => void;
}

export interface ReplayAsyncOptions extends ReplayOptions {
  /** Yield after this many frames; the default is 50. */
  yieldEvery?: number;
  /**
   * Waits for a task boundary; the default is a zero-delay timeout. It may reject to abandon the
   * replay: the returned promise then rejects with the same error.
   */
  yieldNow?: () => Promise<void>;
}

/**
 * The one implementation of a replay. It runs one frame per step and yields the number of frames
 * replayed, so a caller can pause between frames; its return value is the result. `replayRun`
 * and `replayRunAsync` only drive it, so they cannot drift apart. A recording that is not
 * consistent throws on the first step.
 */
function* replaySteps(
  recording: Recording,
  options: ReplayOptions,
): Generator<number, ReplayResult, undefined> {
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
    options.onFrame?.(world, count);
    if (fingerprints[next]?.frame === count) {
      const expected = fingerprints[next++].value,
        actual = fingerprint(world);
      options.onCheckpoint?.(count, expected, actual);
      if (actual !== expected)
        return { ok: false, frame: count, expected, actual, lastMatchingFrame };
      lastMatchingFrame = count;
    }
    yield count;
  }
  options.onEnd?.(world);
  return { ok: true, frames: frames.length };
}

export function replayRun(recording: Recording, options: ReplayOptions = {}): ReplayResult {
  const steps = replaySteps(recording, options);
  for (let step = steps.next(); ; step = steps.next()) if (step.done) return step.value;
}

/** The same replay as `replayRun`, but it lets other tasks run every `yieldEvery` frames. */
export async function replayRunAsync(
  recording: Recording,
  options: ReplayAsyncOptions = {},
): Promise<ReplayResult> {
  const { yieldEvery = 50, yieldNow = () => new Promise<void>((r) => setTimeout(r, 0)) } = options;
  if (!(yieldEvery >= 1)) throw new Error(`yieldEvery ${yieldEvery} must be at least 1`);
  const steps = replaySteps(recording, options);
  for (let step = steps.next(); ; step = steps.next()) {
    if (step.done) return step.value;
    if (step.value % yieldEvery === 0) await yieldNow();
  }
}

/** One line for a failing replay. */
export function describeReplayFailure(name: string, result: ReplayResult): string {
  if (result.ok) return `Recorded run ${name} replays without a difference.`;
  return `Recorded run ${name} differs at frame ${result.frame} (last matching fingerprint at frame ${result.lastMatchingFrame}). Re-record on purpose with \`bun run record\` and say why in the pull request.`;
}
