import { expect, test } from 'bun:test';
import { ENEMIES, costs, enemyGunBudget, partById } from '../src/game/data/catalog';
import rules from '../src/game/data/rules.json';
import roster from '../src/game/data/roster.json';
import { buildPointsCap } from '../src/game/core/tiers';
import { playStats } from '../src/game/simulation/play-stats';
import { matchesRule } from '../src/game/simulation/waves';

// The six built-in tier 7 and 8 enemies (decision 30): two units per tier and one mini boss per
// tier. Enemies fire only enemy-category parts, so they are built from bubbles, 4xxx weapons and
// 6xxx behaviors.

const BY_NAME = (name: string) => ENEMIES.find((tank) => tank.name === name)!;
const EXPECTED = [
  { name: 'Bastion', tier: 7, rule: 'Tier7Unit' },
  { name: 'Skybreaker', tier: 7, rule: 'Tier7Unit' },
  { name: 'Warlord', tier: 7, rule: 'Tier7MiniBoss' },
  { name: 'Colossus', tier: 8, rule: 'Tier8Unit' },
  { name: 'Tempest', tier: 8, rule: 'Tier8Unit' },
  { name: 'Leviathan', tier: 8, rule: 'Tier8MiniBoss' },
] as const;

test('the new tanks compute to tier 7 and 8 and fit the enemy budgets', () => {
  for (const { name, tier } of EXPECTED) {
    const tank = BY_NAME(name);
    const stats = playStats(tank);
    expect({ name, tier: stats.tier }).toEqual({ name, tier });
    expect(tank.classId).toBe(tier);
    expect(tank.avatar).toBe(false);
    const { gp, bp } = costs(tank.parts);
    expect(gp).toBeLessThanOrEqual(enemyGunBudget(tier));
    expect(bp).toBeLessThanOrEqual(buildPointsCap(tier));
  }
});

test('the new tanks use only bubbles and enemy weapons and behaviors', () => {
  for (const { name } of EXPECTED)
    for (const part of BY_NAME(name).parts) {
      const id = part.type;
      expect(partById(id)).toBeDefined();
      expect(id < 2000 || (id >= 4000 && id < 5000) || (id >= 6000 && id < 7000)).toBe(true);
    }
});

test('each tier 7 and 8 rule has a tank, and the new tanks fit exactly their rule', () => {
  const keys = ['Tier7Unit', 'Tier7MiniBoss', 'Tier8Unit', 'Tier8MiniBoss'] as const;
  for (const key of keys)
    expect(ENEMIES.filter((tank) => matchesRule(tank, rules[key])).length).toBeGreaterThan(0);
  for (const { name, rule } of EXPECTED) {
    const hits = (Object.keys(rules) as (keyof typeof rules)[]).filter((key) =>
      matchesRule(BY_NAME(name), rules[key]),
    );
    expect({ name, hits }).toEqual({ name, hits: [rule] });
  }
});

test('mini bosses are tougher than the units of their tier', () => {
  const life = (name: string) => playStats(BY_NAME(name)).life;
  expect(life('Warlord')).toBeGreaterThan(Math.max(life('Bastion'), life('Skybreaker')));
  expect(life('Leviathan')).toBeGreaterThan(Math.max(life('Colossus'), life('Tempest')));
});

test('the tier 7 and 8 keys are only in the after-boss batch, and every key is a rule', () => {
  const tierKeys = ['Tier7Unit', 'Tier7MiniBoss', 'Tier8Unit', 'Tier8MiniBoss'];
  expect(roster.afterBoss).toEqual(tierKeys);
  for (const [name, list] of Object.entries(roster))
    if (name !== 'afterBoss') for (const key of tierKeys) expect(list).not.toContain(key);
  for (const list of Object.values(roster)) for (const key of list) expect(key in rules).toBe(true);
});
