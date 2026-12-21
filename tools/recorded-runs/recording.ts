import type { WorldCommand } from '../../src/game/core/commands';
import type { EnemySources } from '../../src/game/core/enemy-sources';
import type { InputFrame, TankDesign } from '../../src/game/core/types';
import { World } from '../../src/game/simulation/world';

/** Everything that builds the World of a run. No setting changes a rule, so none is kept. */
export interface RunConfig {
  seed: number;
  /** The custom enemy and avatar designs. */
  localTanks: TankDesign[];
  /** The starting progression. */
  history: TankDesign[];
  secondaryHelpSeen: boolean;
  /**
   * The run's enemy sources. A config without them (every recording made before sources existed)
   * reads as the choice such a run had: its `localTanks`, if any, mixed in. The text has the key
   * only when the config has it, so those recordings keep their text.
   */
  enemySources?: EnemySources;
  /** True for a run in the test arena; left out otherwise. */
  arena?: true;
  /** True for a run of the photoreal test's planned transit (`World.journey`); left out otherwise. */
  journey?: true;
  /**
   * True for a run made with the preview developer tools on, which accept `dev-*` commands; left
   * out otherwise, so every older recording keeps its text and replays with the tools off.
   */
  devTools?: true;
}

export type RecordedFrame =
  | { kind: 'step'; input: InputFrame; commands: WorldCommand[] }
  | { kind: 'artwork'; commands: WorldCommand[] };

export interface Fingerprint {
  /** The number of frames run when it was taken. */
  frame: number;
  value: string;
}

/** A run as plain data: how it starts, every frame that moved the world, and checkpoints. */
export interface Recording {
  config: RunConfig;
  frames: RecordedFrame[];
  fingerprints: Fingerprint[];
}

/** A fingerprint is taken after every frame whose count is a multiple of this, and at the end. */
export const FINGERPRINT_EVERY = 50;

/** A recording longer than this is refused, when it is made, written and read. */
export const MAX_RUN_FRAMES = 10_000_000;

/**
 * A copy of plain objects and arrays without the members whose value is `undefined`, which the
 * text cannot hold. An `undefined` array element stays: it cannot be left out without moving
 * the others, and the encoder refuses it.
 */
export function withoutUndefined<T>(value: T): T {
  if (Array.isArray(value)) return value.map((item) => withoutUndefined(item)) as T;
  if (typeof value === 'object' && value !== null) {
    const proto = Object.getPrototypeOf(value);
    if (proto !== Object.prototype && proto !== null) return value;
    const copy: Record<string, unknown> = {};
    for (const [key, member] of Object.entries(value))
      if (member !== undefined) copy[key] = withoutUndefined(member);
    return copy as T;
  }
  return value;
}

/**
 * The frame counts that carry a checkpoint in a run of `frameCount` frames: every multiple of
 * `FINGERPRINT_EVERY`, and the end of the run. A recording with any other schedule is damaged.
 */
export function checkpointFrames(frameCount: number): number[] {
  const frames: number[] = [];
  for (let frame = FINGERPRINT_EVERY; frame <= frameCount; frame += FINGERPRINT_EVERY)
    frames.push(frame);
  if (frameCount > 0 && frameCount % FINGERPRINT_EVERY !== 0) frames.push(frameCount);
  return frames;
}

/** The only place a recording makes a World. The config is copied, so a run cannot change it. */
export function createWorld(config: RunConfig): World {
  const world = new World(
    structuredClone(config.localTanks),
    structuredClone(config.history),
    config.seed,
    undefined,
    undefined,
    undefined,
    undefined,
    config.secondaryHelpSeen,
    config.arena,
    structuredClone(config.enemySources),
    config.journey ? { journey: true } : undefined,
  );
  // Recording and replay both come through here, so both honour what the config says.
  if (config.devTools) world.devTools = true;
  return world;
}
