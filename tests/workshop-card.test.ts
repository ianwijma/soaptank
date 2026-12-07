import { expect, test } from 'bun:test';
import { STARTER } from '../src/game/data/catalog';
import type { WorkshopCard } from '../src/game/core/workshop-api';
import { cardWeaponLines, tankCardFacts, usesText } from '../src/game/core/workshop-card';

// What a workshop card says (plan, workstream G, decisions 24, 27, 73, 91, 119). The picture is the
// shared renderer's and is checked in the browser with the pages that show cards.

const card = (change: Partial<WorkshopCard> = {}): WorkshopCard => ({
  id: 'abc',
  name: 'Foam Fortress',
  publisher: { id: 'p1', handle: 'foamwright' },
  version: 3,
  code: 'ST2.x',
  tier: 5,
  fromLevel: 4,
  usableAsEnemy: true,
  usableByPlayer: true,
  uses: { total: 18_240, recent: 2310 },
  createdAt: 1,
  updatedAt: 2,
  ...change,
});

test('uses read as whole numbers, then thousands and millions, and are cut, never rounded up', () => {
  expect(usesText(0)).toBe('0');
  expect(usesText(999)).toBe('999');
  expect(usesText(2310)).toBe('2,310');
  expect(usesText(9999)).toBe('9,999');
  expect(usesText(10_000)).toBe('10k');
  expect(usesText(18_240)).toBe('18.2k');
  expect(usesText(18_299)).toBe('18.2k');
  expect(usesText(999_999)).toBe('999.9k');
  expect(usesText(1_000_000)).toBe('1M');
  expect(usesText(1_480_000)).toBe('1.4M');
  expect(usesText(999_999_999)).toBe('999.9M');
  expect(usesText(2_000_000_000)).toBe('2B');
  // A figure that is not a count is not shown as more than nothing.
  expect(usesText(-5)).toBe('0');
  expect(usesText(Number.NaN)).toBe('0');
});

test('a card names tier with the word Tier, the level to use it from, the marks and the version', () => {
  const facts = tankCardFacts(card());
  expect(facts).toEqual({
    name: 'Foam Fortress',
    publisher: 'foamwright',
    tier: 5,
    tierLabel: 'Tier 5',
    fromLevel: 'from level 4',
    roles: ['Player', 'Enemy'],
    version: 'v3',
    usesTotal: '18.2k',
    usesRecent: '2,310',
  });
});

test('the marks of a tank are the roles it is marked for, and an enemy-only tank has no level', () => {
  expect(tankCardFacts(card({ usableByPlayer: false, fromLevel: null }))).toMatchObject({
    roles: ['Enemy'],
    fromLevel: null,
  });
  expect(tankCardFacts(card({ usableAsEnemy: false })).roles).toEqual(['Player']);
});

test('the publisher of a deleted account is null, never an empty name', () => {
  expect(tankCardFacts(card({ publisher: { id: null, handle: null } })).publisher).toBeNull();
});

test('the weapon lines name primary, secondary and passive in full', () => {
  const lines = cardWeaponLines(STARTER);
  expect(lines.map((line) => line.label)).toEqual(['Primary', 'Secondary', 'Passive']);
  // The starter carries one basic cannon and nothing else.
  expect(lines[0].text).toBe('1 Basic Cannon');
  expect(lines[1].text).toBe('N/A');
  expect(lines[2].text).toBe('N/A');
});
