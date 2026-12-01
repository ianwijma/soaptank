import type { TankDesign } from './types';

/**
 * A choice made outside the per-step input, as plain serialisable data. `World.command` is the
 * one way the browser changes state a rule reads, so that each step's input and commands can be
 * recorded.
 */
export type WorldCommand =
  | { type: 'pause' }
  | { type: 'resume' }
  | { type: 'cycle-map' }
  | { type: 'cycle-lock' }
  | { type: 'release-fire' }
  | { type: 'open-edit-offers' }
  | { type: 'cancel-edit' }
  | { type: 'place-upgrade'; design: TankDesign }
  | { type: 'edit-player'; design: TankDesign }
  | { type: 'finish-upgrade' }
  | { type: 'close-secondary-help' }
  | { type: 'continue-after-win' }
  | { type: 'set-avatar-library'; designs: readonly TankDesign[] };
