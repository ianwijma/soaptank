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
  /** The subscribed workshop tanks (switched on by their own source). */
  subscribed: number;
  /** The weekly pack's tanks (decision 173: their own source). */
  weekly: number;
}

export interface PoolSummary {
  total: number;
  tiers: PoolTier[];
  /** Every tank of the pool by name: the player's own first, then the built-in ones. */
  names: { name: string; mine: boolean; subscribed?: boolean; weekly?: boolean }[];
}

/**
 * The pool of `choice`, out of the player's library and their subscribed tanks (designs, each at
 * the version held). Community only has no built-in tanks.
 */
export function enemyPool(
  choice: EnemySources,
  library: readonly TankDesign[],
  subscribed: readonly TankDesign[] = [],
  weekly: readonly TankDesign[] = [],
): PoolSummary {
  const builtin = choice.mix === 'community' ? [] : ENEMIES;
  const mine = communityTanks(choice, library);
  const followed = communityTanks(choice, [], subscribed);
  const fromPack = communityTanks(choice, [], [], weekly);
  const tiers = Array.from({ length: TIER_COUNT }, (_, i) => ({
    tier: i + 1,
    builtin: builtin.filter((tank) => tank.classId === i + 1).length,
    mine: mine.filter((tank) => tank.classId === i + 1).length,
    subscribed: followed.filter((tank) => tank.classId === i + 1).length,
    weekly: fromPack.filter((tank) => tank.classId === i + 1).length,
  }));
  return {
    total: builtin.length + mine.length + followed.length + fromPack.length,
    tiers,
    names: [
      ...mine.map((tank) => ({ name: tank.name, mine: true })),
      ...followed.map((tank) => ({ name: tank.name, mine: false, subscribed: true })),
      ...fromPack.map((tank) => ({ name: tank.name, mine: false, weekly: true })),
      ...builtin.map((tank) => ({ name: tank.name, mine: false })),
    ],
  };
}
