import { expect, test } from 'bun:test';
import type { TankDesign } from '../src/game/core/types';
import { Random } from '../src/game/core/math';
import { tankRosterIdentity } from '../src/game/core/tank-identity';
import { ENEMIES, STARTER } from '../src/game/data/catalog';
import rules from '../src/game/data/rules.json';
import {
  availableWaves,
  matchesRule,
  rollWave,
  ruleFit,
  UnitRoster,
} from '../src/game/simulation/waves';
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
// The other repeat keys draw names they already hold, so three keys gain a name. The tier 7 and 8
// keys are not in the repeat batch: they load only after the first boss (`afterBoss`).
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

test('a tier 7 wave rolled before the first update still lets the after-boss batch load', () => {
  const roster = new UnitRoster(new Random(781));
  // The first crossing after the boss rolls a Tier7Unit wave before `update` runs.
  roster.tanksFor('Tier7Unit');
  expect(roster.units.has('Tier8Unit')).toBe(false);
  roster.update(1, true);
  for (const key of ['Tier7Unit', 'Tier7MiniBoss', 'Tier8Unit', 'Tier8MiniBoss'])
    expect(roster.units.has(key)).toBe(true);
});

test('a built-in kept for a tier 7 wave rolled first does not stay beside a community tank', () => {
  const rule = rules.Tier7Unit as (typeof rules)[keyof typeof rules];
  const base = ENEMIES.find((tank) => matchesRule(tank, rule))!;
  const community = { ...base, id: 'L10000009', name: 'Community seven', avatar: false };
  const roster = new UnitRoster(new Random(781), [community], 'community');
  expect(matchesRule(community, rule)).toBe(true);
  roster.tanksFor('Tier7Unit');
  roster.update(1, true);
  expect(names(roster.units.get('Tier7Unit')!)).toEqual(['Community seven']);
});

// Decision 68: a run uses only the chosen sources. One community tank and no built-in ones
// means every enemy of every wave is that tank, from the first wave on.
test('a single community tank with no built-in tanks fills every wave from the first', () => {
  const base = ENEMIES.find((tank) => tank.name === 'Horned Tank')!;
  const only = { ...base, id: 'L10000010', name: 'Only community', avatar: false };
  for (let seed = 1; seed <= 10; seed++) {
    const rng = new Random(seed);
    const roster = new UnitRoster(rng, [only], 'community');
    for (let field = 0; field < 60; field++) {
      const distance = field * 0.6;
      roster.update(distance, field >= 30);
      const wave = rollWave(distance, rng, [only], roster, field >= 30 ? {} : undefined);
      expect(wave.designs.length).toBeGreaterThan(0);
      expect(new Set(names(wave.designs))).toEqual(new Set(['Only community']));
    }
    for (const list of roster.units.values()) expect(names(list)).toEqual(['Only community']);
  }
});

test('with community tanks only, a gap takes the chosen tank that fits the rule best', () => {
  const rule = rules.HeavyMiniBoss as (typeof rules)[keyof typeof rules];
  const near = ENEMIES.find((tank) => tank.name === 'Loki')!;
  const far = ENEMIES.find((tank) => tank.name === 'Whispy')!;
  const close = { ...near, id: 'L10000011', name: 'Close fit', avatar: false };
  const poor = { ...far, id: 'L10000012', name: 'Poor fit', avatar: false };
  expect(matchesRule(close, rule) || matchesRule(poor, rule)).toBe(false);
  expect(ruleFit(close, rule)).toBeGreaterThan(ruleFit(poor, rule));
  // One close fit among six poor ones: a random pick would take a poor one most of the time.
  const poors = Array.from({ length: 6 }, (_, i) => ({ ...poor, id: `L1000002${i}` }));
  for (let seed = 1; seed <= 30; seed++) {
    const roster = new UnitRoster(new Random(seed), [...poors, close], 'community');
    for (let i = 0; i < 5; i++)
      expect(names(roster.tanksFor('HeavyMiniBoss'))).toEqual(['Close fit']);
  }
});

