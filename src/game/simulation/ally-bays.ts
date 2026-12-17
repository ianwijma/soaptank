import allyData from '../data/allies.json';
import type { TankDesign } from '../core/types';

/** The three ally bays: Swarm, Mine Layer and Gunship. */
export const BAY_PARTS: readonly number[] = [3007, 3016, 3019];

/** The ally design a bay launches. */
export function bayDesign(partType: number): TankDesign {
  return partType === 3007 ? allyData.swarm : partType === 3019 ? allyData.gunship : allyData.mine;
}

const BAY_DESIGN_IDS: readonly string[] = BAY_PARTS.map((part) => bayDesign(part).id);

/**
 * Decision 186: an enemy built from one of the bay designs is a bay minion. It fires the 7xxx guns
 * its design carries, which a regular enemy does not register.
 */
export const isBayDesign = (design: TankDesign) => BAY_DESIGN_IDS.includes(design.id);
