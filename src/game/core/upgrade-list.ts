import type { TankDesign } from './types';
import { BUILTIN_TANK_IDS } from './profile-validation';
import { subscriptionTankId } from './subscriptions';
import { upgradeWeaponLine } from './upgrade-screen';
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

/** Which tanks the Browse list shows besides the search text. */
export type BrowseFilter = 'all' | 'favorites' | 'builtin' | 'mine';

export const BROWSE_FILTERS: readonly { filter: BrowseFilter; label: string }[] = [
  { filter: 'all', label: 'All' },
  { filter: 'favorites', label: 'Favorites' },
  { filter: 'builtin', label: 'Built-in' },
  { filter: 'mine', label: 'My tanks' },
];

/**
 * What a row of the Browse list calls where a tank comes from (decision 202): a built-in tank,
 * a subscribed workshop tank ("Subscribed"), or the player's own ("My tank"). A subscribed tank
 * stays under the "My tanks" filter; there is no filter of its own.
 */
export function tankSourceLabel(id: string): 'Built-in' | 'Subscribed' | 'My tank' {
  if (BUILTIN_TANK_IDS.has(id)) return 'Built-in';
  return id.startsWith(subscriptionTankId('')) ? 'Subscribed' : 'My tank';
}

/** The text a search looks in: the name, the author, the tier and the three weapon lines. */
function searchText(usable: UsableTank): string {
  const { tank, tier } = usable;
  return [
    tank.name,
    tank.author,
    `tier ${tier}`,
    upgradeWeaponLine(tank, 2),
    upgradeWeaponLine(tank, 3),
    upgradeWeaponLine(tank, 5),
  ]
    .join(' ')
    .toLowerCase();
}

/**
 * The tanks that pass the filter and the search. The search is every word of the text, in any
 * order, anywhere in the text (case does not matter); an empty search passes all. The order of
 * the tanks is kept.
 */
export function filterTanks(
  tanks: readonly UsableTank[],
  filter: BrowseFilter,
  query: string,
  favorites: ReadonlySet<string>,
): UsableTank[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return tanks.filter((usable) => {
    const id = usable.tank.id;
    if (filter === 'favorites' && !favorites.has(id)) return false;
    if (filter === 'builtin' && !BUILTIN_TANK_IDS.has(id)) return false;
    if (filter === 'mine' && BUILTIN_TANK_IDS.has(id)) return false;
    if (!words.length) return true;
    const text = searchText(usable);
    return words.every((word) => text.includes(word));
  });
}

/** The usable favorites, in the order they were marked; an id with no usable tank is left out. */
export function favoriteTanksOf(
  tanks: readonly UsableTank[],
  favorites: readonly string[],
): TankDesign[] {
  const byId = new Map(tanks.map((usable) => [usable.tank.id, usable.tank]));
  return [...new Set(favorites)].flatMap((id) => byId.get(id) ?? []);
}
