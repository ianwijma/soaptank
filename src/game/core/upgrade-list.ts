import type { TankDesign } from './types';
import type { UsableTank } from '../simulation/usable-tanks';

/** The tanks of one tier in the Browse list of the upgrade screen. */
export interface TierGroup {
  tier: number;
  tanks: UsableTank[];
}

/**
 * The usable tanks in groups by tier, the highest tier first; inside a group the tanks stay in the
 * order given (built-in tanks, then the player's own). A tier with no tank has no group.
 */
export function groupByTier(tanks: readonly UsableTank[]): TierGroup[] {
  const groups = new Map<number, UsableTank[]>();
  for (const usable of tanks) {
    const list = groups.get(usable.tier);
    if (list) list.push(usable);
    else groups.set(usable.tier, [usable]);
  }
  return [...groups].sort(([a], [b]) => b - a).map(([tier, list]) => ({ tier, tanks: list }));
}

/** The usable favorites, in the order they were marked; an id with no usable tank is left out. */
export function favoriteTanksOf(
  tanks: readonly UsableTank[],
  favorites: readonly string[],
): TankDesign[] {
  const byId = new Map(tanks.map((usable) => [usable.tank.id, usable.tank]));
  return [...new Set(favorites)].flatMap((id) => byId.get(id) ?? []);
}
