import { expect, test } from 'bun:test';
import type { TankDesign } from '../src/game/core/types';
import { Random } from '../src/game/core/math';
import { tankRosterIdentity } from '../src/game/core/tank-identity';
import { ENEMIES, STARTER } from '../src/game/data/catalog';
import rules from '../src/game/data/rules.json';
import { availableWaves, matchesRule, rollWave, UnitRoster } from '../src/game/simulation/waves';
import { World } from '../src/game/simulation/world';

// Characterization: these pin today's seeded selections exactly. A change in any
// random draw, roster batch or wave table shows up here as a different name list.
// Re-pinned for step K2 (enemy stats from the build, the widened bounds of `rules.json`): a rule
// whose pool gained tanks draws from a larger pool, so the same seed picks other names. Every
// value below is the new output of the same seeded code; the structure of each test is unchanged.
const names = (designs: readonly TankDesign[]) => designs.map((tank) => tank.name);
const table = (roster: UnitRoster) =>
  Object.fromEntries([...roster.units].map(([key, list]) => [key, names(list)]));
const initialTable = {
  TinyDeadHead: ['Whispy', 'Floaty'],
  SmallDeadHead: ['Whispy', 'Squirt'],
  SmallFighter: ['Pew Pew', 'Gnat'],
  Balanced: ['Rockets'],
  EarlyHeavy: ['Sticky Again', 'Returned'],
  MediumDeadHead: ['Pillbug'],
  Fighter: ['Double Blaster'],
  LightHeavy: ['Hide and Seek'],
  HeavyMiniBoss: ['Biomass'],
};
// The other repeat keys draw names they already hold, so three keys gain a name.
const REPEAT_ADDED = {
  SmallDeadHead: ['Swift'],
  LightHeavy: ['Rocketz'],
  HeavyFighter: ['Icarus'],
};
// The names each key gained between two tables.
const addedNames = (before: Record<string, string[]>, after: Record<string, string[]>) =>
  Object.fromEntries(
    Object.entries(after)
      .map(([key, list]) => [key, list.filter((name) => !before[key]?.includes(name))])
      .filter(([, list]) => list.length),
  );
function localEnemy(): TankDesign {
  const tank = { ...STARTER, id: 'L10000001', name: 'Local enemy', avatar: false };
  delete tank.sourceCode;
  return tank;
}

test('seed 781 loads the initial batch, then the seven and ten batches, then seventeen', () => {
  const roster = new UnitRoster(new Random(781));
  expect(table(roster)).toEqual(initialTable);
  for (const distance of [1, 2, 3, 3, 5, 7, 8, 9, 10, 12]) roster.update(distance);
  expect([roster.stage, roster.traversed]).toEqual([2, 10]);
  expect(table(roster)).toEqual({
    ...initialTable,
    SmallDeadHead: ['Whispy', 'Squirt', 'Swift'],
    SmallFighter: ['Pew Pew', 'Gnat', 'Circle and Shoot', 'Decoy Tank'],
    Fighter: ['Double Blaster', 'Repulsor', 'Double Barrel'],
    LightHeavy: ['Hide and Seek', 'Blind Wrath'],
    Heavy: ['Widower', 'Stun and Kill'],
    VeryHeavy: ['Cruiser'],
    SmallSupport: ['Healer'],
    HeavyFighter: ['Plan B', 'Incoming'],
    SuperFighter: ['Talon'],
    FighterMiniBoss: ['Loki'],
  });
  for (const distance of [17, 18, 19, 20, 30]) roster.update(distance);
  expect([roster.stage, roster.traversed]).toEqual([3, 15]);
  const after = table(roster);
  expect(after.Fighter).toEqual([
    'Double Blaster',
    'Repulsor',
    'Double Barrel',
    'Impaled',
    'Blade Runner',
  ]);
  expect(after.HeavyMiniBoss).toEqual(['Biomass', 'Ajax']);
  expect(after.HeavyFighter).toEqual(['Plan B', 'Incoming', 'Icarus']);
  // No Open* keys: they belong to the Local batches only.
  expect(Object.keys(after).some((key) => key.startsWith('Open'))).toBe(false);
});

