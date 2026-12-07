import { expect, test } from 'bun:test';
import {
  availableCards,
  availableCategories,
  costText,
  unlockedCount,
} from '../src/game/core/editor-available';
import { PARTS, partById } from '../src/game/data/catalog';
import { partRadius } from '../src/game/core/tank-build';
import type { PaletteContext } from '../src/game/simulation/editor-palette';

const player: PaletteContext = { avatar: true, level: 6, classId: 2, budget: 14, gp: 0, bp: 0 };

test('the categories are the game names, by role', () => {
  expect(availableCategories(true).map((c) => c.label)).toEqual([
    'Body',
    'Primary',
    'Secondary',
    'Passive',
  ]);
  expect(availableCategories(false).map((c) => c.label)).toEqual(['Body', 'Weapons', 'Behavior']);
});

test('cards carry the costs of catalog.ts', () => {
  for (const { id } of availableCategories(true).concat(availableCategories(false)))
    for (const card of availableCards(id, '', player)) {
      const part = partById(card.id)!;
      expect(Math.floor(part.id / 1000)).toBe(id);
      expect([card.gp, card.bp]).toEqual([part.gp, part.bp]);
    }
  expect(costText(partById(2002)!)).toBe('2 GP · 3 BP');
});

test('every part the tab lists has a radius, so it can be placed', () => {
  const shown = new Set(
    [...availableCategories(true), ...availableCategories(false)].map((c) => c.id),
  );
  for (const part of PARTS)
    if (shown.has(Math.floor(part.id / 1000))) expect(partRadius(part.id)).toBeGreaterThan(0);
});

test('a locked part is listed last and cannot be placed', () => {
  const early = availableCards(2, '', { ...player, level: 1 });
  const locked = early.filter((card) => card.locked);
  expect(locked.length).toBeGreaterThan(0);
  for (const card of locked) {
    expect(card.placeable).toBe(false);
    expect(card.note).toBe(`unlocks at level ${partById(card.id)!.tier}`);
  }
  expect(early.findIndex((c) => c.locked)).toBeGreaterThan(early.findIndex((c) => !c.locked));
  expect(early.slice(early.findIndex((c) => c.locked)).every((c) => c.locked)).toBe(true);
});

test('a part that does not fit says what is missing', () => {
  const card = (id: number, context: PaletteContext) =>
    availableCards(Math.floor(id / 1000), '', context).find((c) => c.id === id)!;
  // Heavy Cannon: 2 GP, 3 BP, needs Tier 2 or more.
  expect(card(2002, { ...player, gp: 13 })).toMatchObject({
    placeable: false,
    note: 'needs 1 more GP',
  });
  expect(card(2002, { ...player, bp: 99 })).toMatchObject({
    placeable: false,
    note: '2 BP over the limit',
  });
  expect(card(2002, { ...player, classId: 1 }).note).toBe('needs Tier 2 or more');
  expect(card(2002, player)).toMatchObject({ placeable: true, note: '' });
  // Super Machine Gun is for Tier 3 or less.
  expect(card(2004, { ...player, classId: 4 }).note).toBe('needs Tier 3 or less');
});

test('search narrows the category by name', () => {
  const names = availableCards(2, 'cannon', player).map((c) => c.name);
  expect(names.length).toBeGreaterThan(0);
  expect(names.every((name) => name.toLowerCase().includes('cannon'))).toBe(true);
  expect(availableCards(2, '  HEAVY ', player).map((c) => c.id)).toEqual([2002]);
  expect(availableCards(2, 'zzzz', player)).toEqual([]);
});

test('the count is of the parts of the tabs shown', () => {
  const { unlocked, total } = unlockedCount(player);
  expect(total).toBe(PARTS.filter((p) => [1, 2, 3, 5].includes(Math.floor(p.id / 1000))).length);
  expect(unlocked).toBeLessThanOrEqual(total);
  expect(unlockedCount({ ...player, level: 0 }).unlocked).toBeLessThan(unlocked);
  expect(unlockedCount({ ...player, unlockedParts: [1001, 2001] }).unlocked).toBe(2);
});
