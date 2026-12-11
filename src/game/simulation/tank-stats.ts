import type { TankPart } from '../core/types';
import { partUnlocked, RunPartUnlocks } from '../core/part-unlocks';
import { classLimitForLevel, firstBossBeatenForLevel, MAX_LEVEL, TIERS } from '../core/tiers';
import { costs, enemyGunBudget, gunBudget, partById } from '../data/catalog';
import { bodyCells } from './body-size';
import { classFromPixelCount } from './designer';

/**
 * Stats from the build (plan, workstream K): one pure function from a tank's parts and role to
 * its size, tier, health, speed, turn rate, reward and difficulty.
 *
 * Only `+ - * /` and exact `Math` functions are used, so every engine gives the same bits.
 * Every constant below is a starting value fitted to the built-in tanks (plan: "Fitted to the
 * stats of today's built-in tanks, then tuned through play"). Changing the formulas or any
 * constant is a new STAT_FORMULA_VERSION and a deliberate change of the stored examples.
 */
export const STAT_FORMULA_VERSION = 2;

/** The effective bubble count may not exceed this times the root of the size (tiny-bubble guard). */
export const DENSITY_CAP = 0.5;
/** Turns the bubble part into health points; starting value fitted to the 43 built-in enemies. */
export const HEALTH_DIVISOR = 43;
/** How fast the weapon bonus grows with the share of the tier's weapon load; starting value, fitted. */
export const WEAPON_BONUS_SLOPE = 5;
/** The most the weapon bonus adds (health at most 4 times the bubble part); starting value, fitted. */
export const WEAPON_BONUS_MAX = 3;
/**
 * Weapon points a tier is built to carry: today's level-6 gun budgets for tiers 1 to 6, stated;
 * tiers 7 and 8 take their level-8 gun budgets (44, 48).
 */
export const WEAPON_LOAD_CAP: readonly number[] = [13, 14, 16, 20, 22, 25, 44, 48];
/** Player role: health factor per tier (1 to 8), the tier's bar over the median built-in health; fitted. */
export const PLAYER_HEALTH_FACTOR: readonly number[] = [
  2.78, 2.38, 1.95, 1.23, 1.32, 2.61, 2.61, 2.61,
];
/** Lowest health of an enemy tank. */
export const MIN_ENEMY_HEALTH = 1;
/** Lowest health of a player tank: the length of today's first bar. */
export const MIN_PLAYER_HEALTH = 50;
/** Highest health, both roles, after the player factor; starting value, no built-in tank reaches it. */
export const MAX_HEALTH = 2500;
/** Divisor of the reward formula; starting value fitted to the 43 built-in enemies. */
export const REWARD_DIVISOR = 2.6;
/** Highest reward. */
export const MAX_REWARD = 500;
/**
 * Enemy speed per tier (1 to 6) in pixels per frame. Tiers 1 to 3: medians of the built-in enemies
 * of the tier. Tier 4: its one built-in enemy's 0.19, rounded to 0.2. Tier 5: its one built-in
 * enemy's 0.2. Tier 6: no built-in enemy has it, so the value is extrapolated.
 */
export const ENEMY_TIER_SPEED: readonly number[] = [2.8, 0.9, 0.5, 0.2, 0.2, 0.15, 0.11, 0.08];
/**
 * Nominal turn rate per unit of speed. Enemies turn by 1.5 times their speed per frame today.
 * Players of tiers 4 to 6 turn by a quarter of their velocity per frame, which is 1.5 times the
 * speed factor at top speed.
 */
export const TURN_PER_SPEED = 1.5;
/** Player tanks up to this tier face the aim; larger ones face their movement (today's rule). */
export const PLAYER_AIM_FACING_MAX_TIER = 3;
/** Player speed-up a step, in pixels per frame, at a speed factor of 1 (today's rule). */
export const PLAYER_ACCELERATION = 0.6;
/** Player top speed in pixels per frame at a speed factor of 1 (today's rule). */
export const PLAYER_TOP_SPEED = 6;
/** What a coasting player's speed loses a step; the same for every build today. */
export const PLAYER_BRAKING = 0.09;
/**
 * Degrees a player's hull that faces its movement turns a step, for each pixel a step it moves; the
 * same for every build today. At top speed this is the nominal turn rate.
 */
