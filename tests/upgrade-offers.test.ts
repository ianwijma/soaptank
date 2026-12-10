import { expect, test } from 'bun:test';
import {
  avatarLibraryTier,
  defaultUpgradeTank,
  upgradeClasses,
} from '../src/game/core/upgrade-offers';
import { AVATARS, STARTER } from '../src/game/data/catalog';
import { enemySourcesOf } from '../src/game/core/enemy-sources';
import { World, emptyInput } from '../src/game/simulation/world';
import { Random } from '../src/game/core/math';

test('fresh fallback names match every class/tier, including the level-two case', () => {
  const names = [
    ['Infiltrator', 'Sturdy', null, null, null, null],
    ['Nimble', 'Heavy Seeker', 'Punisher', null, null, null],
    ['Super Nimble', 'Firestorm', 'Guardian', 'Hellbug', null, null],
    ['Striker', 'Aggressor', 'Shock and Awe', 'Super Hellbug', 'The One Tank', null],
    ['Super Striker', 'Inferno', 'Annihilator', 'Imperator', 'Battle-Bubble II', 'Destroyer'],
    ['Assassin', 'The Harbinger', 'Merciless', 'Death Larva', 'Nova Tank', 'The Forsaken'],
  ];
  for (let level = 1; level <= 6; ++level)
    expect(
      [1, 2, 3, 4, 5, 6].map((id) => defaultUpgradeTank(AVATARS, id, level)?.name ?? null),
    ).toEqual(names[level - 1]);
});

test('cached tier counts zero GP thresholds and higher unlocked-part tiers independently', () => {
  const body = { ...STARTER, parts: [STARTER.parts[0]] };
  expect(avatarLibraryTier(body)).toBe(0);
  expect(avatarLibraryTier({ ...body, classId: 4 })).toBe(2);
  expect(avatarLibraryTier({ ...body, classId: 6 })).toBe(4);
  const radar = { ...STARTER, parts: [...STARTER.parts, { ...STARTER.parts[1], type: 5001 }] };
  expect(avatarLibraryTier(radar)).toBe(2);
  const insidious = AVATARS.find((tank) => tank.name === 'Insidious')!;
  expect(avatarLibraryTier(insidious)).toBe(1);
  expect(defaultUpgradeTank([insidious], 1, 1)).toBe(insidious);
  expect(defaultUpgradeTank(AVATARS, 1, 1)?.name).toBe('Infiltrator');
  const legacy = { ...body, classId: 4, parts: [{ ...body.parts[0], type: 2013 }] };
  expect(avatarLibraryTier(legacy)).toBe(2); // Raw2013 adds no tier beyond the two zero-GP thresholds.
});

test('default lookup does not add current unlock or class caps absent from the cached record predicate', () => {
  const futureGun = {
    ...STARTER,
    parts: [
      STARTER.parts[0],
      { ...STARTER.parts[1], type: 2010 },
      ...Array.from({ length: 5 }, (_, index) => ({ ...STARTER.parts[1], key: `basic-${index}` })),
    ],
  };
  expect(avatarLibraryTier(futureGun)).toBe(5);
  expect(defaultUpgradeTank([futureGun], 1, 5)).toBe(futureGun);
  const zeroBudget = { ...STARTER, classId: 4, parts: [STARTER.parts[0]] };
  expect(defaultUpgradeTank([zeroBudget], 4, 2)).toBe(zeroBudget);
  const levelZero = { ...zeroBudget, classId: 1 };
  expect(defaultUpgradeTank([levelZero], 1, 0)).toBe(levelZero);
});

test('default-tank lookup takes the last exact local avatar, never under-budget or mismatched-tier substitutes', () => {
  const builtin = AVATARS.find((tank) => tank.name === 'Infiltrator')!;
  const first = { ...builtin, id: 'L-first', name: 'First saved match', sourceCode: undefined };
  const newest = { ...first, id: 'L-newest', name: 'Newest saved match' };
  const enemy = { ...newest, avatar: false };
  const underBudget = { ...STARTER, id: 'L-under' };
  expect(defaultUpgradeTank([...AVATARS, first, newest, enemy, underBudget], 1, 1)).toBe(newest);
  expect(defaultUpgradeTank([underBudget], 1, 1)).toBeNull();
  expect(defaultUpgradeTank([], 1, 1)).toBeNull();
  expect(defaultUpgradeTank([STARTER], 1, 0)).toBeNull();
});

