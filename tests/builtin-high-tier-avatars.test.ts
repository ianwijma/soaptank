import { expect, test } from 'bun:test';
import { AVATARS, costs, gunBudget, STARTER } from '../src/game/data/catalog';
import { RunPartUnlocks } from '../src/game/core/part-unlocks';
import { buildPointsCap } from '../src/game/core/tiers';
import { favoriteTanksOf, filterTanks } from '../src/game/core/upgrade-list';
import { builtinHighTierTank, defaultUpgradeTank } from '../src/game/core/upgrade-offers';
import { Random } from '../src/game/core/math';
import { validateBuild } from '../src/game/simulation/designer';
import { playStats } from '../src/game/simulation/play-stats';
import { usableTanks } from '../src/game/simulation/usable-tanks';
import { World, emptyInput } from '../src/game/simulation/world';

// Decision 58: built-in tier 7 and 8 player tanks, offered on level-up at levels 7 and 8.

const NEW = [
  { id: 'A10000078', name: 'Manta', tier: 7, level: 7, offered: false },
  { id: 'A10000079', name: 'Scorpion', tier: 7, level: 7, offered: true },
  { id: 'A10000080', name: 'Trident', tier: 7, level: 7, offered: false },
  { id: 'A10000081', name: 'Starship', tier: 8, level: 8, offered: false },
  { id: 'A10000082', name: 'Maelstrom', tier: 8, level: 8, offered: true },
  { id: 'A10000083', name: 'Kraken', tier: 8, level: 7, offered: false },
  { id: 'A10000084', name: 'Crab Fortress', tier: 8, level: 8, offered: false },
  { id: 'A10000085', name: 'Dragon', tier: 8, level: 8, offered: false },
] as const;
// Ids 70 to 77 once named an earlier set of six tanks (decision 62); they are retired, never reused.
const RETIRED = [
  'A10000070',
  'A10000071',
  'A10000072',
  'A10000073',
  'A10000074',
  'A10000075',
  'A10000076',
  'A10000077',
];
// Decisions 64 and 66: an offer is any built-in tank of the tier at or under the level's gun budget
// (t7: 35 at L7, 44 at L8; t8: 38 at L7, 48 at L8). Level 7 can offer Manta (33), Scorpion (35),
// Trident (31) and Kraken (32); level 8 can offer all eight.
const LEVEL_7 = ['A10000078', 'A10000079', 'A10000080'];
const LEVEL_7_TIER_8 = ['A10000083'];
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
  expect(tank('A10000082').parts.some((part) => part.type === 3020)).toBe(true);
});

test('the exact-budget default tank of a tier and level is the one built for it', () => {
  for (const { id, tier, level, offered } of NEW)
    if (offered) expect(defaultUpgradeTank(AVATARS, tier, level)?.id).toBe(id);
  // Nothing of these tiers exists below level 7.
  expect(defaultUpgradeTank(AVATARS, 7, 6)).toBeNull();
  expect(defaultUpgradeTank(AVATARS, 8, 7)).toBeNull();
  expect(defaultUpgradeTank(AVATARS, 7, 8)).toBeNull();
});

// Decision 64: any built-in tank of the tier at or under the level's budget, drawn with the rng.
test('the built-in pick is eligible by budget and level, and deterministic per seed', () => {
  const pick = (tier: number, level: number, seed: number) =>
    builtinHighTierTank(AVATARS, tier, level, new Random(Math.imul(seed, 2654435761) >>> 0))?.id ??
    null;
  expect(pick(6, 7, 1)).toBeNull();
  expect(pick(7, 6, 1)).toBeNull();
  const seen = new Map<string, Set<string>>();
  for (let seed = 1; seed <= 200; seed++) {
    for (const [tier, level] of [
      [7, 7],
      [7, 8],
      [8, 7],
      [8, 8],
    ] as const) {
      const id = pick(tier, level, seed);
      expect(id).toBe(pick(tier, level, seed));
      if (!id) continue;
      const key = `${tier}-${level}`;
      seen.set(key, (seen.get(key) ?? new Set()).add(id));
      const design = tank(id);
      expect(design.classId).toBe(tier);
      expect(costs(design.parts).gp).toBeLessThanOrEqual(gunBudget(tier, level));
    }
  }
  const at = (key: string) => [...(seen.get(key) ?? [])].sort();
  expect(at('7-7')).toEqual(LEVEL_7);
  expect(at('8-7')).toEqual(LEVEL_7_TIER_8);
  expect(at('7-8')).toEqual(LEVEL_7);
  expect(at('8-8')).toEqual(
    NEW.filter((entry) => entry.tier === 8)
      .map((entry) => entry.id)
      .sort(),
  );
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
  // Decision 66: the four that fit the level 7 budgets are usable at level 7; the rest wait.
  for (const { id } of NEW)
    expect(at(7).has(id)).toBe([...LEVEL_7, ...LEVEL_7_TIER_8].includes(id));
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
    // The tier 7 and the tier 8 offer of level 7 (decisions 61 and 66).
    const offered = world.offers.map((offer) => offer.id).filter((id) => tank(id).classId >= 7);
    expect(offered).toHaveLength(2);
    expect(ids).toEqual(expect.arrayContaining(offered));
    expect(ids).toContain('A10000083');
    expect(ids.length).toBeLessThanOrEqual(4);
    expect(new Set(ids).size).toBe(ids.length);
  }
});

