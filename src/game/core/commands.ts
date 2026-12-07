import type { TankDesign, Vec } from './types';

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
  | { type: 'set-avatar-library'; designs: readonly TankDesign[] }
  /** The profile's favorite tank ids, for the upgrade screen's Suggested draw; no rule reads them. */
  | { type: 'set-favorite-tanks'; ids: readonly string[] }
  // The test arena's choices; a world that is not an arena refuses them.
  /** Refused when `at` is not inside the field. */
  | { type: 'arena-spawn-enemy'; id: string; at: Vec }
  /** Places the damage target at `at`, replacing one already there; null removes it. */
  | { type: 'arena-damage-target'; at: Vec | null }
  | { type: 'arena-invulnerable'; on: boolean }
  /** Whether enemies shoot: off, their shots are never made. A world starts with it on. */
  | { type: 'arena-enemy-fire'; on: boolean };
