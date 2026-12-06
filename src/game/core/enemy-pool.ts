/**
 * What an enemy choice puts in the pool of a run, for the sources screen's tier chart: how many
 * built-in and how many saved tanks of each tier would be able to fill a wave. A wave still only
 * takes the tanks whose stats fit its rule; the chart counts the pool, which is what the player
 * chose.
 */
import { ENEMIES } from '../data/catalog';
import { communityTanks, type EnemySources } from './enemy-sources';
import { TIER_COUNT } from './tiers';
import type { TankDesign } from './types';

export interface PoolTier {
  /** 1 to `TIER_COUNT`. */
  tier: number;
  builtin: number;
  mine: number;
}

export interface PoolSummary {
  total: number;
  tiers: PoolTier[];
  /** Every tank of the pool by name: the player's own first, then the built-in ones. */
  names: { name: string; mine: boolean }[];
}

/** The pool of `choice`, out of the player's library. Community only has no built-in tanks. */
export function enemyPool(choice: EnemySources, library: readonly TankDesign[]): PoolSummary {
  const builtin = choice.mix === 'community' ? [] : ENEMIES;
  const mine = communityTanks(choice, library);
  const tiers = Array.from({ length: TIER_COUNT }, (_, i) => ({
    tier: i + 1,
    builtin: builtin.filter((tank) => tank.classId === i + 1).length,
    mine: mine.filter((tank) => tank.classId === i + 1).length,
  }));
  return {
    total: builtin.length + mine.length,
    tiers,
    names: [
      ...mine.map((tank) => ({ name: tank.name, mine: true })),
      ...builtin.map((tank) => ({ name: tank.name, mine: false })),
    ],
  };
}
