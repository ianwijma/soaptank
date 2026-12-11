import { expect, test } from 'bun:test';
import { AVATARS, costs, gunBudget, STARTER } from '../src/game/data/catalog';
import { RunPartUnlocks } from '../src/game/core/part-unlocks';
import { buildPointsCap } from '../src/game/core/tiers';
import { defaultUpgradeTank } from '../src/game/core/upgrade-offers';
import { validateBuild } from '../src/game/simulation/designer';
import { playStats } from '../src/game/simulation/play-stats';
import { usableTanks } from '../src/game/simulation/usable-tanks';
import { World, emptyInput } from '../src/game/simulation/world';

// Decision 58: built-in tier 7 and 8 player tanks, offered on level-up at levels 7 and 8.

const NEW = [
  { id: 'A10000070', name: 'Manta', tier: 7, level: 8, offered: false },
  { id: 'A10000071', name: 'Scorpion', tier: 7, level: 7, offered: true },
  { id: 'A10000072', name: 'Trident', tier: 7, level: 8, offered: false },
  { id: 'A10000073', name: 'Starship', tier: 8, level: 8, offered: false },
  { id: 'A10000074', name: 'Maelstrom', tier: 8, level: 8, offered: true },
  { id: 'A10000075', name: 'Kraken', tier: 8, level: 8, offered: false },
  { id: 'A10000076', name: 'Crab Fortress', tier: 8, level: 8, offered: false },
  { id: 'A10000077', name: 'Dragon', tier: 8, level: 8, offered: false },
] as const;
// Open question to the owner: which built-ins fill the other slots (decision 61). A slot is filled
// only by a tank whose gun points equal the level's budget exactly (t7: 35 at L7, 44 at L8; t8: 38
// at L7, 48 at L8), so today only Scorpion (L7) and Maelstrom (L8) are offered.
const tank = (id: string) => AVATARS.find((t) => t.id === id)!;
const NEW_WEAPONS = [3018, 2023, 2024, 3019, 3020];

test('each new tank computes to its tier and fits its gun point and build point caps', () => {
  for (const { id, name, tier, level } of NEW) {
    const design = tank(id);
    expect(design.name).toBe(name);
    expect(design.avatar).toBe(true);
    expect(playStats(design).tier).toBe(tier);
    expect(design.classId).toBe(tier);
    const { gp, bp } = costs(design.parts);
    expect(gp).toBeLessThanOrEqual(gunBudget(tier, level));
    expect(bp).toBeLessThanOrEqual(buildPointsCap(tier));
    // Every part is unlocked by the level, and the build passes the editor's save check.
    const unlocks = new RunPartUnlocks();
    unlocks.unlockThrough(level);
    expect(validateBuild(design, level, tier, unlocks.parts)).toEqual([]);
  }
});

test('they use the new weapons, Singularity only from level 8', () => {
  for (const { id, level } of NEW) {
    const types = new Set(tank(id).parts.map((part) => part.type));
    expect(NEW_WEAPONS.some((type) => types.has(type))).toBe(true);
    if (level < 8) expect(types.has(3020)).toBe(false);
  }
  expect(tank('A10000074').parts.some((part) => part.type === 3020)).toBe(true);
});

test('the default tank of a tier and level is the one built for it', () => {
  for (const { id, tier, level, offered } of NEW)
    if (offered) expect(defaultUpgradeTank(AVATARS, tier, level)?.id).toBe(id);
  // Nothing of these tiers exists below level 7.
  expect(defaultUpgradeTank(AVATARS, 7, 6)).toBeNull();
  // Open question to the owner: which built-ins fill the other slots (decision 61).
  expect(defaultUpgradeTank(AVATARS, 8, 7)).toBeNull();
  expect(defaultUpgradeTank(AVATARS, 7, 8)).toBeNull();
});

test('they are usable from their level, and never at level 6', () => {
  const unlocks = new RunPartUnlocks();
  unlocks.unlockThrough(8);
  const at = (level: number) =>
    new Set(usableTanks(AVATARS, level, unlocks.parts, true).map((found) => found.tank.id));
  for (const { id, level } of NEW) {
    expect(at(level).has(id)).toBe(true);
    expect(at(6).has(id)).toBe(false);
  }
  expect(at(7).has('A10000070')).toBe(false);
});

/** A run at level 6, driving a tier 6 tank, that has beaten the first boss. */
function afterBoss() {
  const world = new World([], [...Array(6).fill(STARTER), tank('A10000068')], 17);
  world.bossDefeated = true;
  return world;
}
function levelUp(world: World) {
  world.growth = world.growthLength;
  world.step(emptyInput());
}

test('the level 7 and 8 built-in tier 7 and 8 offers are always Suggested, whatever the seed', () => {
  for (const seed of [1, 2, 3, 17, 99, 781]) {
    const world = new World([], [...Array(6).fill(STARTER), tank('A10000068')], seed);
    world.bossDefeated = true;
    levelUp(world);
    expect(world.progression.level).toBe(7);
    const ids = world.suggested.map((t) => t.id);
    // Open question to the owner: which built-ins fill the other slots (decision 61).
    expect(ids).toEqual(expect.arrayContaining(['A10000071']));
    expect(ids.length).toBeLessThanOrEqual(4);
    expect(new Set(ids).size).toBe(ids.length);
  }
});

test('the level 7 and level 8 upgrade offers hold the new tanks', () => {
  const world = afterBoss();
  levelUp(world);
  expect(world.progression.level).toBe(7);
  expect(world.offers.map((offer) => offer.id)).toContain('A10000071');
  // Open question to the owner: which built-ins fill the other slots (decision 61).
  // No tier 8 built-in has 38 gun points, so none is offered at level 7.
  expect(world.player.design.classId).toBe(6);
  expect(world.offers.map((offer) => offer.id)).not.toContain('A10000073');
  world.selectUpgrade(tank('A10000071'));
  if (world.mode === 'secondary-help') world.closeSecondaryHelp();
  levelUp(world);
  expect(world.progression.level).toBe(8);
  // Only Maelstrom has the level 8 budget of 48; no tier 7 built-in has 44.
  const ids = world.offers.map((offer) => offer.id);
  expect(ids).toContain('A10000074');
  expect(ids).not.toContain('A10000070');
  expect(ids).not.toContain('A10000072');
  // The level 7 tier 7 tank is offered at level 7 from a tier 7 tank as well.
  const seven = afterBoss();
  seven.progression.level = 7;
  seven.player.design = { ...seven.player.design, classId: 7 };
  expect(seven.getOffers().map((offer) => offer.id)).toEqual(expect.arrayContaining(['A10000071']));
});
