import { expect, test } from 'bun:test';
import { ENEMIES } from '../src/game/data/catalog';
import rules from '../src/game/data/rules.json';
import { matchesRule } from '../src/game/simulation/waves';

// Enemy stats come from the build now (`playStats`), so the numbers a wave rule compares changed
// for most built-in tanks. The decision of 2026-12-03 (plan, section 2): the bounds in
// `rules.json` are widened just enough that every rule still matches every built-in tank it
// matched before, and may gain tanks. These tests keep that true:
//
//   1. `BEFORE` is a literal copy of what each rule matched on the stored stats (develop before
//      step K2). After the change each rule must still match every one of them.
//   2. No rule is empty.
//   3. `AFTER` is a literal copy of the members now, so a later change of a formula, a constant
//      or a bound shows up here as a visible diff. A change that adds or drops a member updates
//      this list on purpose.
//
// Members are names of the built-in enemies (`ENEMIES`), in catalog order.

const BEFORE: Record<keyof typeof rules, string[]> = {
  TinyDeadHead: ['Whispy', 'Floaty'],
  SmallDeadHead: ['Swift', 'Squirt'],
  SmallFighter: [
    'Flittering Terror',
    'Circle and Shoot',
    'Carrier Fighter',
    'Decoy Tank',
    'Gnat',
    'Pew Pew',
  ],
  Balanced: ['Disgusted', 'Rockets', 'Rocketz'],
  EarlyHeavy: ['Sticky Again', 'Returned'],
  MediumDeadHead: ['Pillbug'],
  Fighter: ['Blade Runner', 'Payload', 'Double Blaster', 'Repulsor', 'Impaled', 'Double Barrel'],
  LightHeavy: ['Rocketz', 'Blind Wrath', 'Hide and Seek'],
  HeavyMiniBoss: ['Biomass', 'Ajax'],
  Heavy: ['Fully Loaded', 'Widower', 'Stun and Kill'],
  VeryHeavy: ['Cruiser'],
  SmallSupport: ['Healer'],
  HeavyFighter: ['Silent Killer', 'Plan B', 'Icarus', 'Incoming'],
  SuperFighter: ['Talon'],
  FighterMiniBoss: ['Loki'],
  OpenEarlyUnit: [
    'Silent Killer',
    'Blade Runner',
    'Plan B',
    'Payload',
    'Circle and Shoot',
    'Double Blaster',
    'Repulsor',
    'Carrier Fighter',
    'Impaled',
    'Disgusted',
    'Decoy Tank',
    'Rockets',
    'Gnat',
    'Double Barrel',
    'Rocketz',
    'Incoming',
    'Blind Wrath',
    'Hide and Seek',
    'Sticky Again',
    'Returned',
    'Healer',
  ],
  OpenFighter: [
    'Silent Killer',
    'Flittering Terror',
    'Blade Runner',
    'Plan B',
    'Payload',
    'Talon',
    'Icarus',
    'Circle and Shoot',
    'Double Blaster',
    'Repulsor',
    'Whispy',
    'Floaty',
    'Carrier Fighter',
    'Horned Tank',
    'Impaled',
    'Disgusted',
    'Decoy Tank',
    'Swift',
    'Tester',
    'Tester Tiny',
    'Squirt',
    'Rockets',
    'Gnat',
    'Deadhead',
    'Moebus',
    'Double Barrel',
    'Rocketz',
    'Incoming',
    'Blind Wrath',
    'Hide and Seek',
    'Sticky Again',
    'Returned',
    'Healer',
    'Cruiser',
    'Fully Loaded',
    'Widower',
    'Stun and Kill',
    'Pew Pew',
    'Pillbug',
  ],
  OpenHeavy: ['Cruiser', 'Fully Loaded'],
  OpenMiniBoss: ['Loki', 'Biomass', 'Ajax'],
  // The tier 7 and 8 rules did not exist then.
  Tier7Unit: [],
  Tier7MiniBoss: [],
  Tier8Unit: [],
  Tier8MiniBoss: [],
};