export const PLAYER_TURN_PER_SPEED = 0.25;

/** How a player's tank drives. All per step: nothing is scaled by time. */
export interface Handling {
  /** Speed gained a step while steering, in pixels per frame. */
  acceleration: number;
  /** Speed lost a step while coasting, in pixels per frame. */
  braking: number;
  /** The most the tank's own driving gives, in pixels per frame. */
  topSpeed: number;
  /** Degrees the hull turns a step per pixel a frame of speed, if it faces its movement. */
  turnPerSpeed: number;
}

/** The handling of a build with these player-role stats. */
export function handlingOf({ speed }: Pick<TankStats, 'speed'>): Handling {
  return {
    acceleration: PLAYER_ACCELERATION * speed,
    braking: PLAYER_BRAKING,
    topSpeed: PLAYER_TOP_SPEED * speed,
    turnPerSpeed: PLAYER_TURN_PER_SPEED,
  };
}

/** Profile validation's limits for a part: larger or non-finite numbers are not a valid build. */
const MAX_PART_OFFSET = 2000;
const MAX_PART_SCALE = 3;
/** Profile validation's limit on the parts of a build; only the first this many are read. */
export const MAX_PARTS = 400;

export type TankRole = 'player' | 'enemy';
export type StatPart = Pick<TankPart, 'type' | 'x' | 'y' | 'rotation' | 'scale'>;

export interface StatBuild {
  parts: readonly StatPart[];
  /** `TankDesign.avatar ? 'player' : 'enemy'`. */
  role: TankRole;
}

export interface TankStats {
  /** STAT_FORMULA_VERSION. */
  version: number;
  /** Grid cells the body parts cover (`bodySize`). */
  size: number;
  /** Class, 1 to 6, from the size alone. */
  tier: number;
  /** Integer; enemy 1 to 1000, player 50 to 1000. */
  health: number;
  /** Enemy: pixels per frame. Player: the tier's speed factor, as today. */
  speed: number;
  /**
   * Nominal turn rate in degrees per frame: 1.5 times the speed, 3 decimals. Enemies: their
   * actual turn rate. Players of tiers 4 to 6: the turn at top speed, which is the same in
   * every direction. Players of tiers 1 to 3 face the aim and do not turn by it.
   */
  turnRate: number;
  facing: 'aim' | 'velocity';
  /** Integer, 1 to min(500, enemy-role health); the same for both roles. */
  reward: number;
  weaponPoints: number;
  /** Integer, today's `difficulty()` formula; can be negative and has no upper bound. */
  difficulty: number;
}

/**
 * The weapon points a tank of this tier may carry. A player tank has the level's budget; an enemy
 * has one and a half times the gun table's last level (8), whatever the level.
 */
export function weaponPointsAllowed(tier: number, role: TankRole, level: number): number {
  return role === 'player' ? gunBudget(tier, level) : enemyGunBudget(tier);
}

/**
 * The first level at which a player can use a tank of this tier with these parts: the tier is
 * unlocked, every weapon is unlocked and the weapon points fit the level's budget (plan,
 * workstream H, "Usable"). Unlocked means what a run unlocks by that level (`RunPartUnlocks`).
 * The tank's role is for the caller to check. `null`: at no level.
 */
export function usableFromLevel(
  tier: number,
  parts: readonly Pick<TankPart, 'type'>[],
  firstBossBeaten = false,
) {
  const points = costs(parts).gp,
    run = new RunPartUnlocks();
  for (let level = 0; level <= MAX_LEVEL; level++) {
    run.unlockThrough(level);
    if (
      tier <= classLimitForLevel(level, firstBossBeaten || firstBossBeatenForLevel(level)) &&
      points <= weaponPointsAllowed(tier, 'player', level) &&
      parts.every((p) => partUnlocked(partById(p.type)?.id ?? p.type, level, run.parts))
    )
      return level;
  }
  return null;
}

/**
 * Whether a tank of this tier with these parts is usable at `level` in a run whose unlocked parts
 * are `unlockedParts`: the tier is allowed at the level, the weapon points fit its budget and every
 * part is in the list. A run that was downgraded keeps the parts of its higher level, so its list
 * can hold more than `usableFromLevel` assumes for the level. The tank's role is for the caller.
 */
