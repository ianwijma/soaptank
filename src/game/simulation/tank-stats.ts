import type { TankPart } from '../core/types';
import { TIERS } from '../core/tiers';
import { costs } from '../data/catalog';
import { bodyCells } from './body-size';
import { classFromPixelCount } from './designer';

/**
 * Stats from the build (plan, workstream K): one pure function from a tank's parts and role to
 * its size, tier, health, speed, turn rate, reward and difficulty. Nothing uses it yet.
 *
 * Only `+ - * /` and exact `Math` functions are used, so every engine gives the same bits.
 * Every constant below is a starting value fitted to the built-in tanks (plan: "Fitted to the
 * stats of today's built-in tanks, then tuned through play"). Changing the formulas or any
 * constant is a new STAT_FORMULA_VERSION and a deliberate change of the stored examples.
 */
export const STAT_FORMULA_VERSION = 1;

/** The effective bubble count may not exceed this times the root of the size (tiny-bubble guard). */
export const DENSITY_CAP = 0.5;
/** Turns the bubble part into health points; starting value fitted to the 43 built-in enemies. */
export const HEALTH_DIVISOR = 54;
/** How fast the weapon bonus grows with the share of the tier's weapon load; starting value, fitted. */
export const WEAPON_BONUS_SLOPE = 5;
/** The most the weapon bonus adds (health at most 4 times the bubble part); starting value, fitted. */
export const WEAPON_BONUS_MAX = 3;
/** Weapon points a tier is built to carry (tiers 1 to 6): today's level-6 gun budgets, stated. */
export const WEAPON_LOAD_CAP: readonly number[] = [13, 14, 16, 20, 22, 25];
/** Player role: health factor per tier (1 to 6), the tier's bar over the median built-in health; fitted. */
export const PLAYER_HEALTH_FACTOR: readonly number[] = [2.78, 2.38, 1.83, 1.17, 1.08, 2.44];
/** Lowest health of an enemy tank. */
export const MIN_ENEMY_HEALTH = 1;
/** Lowest health of a player tank: the length of today's first bar. */
export const MIN_PLAYER_HEALTH = 50;
/** Highest health, both roles, after the player factor; starting value, no built-in tank reaches it. */
export const MAX_HEALTH = 1000;
/** Divisor of the reward formula; starting value fitted to the 43 built-in enemies. */
export const REWARD_DIVISOR = 2.6;
/** Highest reward. */
export const MAX_REWARD = 500;
/** Enemy speed per tier (1 to 6) in pixels per frame: medians of the built-in enemies, tier 6 extrapolated. */
export const ENEMY_TIER_SPEED: readonly number[] = [2.8, 0.9, 0.5, 0.2, 0.2, 0.15];
/** Turn rate per unit of speed, as today's rule (the turn rate follows the speed). */
export const TURN_PER_SPEED = 1.5;
/** Player tanks up to this tier face the aim; larger ones face their movement (today's rule). */
export const PLAYER_AIM_FACING_MAX_TIER = 3;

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
  /** 1.5 times the speed, 3 decimals. */
  turnRate: number;
  facing: 'aim' | 'velocity';
  /** Integer, 1 to min(500, enemy-role health); the same for both roles. */
  reward: number;
  weaponPoints: number;
  /** Integer, today's `difficulty()` formula; can be negative and has no upper bound. */
  difficulty: number;
}

/**
 * The bubble part of health: effective bubbles (stacked ones count once, so a pile in one spot
 * adds nothing, and at most DENSITY_CAP per root cell, so tiny scattered ones are bounded)
 * times the root of the size. 0 for a build without bubbles.
 */
function bubblePart(bubbles: number, size: number, summed: number): number {
  if (bubbles === 0 || summed === 0) return 0;
  const root = Math.sqrt(size);
  const effective = Math.min(bubbles, (bubbles * size) / summed);
  return Math.min(effective, DENSITY_CAP * root) * root;
}

/** Health from bubbles and weapons before any rounding; the same for both roles. */
function rawHealth(
  parts: readonly StatPart[],
  tier: number,
  weaponPoints: number,
  size: number,
  summed: number,
) {
  let bubbles = 0;
  for (const part of parts) if (part.type < 2000) bubbles++;
  const weaponFactor =
    1 + Math.min(WEAPON_BONUS_MAX, (WEAPON_BONUS_SLOPE * weaponPoints) / WEAPON_LOAD_CAP[tier - 1]);
  return (bubblePart(bubbles, size, summed) * weaponFactor) / HEALTH_DIVISOR;
}

/**
 * Stats of a build. Never throws for a list of parts that profile validation accepts; a build
 * without bubbles has enemy health 1 (player 50) and tier 1. Bosses are not run through this.
 */
export function tankStats(build: StatBuild): TankStats {
  const { parts, role } = build;
  const { covered: size, summed } = bodyCells(parts);
  const tier = classFromPixelCount(size);
  const weaponPoints = costs(parts).gp;
  const raw = rawHealth(parts, tier, weaponPoints, size, summed);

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
