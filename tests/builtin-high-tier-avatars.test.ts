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
  { id: 'A10000070', name: 'Dreadnought', tier: 7, level: 7, offered: true },
  { id: 'A10000071', name: 'Overlord', tier: 7, level: 8, offered: true },
  { id: 'A10000072', name: 'Warden', tier: 7, level: 8, offered: false },
  { id: 'A10000073', name: 'Behemoth', tier: 8, level: 7, offered: true },
  { id: 'A10000074', name: 'Eclipse', tier: 8, level: 8, offered: true },
  { id: 'A10000075', name: 'Rearguard', tier: 8, level: 8, offered: false },
] as const;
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
  expect(defaultUpgradeTank(AVATARS, 8, 7)?.id).toBe('A10000073');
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
  expect(at(7).has('A10000071')).toBe(false);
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
    expect(ids).toEqual(expect.arrayContaining(['A10000070', 'A10000073']));
    expect(ids.length).toBeLessThanOrEqual(4);
    expect(new Set(ids).size).toBe(ids.length);
  }
});

test('the level 7 and level 8 upgrade offers hold the new tanks', () => {
  const world = afterBoss();
  levelUp(world);
  expect(world.progression.level).toBe(7);
  expect(world.offers.map((offer) => offer.id)).toContain('A10000070');
  // The tier 8 tank is offered too, though the player drives a tier 6 tank (decisions 39 and 58).
  expect(world.player.design.classId).toBe(6);
  expect(world.offers.map((offer) => offer.id)).toContain('A10000073');
  world.selectUpgrade(tank('A10000070'));
  if (world.mode === 'secondary-help') world.closeSecondaryHelp();
  levelUp(world);
  expect(world.progression.level).toBe(8);
  expect(world.offers.map((offer) => offer.id)).toEqual(
    expect.arrayContaining(['A10000071', 'A10000074']),
  );
  // The level 7 tier 8 tank is offered at level 7 from a tier 7 tank as well.
  const seven = afterBoss();
  seven.progression.level = 7;
  seven.player.design = { ...seven.player.design, classId: 7 };
  expect(seven.getOffers().map((offer) => offer.id)).toEqual(
    expect.arrayContaining(['A10000070', 'A10000073']),
  );
});