test('the level 7 and level 8 upgrade offers hold the new tanks', () => {
  const world = afterBoss();
  levelUp(world);
  expect(world.progression.level).toBe(7);
  // Decisions 64 and 66: at level 7 one of Manta, Scorpion, Trident, and Kraken as the only tier 8.
  expect(world.player.design.classId).toBe(6);
  const sevenIds = world.offers.map((offer) => offer.id);
  expect(sevenIds.filter((id) => LEVEL_7.includes(id))).toHaveLength(1);
  expect(sevenIds).toContain('A10000083');
  expect(sevenIds).not.toContain('A10000081');
  world.selectUpgrade(tank('A10000079'));
  if (world.mode === 'secondary-help') world.closeSecondaryHelp();
  levelUp(world);
  expect(world.progression.level).toBe(8);
  // At level 8 every tier 7 and tier 8 built-in is at or under budget; one of each is offered.
  const ids = world.offers.map((offer) => offer.id);
  const tier = (id: string) => tank(id).classId;
  expect(ids.filter((id) => tier(id) === 7)).toHaveLength(1);
  expect(ids.filter((id) => tier(id) === 8)).toHaveLength(1);
  // The level 7 tier 7 tank is offered at level 7 from a tier 7 tank as well.
  const seven = afterBoss();
  seven.progression.level = 7;
  seven.player.design = { ...seven.player.design, classId: 7 };
  const fromSeven = seven.getOffers().map((offer) => offer.id);
  expect(fromSeven.filter((id) => LEVEL_7.includes(id)).length).toBeGreaterThan(0);
});

test('taking Kraken at level 7 still gives two built-in choices in Suggested at level 8', () => {
  const kraken = tank('A10000083');
  for (let seed = 1; seed <= 40; seed++) {
    const world = new World([], [...Array(6).fill(STARTER), tank('A10000068')], seed);
    world.bossDefeated = true;
    levelUp(world);
    world.selectUpgrade(kraken);
    if (world.mode === 'secondary-help') world.closeSecondaryHelp();
    expect(world.player.design.id).toBe(kraken.id);
    levelUp(world);
    expect(world.progression.level).toBe(8);
    // The tank the player drives is not offered again while another one is eligible.
    const offered = world.offers.filter((offer) => offer.classId >= 7).map((offer) => offer.id);
    expect(offered).not.toContain(kraken.id);
    expect(offered).toHaveLength(2);
    const suggested = world.suggested.map((entry) => entry.id);
    expect(suggested).toEqual(expect.arrayContaining(offered));
    expect(suggested.length).toBeLessThanOrEqual(4);
  }
});

test('the retired ids name no built-in tank, and a favourite on one is ignored', () => {
  for (const id of RETIRED) expect(AVATARS.some((entry) => entry.id === id)).toBe(false);
  const unlocks = new RunPartUnlocks();
  unlocks.unlockThrough(8);
  const usable = usableTanks(AVATARS, 8, unlocks.parts, true);
  const favourites = [...RETIRED, 'A10000078'];
  // Only the live tank is found; no new tank takes over a retired id.
  expect(favoriteTanksOf(usable, favourites).map((entry) => entry.name)).toEqual(['Manta']);
  expect(filterTanks(usable, 'favorites', '', new Set(RETIRED)).map((e) => e.tank.id)).toEqual([]);
});

test('over several seeds every one of the eight is offered, none above budget, per seed stable', () => {
  const seen = new Set<string>();
  for (let seed = 1; seed <= 40; seed++) {
    const run = () => {
      const world = new World([], [...Array(6).fill(STARTER), tank('A10000068')], seed);
      world.bossDefeated = true;
      levelUp(world);
      const atSeven = world.offers.map((offer) => offer.id);
      world.selectUpgrade(tank('A10000079'));
      if (world.mode === 'secondary-help') world.closeSecondaryHelp();
      levelUp(world);
      return [...atSeven, ...world.offers.map((offer) => offer.id)];
    };
    const ids = run();
    expect(run()).toEqual(ids);
    for (const id of ids) {
      const design = tank(id);
      expect(costs(design.parts).gp).toBeLessThanOrEqual(gunBudget(design.classId, 8));
      if (design.classId >= 7) seen.add(id);
    }
  }
  expect([...seen].sort()).toEqual(NEW.map((entry) => entry.id).sort());
}, 30000);