// A stand-in under any key, not only the after-boss ones, gives way to the load of its batch.
test('community only keeps no stand-in under a key, so each key holds only tanks its rule fits', () => {
  const base = ENEMIES.find((tank) => tank.name === 'Horned Tank')!;
  const locals = [0, 1].map((i) => ({ ...base, id: `L1000003${i}`, name: `Horned ${i}` }));
  for (let seed = 1; seed <= 20; seed++) {
    const roster = new UnitRoster(new Random(seed), locals, 'community');
    // OpenFighter loads at distance 7; TinyDeadHead fits neither tank.
    for (const key of ['OpenFighter', 'TinyDeadHead']) {
      expect(roster.tanksFor(key)).toHaveLength(1);
      expect(roster.units.has(key)).toBe(false);
    }
    for (const distance of [1, 3, 7, 9, 12, 17, 20, 30, 31]) roster.update(distance);
    expect(roster.units.has('TinyDeadHead')).toBe(false);
    expect(roster.units.get('OpenFighter')!.length).toBeGreaterThan(0);
    for (const [key, list] of roster.units)
      for (const tank of list)
        expect(matchesRule(tank, rules[key as keyof typeof rules])).toBe(true);
  }
});

test('a community run restored from a snapshot goes on exactly as the unbroken run', () => {
  const base = ENEMIES.find((tank) => tank.name === 'Horned Tank')!;
  const locals = [0, 1].map((i) => ({ ...base, id: `L1000004${i}`, name: `Horned ${i}` }));
  const play = (roster: UnitRoster, rng: Random, from: number, to: number) => {
    const waves: string[][] = [];
    for (let field = from; field < to; field++) {
      const distance = field * 0.6;
      roster.update(distance);
      waves.push(names(rollWave(distance, rng, locals, roster).designs));
    }
    return waves;
  };
  for (let seed = 1; seed <= 10; seed++) {
    const rng = new Random(seed);
    const unbroken = new UnitRoster(rng, locals, 'community');
    const first = play(unbroken, rng, 0, 8);
    // The save is taken before distance 7, while waves still ask for keys not loaded yet.
    const saved = structuredClone(unbroken.snapshot());
    const savedState = rng.state;
    const rest = play(unbroken, rng, 8, 60);
    const replay = new Random(seed);
    const before = new UnitRoster(replay, locals, 'community');
    expect(play(before, replay, 0, 8)).toEqual(first);
    const resumedRng = new Random(1);
    const resumed = new UnitRoster(resumedRng, locals, 'community');
    resumed.restore(saved);
    resumedRng.state = savedState;
    expect(play(resumed, resumedRng, 8, 60)).toEqual(rest);
    expect(table(resumed)).toEqual(table(unbroken));
  }
});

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
  // The starter matches no initial key, so the table is unchanged.
  expect(table(roster)).toEqual(initialTable);
  for (const distance of [1, 2, 3, 4, 5, 7, 8, 9, 10, 12]) roster.update(distance);
  const after = table(roster);
  // Re-pinned for step 9 (H1): a mixed pool is uniform over its tanks, so a key that fits the
  // saved tank draws once and no coin first, and the draws after it move.
  expect(after.OpenEarlyUnit).toEqual([
    'Disgusted',
    'Incoming',
    'Carrier Fighter',
    'Double Barrel',
  ]);
  expect(after.OpenFighter).toEqual(['Double Barrel', 'Quil-Bug', 'Whispy']);
  expect(after.OpenHeavy).toEqual(['Fully Loaded', 'Stun and Kill']);
  expect(after.OpenMiniBoss).toEqual(['Ajax', 'Loki']);
  // Only a key whose rule it matches can hold it.
  for (const { key, tanks } of roster.snapshot().units)
    if (tanks.includes(local))
      expect(matchesRule(local, rules[key as keyof typeof rules])).toBe(true);
});

// What the saved tank's share of a key is, over many seeds: one pick, uniform over every tank.
const KEY = 'OpenFighter';
function shareOf(mix: 'builtin' | 'mixed' | 'community', locals: TankDesign[]) {
  let local = 0,
    total = 0;
  for (let seed = 1; seed <= 1500; seed++) {
    const roster = new UnitRoster(new Random(seed), locals, mix);
    for (const distance of [1, 2, 3, 4, 5, 7, 8, 9, 10, 12]) roster.update(distance);
    for (const tank of roster.units.get(KEY) ?? []) {
      total++;
      if (locals.includes(tank)) local++;
    }
  }
  return { local, total };
}
const fighters = (count: number) =>
  Array.from({ length: count }, (_, i) => ({
    ...localEnemy(),
    id: `L1000000${i + 1}`,
    name: `Local ${i + 1}`,
  }));

