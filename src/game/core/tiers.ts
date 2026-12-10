// The browser tests load this file in Node, which needs the attribute to import JSON.
import tierData from '../data/tiers.json' with { type: 'json' };

/** One row per tier. A tier is a tank's class (`classId`, 1 to 6 today); row 0 is tier 1. */
export interface TierRow {
  /** Movement speed factor. */
  readonly speed: number;
  /** Armor figure shown in the tank info panel. No damage rule reads it today. */
  readonly armor: number;
  /** Radius of the creator's ring for this tier. */
  readonly ring: number;
  /** The most body pixels a tank of this tier may have. Absent: no upper limit. */
  readonly maxBodyPixels?: number;
  /** Weapon points available at each level 1, 2, 3, … (one entry per level above 0). */
  readonly gunPoints: readonly number[];
}

/** One row per level. A level is the run's progression (0 to 6 today), not a tank's tier. */
export interface LevelRow {
  /** Length of the level's growth bar: the bubbles that fill it upgrade the tank. */
  readonly growth: number;
}

/** The tier table, in tier order. The number of tiers is this table's length. */
export const TIERS: readonly TierRow[] = tierData.tiers;
/** The level table, in level order. The number of levels is this table's length. */
export const LEVELS: readonly LevelRow[] = tierData.levels;

export const TIER_COUNT = TIERS.length;
export const LEVEL_COUNT = LEVELS.length;
/** The highest level: levels count from 0. */
export const MAX_LEVEL = LEVEL_COUNT - 1;

/** The run's highest level before workstream I's unlock. Every level cap reads this. */
export const PLAYER_MAX_LEVEL = 6;
/** The run's highest class (tier) before workstream I's unlock. Every tier cap reads this. */
export const PLAYER_MAX_CLASS = 6;

/**
 * The highest class (tier) a player's tank may have at a level: one above the level, at most
 * `PLAYER_MAX_CLASS`.
 * The one place this limit is read: the creator's cap, the viewer's eligibility, the profile's
 * class allowance and the World's upgrade offers and installs all take it from here.
 */
export function classLimitForLevel(level: number): number {
  return Math.min(PLAYER_MAX_CLASS, level + 1);
}

/**
 * How much a tank of this size (`TankStats.size`, a whole number) still has to grow to reach the
 * next tier: one more than what its own tier may hold. `null` in the last tier.
 */
export function distanceToNextTier(size: number): number | null {
  for (const { maxBodyPixels } of TIERS)
    if (maxBodyPixels !== undefined && size <= maxBodyPixels) return maxBodyPixels + 1 - size;
  return null;
}
