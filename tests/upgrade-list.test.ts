import { describe, expect, test } from 'bun:test';
import { AVATARS } from '../src/game/data/catalog';
import {
  BROWSE_FILTERS,
  favoriteTanksOf,
  filterTanks,
  groupByTier,
  tankSourceLabel,
} from '../src/game/core/upgrade-list';
import { subscriptionTankId } from '../src/game/core/subscriptions';
import { upgradeWeaponLine, upgradeWeaponSummary } from '../src/game/core/upgrade-screen';
import { usableTanks } from '../src/game/simulation/usable-tanks';

// The Browse list of the upgrade screen and the weapon lines of its cards.

const usable = usableTanks(AVATARS, 5);

describe('groupByTier', () => {
  test('groups by tier, the highest first, and keeps every tank once in its order', () => {
    const groups = groupByTier(usable);
    const tiers = groups.map((g) => g.tier);
    expect(tiers).toEqual([...tiers].sort((a, b) => b - a));
    expect(new Set(tiers).size).toBe(tiers.length);
    expect(groups.flatMap((g) => g.tanks)).toHaveLength(usable.length);
    for (const group of groups) {
      for (const u of group.tanks) expect(u.tier).toBe(group.tier);
      const order = group.tanks.map((u) => usable.indexOf(u));
      expect(order).toEqual([...order].sort((a, b) => a - b));
    }
  });

  test('a tier with no tank has no group, and no tanks give no groups', () => {
    expect(groupByTier([])).toEqual([]);
    const one = usable.filter((u) => u.tier === usable[0].tier);
    expect(groupByTier(one).map((g) => g.tier)).toEqual([usable[0].tier]);
  });
});

describe('favoriteTanksOf', () => {
  test('lists the usable favorites in the order marked, once each', () => {
    const [a, b, c] = usable.map((u) => u.tank);
    expect(favoriteTanksOf(usable, [c.id, a.id, c.id, b.id])).toEqual([c, a, b]);
  });

  test('leaves out an id that is not usable', () => {
    const [a] = usable.map((u) => u.tank);
    expect(favoriteTanksOf(usable, ['no-such-tank', a.id])).toEqual([a]);
    expect(favoriteTanksOf(usable, [])).toEqual([]);
  });
});

describe('filterTanks', () => {
  const none = new Set<string>();
  const names = (list: typeof usable) => list.map((u) => u.tank.id);

  test('no search and the All filter pass every tank, in order', () => {
    expect(names(filterTanks(usable, 'all', '', none))).toEqual(names(usable));
    expect(names(filterTanks(usable, 'all', '   ', none))).toEqual(names(usable));
  });

  test('a search matches the name in any case, and every word has to match', () => {
    const [{ tank }] = usable;
    const loud = filterTanks(usable, 'all', tank.name.toUpperCase(), none);
    expect(names(loud)).toContain(tank.id);
    const words = tank.name.split(' ').reverse().join('  ');
    expect(names(filterTanks(usable, 'all', words, none))).toContain(tank.id);
    expect(filterTanks(usable, 'all', `${tank.name} zzzz-no-such-word`, none)).toEqual([]);
  });

  test('a search also reads the author, the tier and the weapon lines', () => {
    const { tank, tier } = usable[usable.length - 1];
    expect(names(filterTanks(usable, 'all', `tier ${tier}`, none))).toContain(tank.id);
    expect(names(filterTanks(usable, 'all', tank.author, none))).toContain(tank.id);
    const weapon = upgradeWeaponLine(tank, 2);
    if (weapon !== 'N/A')
      expect(names(filterTanks(usable, 'all', weapon, none))).toContain(tank.id);
  });

  test('the filters pick favorites, built-in tanks and the player’s own', () => {
    const [a, b] = usable;
    expect(names(filterTanks(usable, 'favorites', '', new Set([b.tank.id])))).toEqual([b.tank.id]);
    expect(filterTanks(usable, 'favorites', '', none)).toEqual([]);
    expect(names(filterTanks(usable, 'builtin', '', none))).toContain(a.tank.id);
    expect(filterTanks(usable, 'mine', '', none)).toEqual([]);
    const own = { ...a, tank: { ...a.tank, id: 'L10000001', name: 'My own boat' } };
    const both = [...usable, own];
    expect(names(filterTanks(both, 'mine', '', none))).toEqual(['L10000001']);
    expect(names(filterTanks(both, 'builtin', '', none))).not.toContain('L10000001');
    expect(names(filterTanks(both, 'mine', 'boat', none))).toEqual(['L10000001']);
    expect(filterTanks(both, 'mine', 'zzzz', none)).toEqual([]);
  });

  test('a subscribed tank is labelled "Subscribed" and stays under "My tanks", with no filter of its own (decision 202)', () => {
    const [a] = usable;
    const subscribed = { ...a, tank: { ...a.tank, id: subscriptionTankId('duck'), name: 'Duck' } };
    const own = { ...a, tank: { ...a.tank, id: 'L10000001', name: 'Mine' } };
    expect(tankSourceLabel(a.tank.id)).toBe('Built-in');
    expect(tankSourceLabel(own.tank.id)).toBe('My tank');
    expect(tankSourceLabel(subscribed.tank.id)).toBe('Subscribed');
    const both = [...usable, own, subscribed];
    expect(names(filterTanks(both, 'mine', '', none))).toEqual(['L10000001', 'workshop:duck']);
    expect(names(filterTanks(both, 'builtin', '', none))).not.toContain('workshop:duck');
    expect(BROWSE_FILTERS.map((entry) => entry.label)).toEqual([
      'All',
      'Favorites',
      'Built-in',
      'My tanks',
    ]);
  });
});

describe('upgradeWeaponLine', () => {
  const kinds = (tank: (typeof AVATARS)[number], category: number) =>
    new Set(tank.parts.filter((p) => Math.floor(p.type / 1000) === category).map((p) => p.type))
      .size;

  test('is the weapon summary without its trailing comma, N/A when the tank has none', () => {
    for (const { tank } of usable)
      for (const category of [2, 3, 5] as const) {
        const line = upgradeWeaponLine(tank, category);
        expect(line.endsWith(', ')).toBe(false);
        // The old screen shortened the names at three kinds; this one never does.
        if (kinds(tank, category) <= 2)
          expect(line).toBe(upgradeWeaponSummary(tank, category).replace(/, $/, ''));
      }
    expect(upgradeWeaponLine({ ...AVATARS[0], parts: [] }, 3)).toBe('N/A');
  });

  test('three kinds in one category are still named in full', () => {
    const many = usableTanks(AVATARS, 10).find(({ tank }) =>
      ([2, 3, 5] as const).some((category) => kinds(tank, category) >= 3),
    );
    expect(many).toBeDefined();
    const category = ([2, 3, 5] as const).find((c) => kinds(many!.tank, c) >= 3)!;
    const line = upgradeWeaponLine(many!.tank, category);
    expect(line.split(', ')).toHaveLength(kinds(many!.tank, category));
    expect(line).not.toContain("'s");
    expect(upgradeWeaponSummary(many!.tank, category)).toContain("'s");
  });

  test('names the weapons in full', () => {
    const named = usable.find(({ tank }) => upgradeWeaponLine(tank, 2).includes('Cannon'));
    expect(named).toBeDefined();
    expect(upgradeWeaponLine(named!.tank, 2)).toMatch(/^\d+ /);
  });
});