export function usableAtLevel(
  tier: number,
  parts: readonly Pick<TankPart, 'type'>[],
  level: number,
  unlockedParts: readonly number[],
  firstBossBeaten = false,
) {
  return (
    tier <= classLimitForLevel(level, firstBossBeaten || firstBossBeatenForLevel(level)) &&
    costs(parts).gp <= weaponPointsAllowed(tier, 'player', level) &&
    parts.every((p) => partUnlocked(partById(p.type)?.id ?? p.type, level, unlockedParts))
  );
}

/** Whether a part lies within profile validation's limits; other parts are ignored entirely. */
function validPart(part: StatPart): boolean {
  return (
    Number.isFinite(part.x) &&
    Number.isFinite(part.y) &&
    Number.isFinite(part.rotation) &&
    Number.isFinite(part.scale) &&
    Math.abs(part.x) <= MAX_PART_OFFSET &&
    Math.abs(part.y) <= MAX_PART_OFFSET &&
    part.scale > 0 &&
    part.scale <= MAX_PART_SCALE
  );
}

/**
 * The bubble part of health: the effective bubbles (`bodyCells`: each covered cell belongs to its
 * largest covering bubble, so a bubble hidden under a larger one adds nothing and stacked copies
 * count once), at most DENSITY_CAP per root cell so tiny scattered ones are bounded, times the
 * root of the size. 0 without bubbles.
 */
function bubblePart(effective: number, size: number): number {
  if (size === 0) return 0;
  const root = Math.sqrt(size);
  return Math.min(effective, DENSITY_CAP * root) * root;
}

/**
 * Stats of a build. Inputs are expected within profile validation's limits (finite numbers,
 * |x| and |y| at most 2000, a scale above 0 and at most 3, at most 400 parts). The function is
 * total anyway: only the first MAX_PARTS (400) parts of the list are read, and among those a part
 * outside the limits is ignored entirely, for size, health and weapon points alike, as if it were
 * not in the list. A build without bubbles has enemy health 1 (player 50) and tier 1. Bosses are
 * not run through this.
 */
export function tankStats(build: StatBuild): TankStats {
  const { role } = build;
  const parts = build.parts.slice(0, MAX_PARTS).filter(validPart);
  const { covered: size, effectiveBubbles } = bodyCells(parts);
  const tier = classFromPixelCount(size);
  const weaponPoints = costs(parts).gp;
  const weaponFactor =
    1 + Math.min(WEAPON_BONUS_MAX, (WEAPON_BONUS_SLOPE * weaponPoints) / WEAPON_LOAD_CAP[tier - 1]);
  const raw = (bubblePart(effectiveBubbles, size) * weaponFactor) / HEALTH_DIVISOR;

  // Reward and difficulty describe the build, so both roles use the enemy-role health and speed.
  const enemyHealth = Math.min(MAX_HEALTH, Math.max(MIN_ENEMY_HEALTH, Math.round(raw)));
  const enemySpeed = ENEMY_TIER_SPEED[tier - 1];
  const reward = Math.min(
    MAX_REWARD,
    enemyHealth,
    Math.max(1, Math.round((Math.sqrt(enemyHealth) * (weaponPoints + 2)) / REWARD_DIVISOR)),
  );
  // The same formula as `difficulty()` in catalog.ts, fed with the calculated values. The
  // `+ 0` turns a rounded -0 (from -0.3, say) into 0, so a stored stat never reads "-0".
  const difficulty =
    Math.round(
      (1 / (5 - enemySpeed) + 1) * (weaponPoints / 2 - 0.2) +
        Math.sqrt(enemyHealth) / 10 -
        reward / enemyHealth +
        0.4,
    ) + 0;

  const player = role === 'player';
  const speed = player ? TIERS[tier - 1].speed : enemySpeed;
  return {
    version: STAT_FORMULA_VERSION,
    size,
    tier,
    health: player
      ? Math.min(
          MAX_HEALTH,
          Math.max(MIN_PLAYER_HEALTH, Math.round(raw * PLAYER_HEALTH_FACTOR[tier - 1])),
        )
      : enemyHealth,
    speed,
    turnRate: Math.round(TURN_PER_SPEED * speed * 1000) / 1000,
    facing: player && tier <= PLAYER_AIM_FACING_MAX_TIER ? 'aim' : 'velocity',
    reward,
    weaponPoints,
    difficulty,
  };
}