test('the repeat batch loads only on a multiple of 15 visits and at distance 30 or more', () => {
  // Visits 1 to 14 at distance 30 never trigger it: the visit count is not a multiple of 15.
  const roster = new UnitRoster(new Random(781));
  for (let visit = 1; visit <= 13; visit++) roster.update(30);
  const before = table(roster);
  roster.update(30);
  expect(roster.traversed).toBe(14);
  expect(table(roster)).toEqual(before);
  // Visit 15 below distance 30 does not trigger it either.
  roster.update(29);
  expect(roster.traversed).toBe(15);
  expect(table(roster)).toEqual(before);
  // Visit 15 at distance 30 (both conditions) loads it.
  const both = new UnitRoster(new Random(781));
  for (let visit = 1; visit <= 14; visit++) both.update(30);
  const beforeBoth = table(both);
  both.update(30);
  expect(both.traversed).toBe(15);
  expect(addedNames(beforeBoth, table(both))).toEqual(REPEAT_ADDED);
});

test('saved enemy tanks switch to the Local batches and join only the keys they match', () => {
  const local = localEnemy();
  const roster = new UnitRoster(new Random(781), [local]);
  // The starter matches no initial key, so no extra coin is drawn and the table is unchanged.
  expect(table(roster)).toEqual(initialTable);
  for (const distance of [1, 2, 3, 4, 5, 7, 8, 9, 10, 12]) roster.update(distance);
  const after = table(roster);
  expect(after.OpenEarlyUnit).toEqual(['Disgusted', 'Incoming', 'Double Blaster']);
  expect(after.OpenFighter).toEqual(['Quil-Bug', 'Local enemy', 'Returned']);
  expect(after.OpenHeavy).toEqual(['Fully Loaded', 'Cruiser']);
  expect(after.OpenMiniBoss).toEqual(['Ajax', 'Loki']);
  expect(Object.entries(after).filter(([, list]) => list.includes('Local enemy'))).toEqual([
    ['OpenFighter', ['Quil-Bug', 'Local enemy', 'Returned']],
  ]);
});

test('seed 781 rolls these waves from its own roster at each distance', () => {
  const rng = new Random(781);
  const roster = new UnitRoster(rng);
  const rolls = [-1, 0, 1, 2, 3, 5, 7, 9.5].map((distance) => {
    const wave = rollWave(distance, rng, [], roster);
    return [distance, wave.scale, names(wave.designs)];
  });
  expect(rolls).toEqual([
    [-1, 1, ['Squirt', 'Squirt', 'Whispy', 'Pillbug', 'Pillbug']],
    [0, 1, ['Floaty', 'Floaty', 'Whispy', 'Whispy', 'Whispy', 'Squirt', 'Squirt']],
    [1, 1, ['Floaty', 'Whispy', 'Whispy', 'Whispy', 'Whispy']],
    [2, 1, ['Floaty', 'Whispy', 'Whispy', 'Whispy']],
    [3, 1, ['Whispy', 'Pew Pew', 'Pew Pew', 'Whispy']],
    [5, 1.2, ['Floaty', 'Pew Pew', 'Pew Pew', 'Pew Pew', 'Squirt', 'Squirt', 'Squirt', 'Whispy']],
    [7, 1.2, ['Floaty', 'Floaty', 'Gnat', 'Gnat', 'Squirt', 'Squirt', 'Rockets']],
    [
      9.5,
      1.3,
      [
        'Floaty',
        'Floaty',
        'Floaty',
        'Rockets',
        'Rockets',
        'Rockets',
        'Rockets',
        'Hide and Seek',
        'Hide and Seek',
        'Whispy',
        'Whispy',
      ],
    ],
  ]);
});

test('without a roster the wave draws straight from the built-in enemies', () => {
  expect(names(rollWave(1, new Random(5)).designs)).toEqual(['Deadhead', 'Tester', 'Tester']);
});

test('distance bands switch at 0, 10 and 20 and local-only options need saved enemies', () => {
  const counts = [-0.5, 0, 2.9, 3, 9.99, 10, 19.99, 20].map((distance) => [
    distance,
    availableWaves(distance).length,
    availableWaves(distance, true).length,
  ]);
  // Bounds compare the floored distance: 2.9 is still 2, so only the two maxDistance 2 options.
  const optionKeys = (distance: number) =>
    availableWaves(distance).map((option) => option.instructions.map((i) => i.key).join('+'));
  expect(optionKeys(2.9)).toEqual([
    'TinyDeadHead+SmallDeadHead',
    'TinyDeadHead+SmallDeadHead+SmallDeadHead',
  ]);
  expect(optionKeys(3)).toEqual([
    'TinyDeadHead+EarlyHeavy+SmallDeadHead+SmallDeadHead',
    'TinyDeadHead+SmallFighter+SmallDeadHead',
  ]);
  expect(counts).toEqual([
    [-0.5, 1, 1],
    [0, 2, 2],
    [2.9, 2, 2],
    [3, 2, 2],
    [9.99, 6, 8],
    [10, 5, 7],
    [19.99, 6, 9],
    [20, 7, 10],
  ]);
});

