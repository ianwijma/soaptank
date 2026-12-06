import { describe, expect, test } from 'bun:test';
import { AVATARS } from '../src/game/data/catalog';
import { favoriteTanksOf, groupByTier } from '../src/game/core/upgrade-list';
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