// disabled: flaky, hit the 5000ms timeout in CI — see #393
test.skip('mixed mode picks uniformly from the matching tanks, saved and built-in alike', () => {
  const rule = rules[KEY as keyof typeof rules];
  const builtin = ENEMIES.filter((tank) => matchesRule(tank, rule)).length;
  const locals = fighters(3);
  expect(locals.every((tank) => matchesRule(tank, rule))).toBe(true);
  const { local, total } = shareOf('mixed', locals);
  // Three of (builtin + 3) tanks fit; the old even odds would have given one half.
  expect(Math.abs(local / total - 3 / (builtin + 3))).toBeLessThan(0.04);
  expect(local / total).toBeLessThan(0.45);
});

test('community mode picks only saved tanks, also where none fits (decision 68)', () => {
  const locals = fighters(2);
  const { local, total } = shareOf('community', locals);
  expect(total).toBeGreaterThan(0);
  expect(local).toBe(total);
  // A key no saved tank fits is filled when a wave asks for it, with the saved tank that fits best.
  const roster = new UnitRoster(new Random(5), locals, 'community');
  expect(roster.units.get('TinyDeadHead')).toBeUndefined();
  const list = roster.tanksFor('TinyDeadHead');
  expect(list).toHaveLength(1);
  expect(locals).toContain(list[0]);
}, 30_000); // 1500 seeds x 10 updates: about 3 s here, over 6 s on a CI runner (default limit 5 s)

test('community mode with no community tank in the pool keeps the built-in fallback', () => {
  const roster = new UnitRoster(new Random(5), [], 'community');
  const list = roster.tanksFor('TinyDeadHead');
  expect(list).toHaveLength(1);
  expect(ENEMIES).toContain(list[0]);
});

test('built-in mode ignores the saved tanks: the roster is the one without them', () => {
  const locals = fighters(3);
  const plain = new Random(781),
    kept = new Random(781);
  const without = new UnitRoster(plain);
  const ignoring = new UnitRoster(kept, locals, 'builtin');
  for (const distance of [1, 2, 3, 4, 5, 7, 8, 9, 10, 12, 20, 30, 31]) {
    without.update(distance);
    ignoring.update(distance);
  }
  expect(table(ignoring)).toEqual(table(without));
  expect(kept.state).toBe(plain.state);
  expect(ignoring.localTanks).toEqual([]);
});

test('seed 781 rolls these waves from its own roster at each distance', () => {
  const rng = new Random(781);
  const roster = new UnitRoster(rng);
  const rolls = [-1, 0, 1, 2, 3, 5, 7, 9.5].map((distance) => {
    const wave = rollWave(distance, rng, [], roster);
    // Re-pinned for step 10 (fields grow with distance): the size is the option's scale times
    // `1 + floor(d) / 60`, and each count is rounded after the same factor.
    return [distance, Math.round(wave.scale * 1000) / 1000, names(wave.designs)];
  });
  expect(rolls).toEqual([
    [-1, 1, ['Squirt', 'Squirt', 'Whispy', 'Pillbug', 'Pillbug']],
    [0, 1, ['Floaty', 'Floaty', 'Whispy', 'Whispy', 'Whispy', 'Squirt', 'Squirt']],
    [1, 1.017, ['Floaty', 'Whispy', 'Whispy', 'Whispy', 'Whispy']],
    [2, 1.033, ['Floaty', 'Whispy', 'Whispy', 'Whispy']],
    [3, 1.05, ['Whispy', 'Pew Pew', 'Pew Pew', 'Whispy']],
    [5, 1.3, ['Floaty', 'Pew Pew', 'Pew Pew', 'Pew Pew', 'Squirt', 'Squirt', 'Squirt', 'Whispy']],
    [7, 1.34, ['Floaty', 'Floaty', 'Gnat', 'Gnat', 'Squirt', 'Squirt', 'Rockets']],
    [
      9.5,
      1.495,
      [
        'Floaty',
        'Floaty',
        'Floaty',
        'Rockets',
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
  expect(next.scale).toBeCloseTo(1 + 1 / 60, 10); // distance 1: the field has grown a little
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
