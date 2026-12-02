import type { WorldCommand } from '../../src/game/core/commands';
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
  return new World(
    structuredClone(config.localTanks),
    structuredClone(config.history),
    config.seed,
    undefined,
    undefined,
    undefined,
    undefined,
    config.secondaryHelpSeen,
  );
}
