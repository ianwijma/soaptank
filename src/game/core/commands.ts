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
  | { type: 'arena-enemy-fire'; on: boolean }
  // Developer cheats (preview builds and `next dev`). A world refuses all of them (returns false)
  // unless `world.devTools` is true; an accepted one is recorded in `world.cheatsUsed`.
  /** Enemies and enemy weapons do not see or target the player. */
  | { type: 'dev-invisible'; on: boolean }
  /** The player takes no damage, in the arena or not. */
  | { type: 'dev-invulnerable'; on: boolean }
  /** Whether enemies shoot, in the arena or not. */
  | { type: 'dev-enemy-fire'; on: boolean }
  /** The player to full health. */
  | { type: 'dev-heal' }
  /** Adds (positive) or removes (negative) growth, clamped to 0..`growthLength`. */
  | { type: 'dev-growth'; amount: number }
  /** Fills the growth bar so the normal level-up runs on the next step; refused at the top level. */
  | { type: 'dev-rank-up' }
  /** Every tank and part counts as unlocked and allowed for the player's level. */
  | { type: 'dev-unlock-all'; on: boolean }
  /** The player's health to 0 through the normal death path. */
  | { type: 'dev-kill-self' }
  /** Moves the run to another field (`col`, `row`, whole numbers, not the current field) by the game's own crossing. */
  | { type: 'dev-teleport'; col: number; row: number }
  /** Pulls every bubble of the current field to the player. */
  | { type: 'dev-pull-bubbles' }
  /** Kills every enemy of the current field through the normal kill path. */
  | { type: 'dev-clear-field' }
  /** Spawns `count` (1..20) enemies of the current field's own kinds near the player. */
  | { type: 'dev-spawn-enemy'; count: number };