test('adjacent slots keep class order and offline fallback consumes preference rolls without randomizing defaults', () => {
  expect(upgradeClasses(1)).toEqual([1, 2]);
  expect(upgradeClasses(3)).toEqual([2, 3, 4]);
  expect(upgradeClasses(6)).toEqual([5, 6, 7]);
  for (const seed of [1, 2, 3, 10]) {
    const world = new World([], [], seed);
    world.progression.level = 1;
    const expected = new Random(world.rng.state);
    expected.int(1, 2);
    expected.int(1, 2);
    expect(world.getOffers().map((tank) => tank.name)).toEqual(['Infiltrator', 'Sturdy']);
    expect(world.rng.state).toBe(expected.state);
  }
});

test('live saved-avatar library is independent of enemy roster and does not replace an already offered snapshot', () => {
  const world = new World([], [], 1);
  world.progression.level = 1;
  const builtin = AVATARS.find((tank) => tank.name === 'Infiltrator')!;
  const saved = { ...builtin, id: 'L-saved', name: 'Saved avatar', sourceCode: undefined };
  world.avatarLibrary = [saved];
  world.offers = world.getOffers();
  expect(world.localTanks).toHaveLength(0);
  expect(world.offers[0]).toBe(saved);
  world.avatarLibrary = [];
  expect(world.offers[0]).toBe(saved);
  expect(world.getOffers()[0]).toBe(builtin);
});

// The upgrade screen lists every usable tank on purpose, but the newest-saved-avatar rule still
// drives `world.offers`, which the bot picks from. It was guarded by the retired spec "exact
// upgrade defaults use newest saved avatars independently of enemy sources" (plan, "Tests retired
// or rewritten", row H6): this is its replacement, on the real upgrade path.
test('an upgrade offers the newest saved avatar of its class, whatever the enemy sources are', () => {
  // A built-in tank that is the default of its class at level 2, and copies of it as saved tanks.
  const builtin = AVATARS.find((tank) =>
    upgradeClasses(1).some((classId) => defaultUpgradeTank([tank], classId, 2) === tank),
  )!;
  expect(builtin).toBeDefined();
  const copy = (id: string, extra: object = {}) => ({
    ...builtin,
    id,
    name: id,
    sourceCode: undefined,
    ...extra,
  });
  const earlier = copy('L-earlier'),
    newest = copy('L-newest'),
    // Saved after the newest avatar, but an enemy tank of the player's: it is never offered.
    enemy = copy('L-enemy', { avatar: false });
  // As a run is made (`communityTanks`): the enemy roster holds only the player's non-avatar tanks,
  // while the avatar library is every saved tank, and the lookup keeps to the avatars.
  const roster = [enemy],
    library = [earlier, newest, enemy];
  for (const sources of [
    enemySourcesOf(false),
    enemySourcesOf(true),
    { mix: 'community' as const, sources: ['pack-1'] },
  ]) {
    const world = new World(
      roster,
      [STARTER, STARTER],
      3,
      undefined,
      undefined,
      library,
      undefined,
      false,
      false,
      sources,
    );
    world.growth = world.growthLength;
    world.step(emptyInput());
    expect(world.mode).toBe('upgrade');
    expect(world.progression.level).toBe(2);
    const offered = world.offers.map((tank) => tank.id);
    expect(offered).toContain('L-newest');
    expect(offered).not.toContain('L-earlier');
    expect(offered).not.toContain('L-enemy');
  }
});

test('a tank saved during the run is the newest default for the next upgrade', () => {
  const world = new World([], [STARTER, STARTER], 3);
  world.progression.level = 1;
  const builtin = AVATARS.find((tank) => tank.name === 'Infiltrator')!;
  const saved = (id: string) => ({ ...builtin, id, sourceCode: undefined });
  // The profile's library reaches the world as a command, once per save in the creator.
  world.command({ type: 'set-avatar-library', designs: [saved('L-one')] });
  expect(world.getOffers()[0].id).toBe('L-one');
  world.command({ type: 'set-avatar-library', designs: [saved('L-one'), saved('L-two')] });
  expect(world.getOffers()[0].id).toBe('L-two');
});

// Replaces "the level-two class2 reference set fills Nimble / Heavy Seeker / Punisher in order"
// (the retired UpgradeLoadingState test, plan, "Tests retired or rewritten", row H6): the offers a
// level-two upgrade makes for a class 2 tank, one per adjacent class in class order.
test('a level-two upgrade of a class 2 tank offers Nimble, Heavy Seeker and Punisher in order', () => {
  const sturdy = AVATARS.find((tank) => tank.name === 'Sturdy')!;
  expect(sturdy.classId).toBe(2);
  const world = new World([], [STARTER, sturdy, sturdy], 5);
  expect(world.progression.level).toBe(2);
  expect(world.getOffers().map((tank) => tank.name)).toEqual([
    'Nimble',
    'Heavy Seeker',
    'Punisher',
  ]);
});
