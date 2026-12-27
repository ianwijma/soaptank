import { expect, test } from 'bun:test';
import { STARTER } from '../src/game/data/catalog';
import { tankFacts, tankWeapons } from '../src/game/core/tank-info';

const tank = (...ids: number[]) => ({
  ...STARTER,
  parts: ids.map((type, i) => ({ ...STARTER.parts[1], key: String(i), type })),
});
const said = (list: ReturnType<typeof tankWeapons>) => list.map(({ count, name }) => [count, name]);

test('the weapons are told by kind, sorted and counted, with their whole names', () => {
  expect(said(tankWeapons(STARTER, 2))).toEqual([[1, 'Basic Cannon']]);
  expect(tankWeapons(STARTER, 3)).toEqual([]);
  expect(said(tankWeapons(tank(2003, 2001, 2001, 2002, 3001, 5001), 2))).toEqual([
    [2, 'Basic Cannons'],
    [1, 'Heavy Cannon'],
    [1, 'Machine Gun'],
  ]);
  expect(said(tankWeapons(tank(2001, 2002, 2003, 3001, 5001), 3))).toEqual([[1, 'Sticky Burst']]);
  expect(tankWeapons(tank(5005, 5002, 5001), 5).map(({ type }) => type)).toEqual([
    5001, 5002, 5005,
  ]);
});
test('speed and armor are the tier’s, not the current life or an enemy’s multipliers', () => {
  const facts = tankFacts({ ...tank(3001), classId: 4, life: 17, speed: 99 });
  expect([facts.tier, facts.speed, facts.armor]).toEqual(['4', '0.45', '200%']);
  expect(facts.primary).toEqual([]);
  expect(said(facts.secondary)).toEqual([[1, 'Sticky Burst']]);
  expect(tankFacts({ ...STARTER, classId: 2 }).armor).toBe('110%');
});