const AFTER: Record<keyof typeof rules, string[]> = {
  TinyDeadHead: ['Whispy', 'Floaty', 'Swift', 'Tester', 'Tester Tiny', 'Squirt', 'Deadhead'],
  SmallDeadHead: ['Whispy', 'Floaty', 'Swift', 'Tester', 'Tester Tiny', 'Squirt', 'Deadhead'],
  SmallFighter: [
    'Flittering Terror',
    'Circle and Shoot',
    'Carrier Fighter',
    'Decoy Tank',
    'Gnat',
    'Pew Pew',
  ],
  Balanced: ['Disgusted', 'Rockets', 'Rocketz'],
  EarlyHeavy: ['Hide and Seek', 'Sticky Again', 'Returned'],
  MediumDeadHead: ['Pillbug'],
  Fighter: ['Blade Runner', 'Payload', 'Double Blaster', 'Repulsor', 'Impaled', 'Double Barrel'],
  LightHeavy: ['Rocketz', 'Blind Wrath', 'Hide and Seek', 'Sticky Again', 'Returned', 'Healer'],
  HeavyMiniBoss: ['Biomass', 'Ajax'],
  Heavy: ['Fully Loaded', 'Widower', 'Stun and Kill'],
  VeryHeavy: ['Cruiser'],
  SmallSupport: ['Healer'],
  HeavyFighter: ['Silent Killer', 'Plan B', 'Icarus', 'Incoming'],
  SuperFighter: ['Talon'],
  FighterMiniBoss: ['Loki'],
  OpenEarlyUnit: [
    'Silent Killer',
    'Blade Runner',
    'Plan B',
    'Payload',
    'Icarus',
    'Circle and Shoot',
    'Double Blaster',
    'Repulsor',
    'Carrier Fighter',
    'Impaled',
    'Disgusted',
    'Decoy Tank',
    'Rockets',
    'Gnat',
    'Double Barrel',
    'Rocketz',
    'Incoming',
    'Blind Wrath',
    'Hide and Seek',
    'Sticky Again',
    'Returned',
    'Healer',
    'Pew Pew',
  ],
  OpenFighter: [
    'Loki',
    'Silent Killer',
    'Flittering Terror',
    'Blade Runner',
    'Plan B',
    'Payload',
    'Talon',
    'Icarus',
    'Circle and Shoot',
    'Double Blaster',
    'Repulsor',
    'Whispy',
    'Floaty',
    'Carrier Fighter',
    'Horned Tank',
    'Impaled',
    'Disgusted',
    'Decoy Tank',
    'Swift',
    'Tester',
    'Tester Tiny',
    'Squirt',
    'Rockets',
    'Gnat',
    'Deadhead',
    'Moebus',
    'Double Barrel',
    'Rocketz',
    'Incoming',
    'Blind Wrath',
    'Hide and Seek',
    'Sticky Again',
    'Returned',
    'Healer',
    'Quil-Bug',
    'Cruiser',
    'Fully Loaded',
    'Widower',
    'Stun and Kill',
    'Pew Pew',
    'Pillbug',
  ],
  OpenHeavy: ['Cruiser', 'Fully Loaded', 'Stun and Kill'],
  OpenMiniBoss: ['Loki', 'Biomass', 'Ajax'],
  Tier7Unit: ['Bastion', 'Skybreaker'],
  Tier7MiniBoss: ['Warlord'],
  Tier8Unit: ['Colossus', 'Tempest'],
  Tier8MiniBoss: ['Leviathan'],
};

const ruleNames = Object.keys(rules) as (keyof typeof rules)[];
const members = (rule: keyof typeof rules) =>
  ENEMIES.filter((tank) => matchesRule(tank, rules[rule])).map((tank) => tank.name);

test('the snapshots name every rule and only built-in enemies, once each', () => {
  expect(Object.keys(BEFORE)).toEqual(ruleNames);
  expect(Object.keys(AFTER)).toEqual(ruleNames);
  const names = ENEMIES.map((tank) => tank.name);
  expect(new Set(names).size).toBe(names.length);
  for (const list of [...Object.values(BEFORE), ...Object.values(AFTER)]) {
    expect(new Set(list).size).toBe(list.length);
    for (const name of list) expect(names).toContain(name);
  }
});

test('every rule still matches every built-in tank it matched on the stored stats', () => {
  for (const rule of ruleNames) {
    const now = members(rule);
    expect({ rule, lost: BEFORE[rule].filter((name) => !now.includes(name)) }).toEqual({
      rule,
      lost: [],
    });
  }
});

test('no rule matches zero built-in tanks', () => {
  for (const rule of ruleNames)
    expect({ rule, count: members(rule).length }).not.toEqual({ rule, count: 0 });
});

test('the members of every rule are exactly these', () => {
  const now = Object.fromEntries(ruleNames.map((rule) => [rule, members(rule)]));
  // Compared as sets per rule: the order is the catalog's, which is not what this pins.
  for (const rule of ruleNames) expect([...now[rule]].sort()).toEqual([...AFTER[rule]].sort());
});

test('a rule gained tanks only where the widened bounds say so', () => {
  const gained = Object.fromEntries(
    ruleNames
      .map((rule) => [rule, AFTER[rule].filter((name) => !BEFORE[rule].includes(name)).sort()])
      .filter(([, list]) => list.length),
  );
  expect(gained).toEqual({
    TinyDeadHead: ['Deadhead', 'Squirt', 'Swift', 'Tester', 'Tester Tiny'],
    SmallDeadHead: ['Deadhead', 'Floaty', 'Tester', 'Tester Tiny', 'Whispy'],
    EarlyHeavy: ['Hide and Seek'],
    LightHeavy: ['Healer', 'Returned', 'Sticky Again'],
    OpenEarlyUnit: ['Icarus', 'Pew Pew'],
    OpenFighter: ['Loki', 'Quil-Bug'],
    OpenHeavy: ['Stun and Kill'],
    Tier7Unit: ['Bastion', 'Skybreaker'],
    Tier7MiniBoss: ['Warlord'],
    Tier8Unit: ['Colossus', 'Tempest'],
    Tier8MiniBoss: ['Leviathan'],
  });
});
