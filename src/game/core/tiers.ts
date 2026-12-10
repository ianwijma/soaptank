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
  /** The most build points (BP, the complexity cap) a tank of this tier may have. */
  readonly buildPoints: number;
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

/**
 * The most build points a tank of this tier may have. A tier outside the table reads the nearest
 * row (the lowest for 0 or less, the highest above the table).
 */
export function buildPointsCap(tier: number): number {
  return TIERS[Math.min(TIER_COUNT, Math.max(1, tier)) - 1].buildPoints;
}

/** Spike push multiplier of a hit tank of tier 7 and 8 (decision 50); tiers 1 to 6 use `8 - tier`. */
const SPIKE_PUSH_HIGH_TIER: readonly number[] = [1.5, 1.1];
/** Repulsor push multiplier of a hit tank of tier 7 and 8 (decision 51); tiers 1 to 6 use `15 - 2 * tier`. */
const REPULSOR_PUSH_HIGH_TIER: readonly number[] = [2.1, 1.5];

/** How hard a spike hit pushes a tank of this tier: `8 - tier` up to tier 6, a table above. */
export function spikePush(tier: number): number {
  return tier <= 6 ? 8 - tier : SPIKE_PUSH_HIGH_TIER[Math.min(tier, 8) - 7];
}

/** How hard a repulsor pushes an enemy of this tier: `15 - 2 * tier` up to tier 6, a table above. */
export function repulsorPush(tier: number): number {
  return tier <= 6 ? 15 - 2 * tier : REPULSOR_PUSH_HIGH_TIER[Math.min(tier, 8) - 7];
}

/** The run's highest level. Every level cap reads this. */
export const PLAYER_MAX_LEVEL = 8;
/** The run's highest class (tier). Every tier cap reads this. */
export const PLAYER_MAX_CLASS = 8;
/** The level at which the first boss appears. Levels 7 and 8 open only after it is beaten. */
export const FIRST_BOSS_LEVEL = 6;
/** The highest class (tier) before the first boss is beaten. */
export const PRE_BOSS_MAX_CLASS = 6;

/**
 * The highest class (tier) a player's tank may have at a level. Before the first boss is beaten:
 * one above the level, at most 6. After: level 6 allows 7, level 7 and up allow 8.
 * The one place this limit is read: the creator's cap, the viewer's eligibility, the profile's
 * class allowance and the World's upgrade offers and installs all take it from here.
 */
export function classLimitForLevel(level: number, firstBossBeaten: boolean): number {
  return Math.min(firstBossBeaten ? PLAYER_MAX_CLASS : PRE_BOSS_MAX_CLASS, level + 1);
}

/**
 * The first-boss state for code outside a run (editor, library, profile): reaching level 7 needs
 * the first boss, so a profile whose highest level is 7 or more has beaten it.
 */
export function firstBossBeatenForLevel(highestLevel: number): boolean {
  return highestLevel > FIRST_BOSS_LEVEL;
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