test('a missing roster key takes a built-in enemy that matches, and no wave comes up short', () => {
  const full = rollWave(1, new Random(781), [], new UnitRoster(new Random(781)));
  const roster = new UnitRoster(new Random(781));
  roster.units.delete('SmallDeadHead');
  const wave = rollWave(1, new Random(781), [], roster);
  // The same option and counts as with the key loaded, and every position is filled.
  expect(wave.scale).toBe(full.scale);
  expect(wave.designs).toHaveLength(full.designs.length);
  for (const tank of wave.designs.slice(1)) {
    expect(ENEMIES).toContain(tank);
    expect(matchesRule(tank, rules.SmallDeadHead)).toBe(true);
  }
});

test('a fallback pick is kept under its key, so its kills count there', () => {
  const roster = new UnitRoster(new Random(781));
  roster.units.clear();
  const [tank] = roster.tanksFor('SmallDeadHead');
  expect(roster.units.get('SmallDeadHead')).toEqual([tank]);
  expect(roster.lookupKey(tankRosterIdentity(tank))).toBe('SmallDeadHead');
  // Kept like a loaded pick: the next wave takes the same tank.
  expect(roster.tanksFor('SmallDeadHead')).toEqual([tank]);
});

test('a fallback never takes the kills of a tank another key already lists', () => {
  const roster = new UnitRoster(new Random(781));
  roster.units = new Map([['TinyDeadHead', [...ENEMIES]]]);
  // `OpenFighter` sorts before `TinyDeadHead`: a second listing there would win the lookup.
  const [tank] = roster.tanksFor('OpenFighter');
  expect(matchesRule(tank, rules.OpenFighter)).toBe(true);
  expect(roster.units.has('OpenFighter')).toBe(false);
  expect(roster.lookupKey(tankRosterIdentity(tank))).toBe('TinyDeadHead');
});

// Plan, workstream H, "Gaps": community-only sources, or a tier nothing enabled has, still fill
// every wave. A roster without a key is what such a source leaves behind.
test.each([
  ['community-only with no matching tank', []],
  ['community-only with one tier empty elsewhere', ['OpenFighter']],
] as const)('every wave is filled: %s', (_, communityKeys) => {
  const community = localEnemy();
  const keys = Object.keys(rules) as (keyof typeof rules)[];
  const full = new UnitRoster(new Random(1));
  for (const key of keys) full.units.set(key, [ENEMIES.find((t) => matchesRule(t, rules[key]))!]);
  for (const distance of [-1, 0, 3, 4, 6, 8, 10, 12, 14, 16, 18, 20, 22, 24, 26, 28])
    for (let seed = 0; seed < 60; seed++) {
      const roster = new UnitRoster(new Random(seed));
      roster.units.clear();
      for (const key of communityKeys) roster.units.set(key, [community]);
      const wave = rollWave(distance, new Random(seed), [community], roster);
      const expected = rollWave(distance, new Random(seed), [community], full);
      expect(wave.designs).toHaveLength(expected.designs.length);
      for (const [key, [tank]] of roster.units)
        if (!(communityKeys as readonly string[]).includes(key)) {
          expect(ENEMIES).toContain(tank);
          expect(matchesRule(tank, rules[key as keyof typeof rules])).toBe(true);
        }
      expect(wave.designs.every((tank) => tank === community || ENEMIES.includes(tank))).toBe(true);
    }
});

test('a new seeded world fills its first field with these enemies, positions and facings', () => {
  const world = new World([], [], 781);
  expect(table(world.roster)).toEqual(initialTable);
  world.jump({ x: 1, y: 0 });
  const next = world.transit!.next;
  expect(next.scale).toBe(1);
  // The wave is what it was before the piñata: its own stream leaves the rules' draws alone.
  const wave = next.enemies.filter((tank) => !tank.pinata);
  expect(wave.map((tank) => [tank.design.name, tank.x, tank.y, tank.rotation])).toEqual([
    ['Whispy', 62, 137, -34],
    ['Whispy', 127, 68, -156],
    ['Whispy', -151, -49, 46],
    ['Squirt', -81, 82, 179],
    ['Squirt', 119, -191, -58],
    ['Squirt', 166, -119, -140],
  ]);
});
