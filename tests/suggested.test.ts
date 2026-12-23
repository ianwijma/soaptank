import { describe, expect, test } from 'bun:test';
import { upgradePrewarm } from '../src/components/upgrade-prewarm';
import { Random } from '../src/game/core/math';
import { classLimitForLevel } from '../src/game/core/tiers';
import { normalizeDesign } from '../src/game/simulation/design-stats';
import { AVATARS } from '../src/game/data/catalog';
import { captureCheckpoint } from '../src/game/simulation/checkpoint';
import { restoreCheckpoint } from '../src/game/simulation/checkpoint-restore';
import { pinataSeed } from '../src/game/simulation/pinata';
import {
  pickSuggested,
  SUGGESTED_COUNT,
  SUGGESTED_FAVORITES_MAX,
  suggestSeed,
} from '../src/game/simulation/suggested';
import { usableTanks } from '../src/game/simulation/usable-tanks';
import { World, emptyInput } from '../src/game/simulation/world';

// The Suggested section of the upgrade screen (decisions rows 55, 56 and 58): four tanks, up to
// three usable favorites first, at least one random, empty favorite slots filled with random
// usable tanks, all draws from an own seeded stream.

const level5 = usableTanks(AVATARS, 5); // 25 tanks
const ids = (tanks: { id: string }[]) => tanks.map((tank) => tank.id);
const favoriteIds = (count: number) => level5.slice(0, count).map((found) => found.tank.id);
const pick = (favorites: string[], seed = 7, usable = level5) =>
  pickSuggested(usable, favorites, new Random(seed));

describe('pickSuggested', () => {
  test('shows four distinct usable tanks', () => {
    for (const favorites of [[], favoriteIds(1), favoriteIds(3), favoriteIds(9)]) {
      const shown = pick(favorites);
      expect(shown).toHaveLength(SUGGESTED_COUNT);
      expect(new Set(ids(shown)).size).toBe(SUGGESTED_COUNT);
      for (const tank of shown) expect(level5.some((u) => u.tank === tank)).toBe(true);
    }
  });

  test('no favorites: the four come from the highest tiers (docs/decisions.md 176)', () => {
    const shown = pick([], 1);
    const tierOf = (id: string) => level5.find((u) => u.tank.id === id)!.tier;
    const lowest = Math.min(...ids(shown).map(tierOf));
    for (const found of level5)
      if (!ids(shown).includes(found.tank.id)) expect(found.tier).toBeLessThanOrEqual(lowest);
  });

  test('favorites come first, in the order they were marked, and random tanks fill the rest', () => {
    const favorites = favoriteIds(2).reverse();
    const shown = ids(pick(favorites));
    expect(shown.slice(0, 2)).toEqual(favorites);
    expect(shown.slice(2).every((id) => !favorites.includes(id))).toBe(true);
  });

  test('three favorites fill three slots and leave one random', () => {
    const favorites = favoriteIds(3);
    const shown = ids(pick(favorites));
    expect(shown.slice(0, SUGGESTED_FAVORITES_MAX)).toEqual(favorites);
    expect(favorites).not.toContain(shown[3]);
  });

  test('more favorites than three: three of them, drawn, and still one random', () => {
    const favorites = favoriteIds(9);
    const seen = new Set<string>();
    for (let seed = 1; seed <= 30; seed++) {
      const shown = ids(pick(favorites, seed));
      expect(shown.slice(0, 3).every((id) => favorites.includes(id))).toBe(true);
      expect(shown[3]).toBeDefined();
      for (const id of shown.slice(0, 3)) seen.add(id);
    }
    // The draw varies: over many seeds more than the first three favorites show up.
    expect(seen.size).toBeGreaterThan(3);
  });

  test('the three drawn from more favorites follow the seed (decisions row 60)', () => {
    const favorites = favoriteIds(9);
    const threeOf = (seed: number) => ids(pick(favorites, seed)).slice(0, 3);
    for (const seed of [1, 2, 3]) expect(threeOf(seed)).toEqual(threeOf(seed));
    const draws = new Set([1, 2, 3, 4, 5, 6, 7, 8].map((seed) => threeOf(seed).join()));
    expect(draws.size).toBeGreaterThan(1);
    for (const seed of [1, 2, 3]) expect(new Set(threeOf(seed)).size).toBe(3);
  });

  test('a favorite that is not usable is not suggested, and its slot is random', () => {
    const shown = ids(pick(['no-such-tank', ...favoriteIds(1)]));
    expect(shown).toHaveLength(SUGGESTED_COUNT);
    expect(shown[0]).toBe(favoriteIds(1)[0]);
    expect(shown).not.toContain('no-such-tank');
  });

  test('a repeated favorite takes one slot', () => {
    const [one] = favoriteIds(1);
    const shown = ids(pick([one, one, one]));
    expect(shown.filter((id) => id === one)).toHaveLength(1);
    expect(shown).toHaveLength(SUGGESTED_COUNT);
  });

  test('fewer than four usable tanks: all of them, favorites first', () => {
    const level0 = usableTanks(AVATARS, 0); // one tank
    expect(ids(pick([], 3, level0))).toEqual(ids(level0.map((u) => u.tank)));
    const three = level5.slice(0, 3);
    const [a, b, c] = three.map((u) => u.tank.id);
    expect(ids(pick([c], 3, three))[0]).toBe(c);
    expect(new Set(ids(pick([c], 3, three)))).toEqual(new Set([a, b, c]));
    expect(pick([], 3, [])).toEqual([]);
  });

  test('the current tank is left out, as a favorite or at random, and the others fill its place', () => {
    const [current, other] = favoriteIds(2);
    for (let seed = 1; seed <= 20; seed++) {
      const shown = ids(pickSuggested(level5, [current, other], new Random(seed), current));
      expect(shown).not.toContain(current);
      expect(shown[0]).toBe(other);
      expect(shown).toHaveLength(SUGGESTED_COUNT);
      expect(ids(pickSuggested(level5, [], new Random(seed), current))).not.toContain(current);
    }
    // With the current tank the only one usable, nothing is left to suggest.
    expect(pickSuggested(level5.slice(0, 1), [current], new Random(1), current)).toEqual([]);
    // Without a current tank nothing is left out.
    expect(ids(pickSuggested(level5, [current], new Random(1)))[0]).toBe(current);
  });

  test('the same stream gives the same tanks; no draw is made when none is needed', () => {
    expect(ids(pick([], 5))).toEqual(ids(pick([], 5)));
    const rng = new Random(5);
    const before = rng.state;
    // Eight tanks of one tier: three favorites, then one slot drawn from the five left.
    const sameTier = level5.slice(0, 8).map((found) => ({ ...found, tier: 1 }));
    pickSuggested(
      sameTier,
      sameTier.slice(0, 3).map((found) => found.tank.id),
      rng,
    );
    expect(rng.state).not.toBe(before); // the one random slot drew
    const whole = new Random(5);
    pickSuggested(level5.slice(0, 4), favoriteIds(3), whole); // the one tank left is taken, not drawn
    expect(whole.state).toBe(5);
    const calm = new Random(5);
    pickSuggested([], [], calm);
    expect(calm.state).toBe(5);
  });
});

// The random slots are filled tier by tier, highest first (docs/decisions.md 176, 177).
describe('pickSuggested by tier', () => {
  /** Synthetic usable tanks: `count` of them at `tier`, ids like `t3-0`. */
  const tierOf = (tier: number, count: number, prefix = `t${tier}`) =>
    Array.from({ length: count }, (_, i) => ({
      tank: { ...AVATARS[0], id: `${prefix}-${i}` },
      tier,
      fromLevel: 0,
    }));

  test('the highest tier is taken whole, lower tiers only fill the leftovers', () => {
    const usable = [...tierOf(1, 6), ...tierOf(2, 6), ...tierOf(5, 2), ...tierOf(4, 1)];
    for (const seed of [1, 2, 3, 4]) {
      const shown = ids(pickSuggested(usable, [], new Random(seed)));
      expect(shown.slice(0, 2)).toEqual(['t5-0', 't5-1']); // tier 5 has fewer than the slots
      expect(shown[2]).toBe('t4-0');
      expect(shown[3]).toMatch(/^t2-/); // one slot left: drawn from tier 2, never tier 1
    }
  });

  test('a tier with more tanks than slots is drawn from', () => {
    const usable = [...tierOf(3, 8), ...tierOf(2, 8)];
    const seen = new Set<string>();
    for (let seed = 1; seed <= 30; seed++) {
      const shown = ids(pickSuggested(usable, [], new Random(seed)));
      expect(shown).toHaveLength(SUGGESTED_COUNT);
      expect(shown.every((id) => id.startsWith('t3-'))).toBe(true);
      shown.forEach((id) => seen.add(id));
    }
    expect(seen.size).toBeGreaterThan(SUGGESTED_COUNT);
  });

  test('favorites keep their rule, and the tiers fill the rest', () => {
    const usable = [...tierOf(1, 3), ...tierOf(4, 6)];
    const shown = ids(pickSuggested(usable, ['t1-1', 't1-0'], new Random(3)));
    expect(shown.slice(0, 2)).toEqual(['t1-1', 't1-0']);
    expect(shown.slice(2).every((id) => id.startsWith('t4-'))).toBe(true);
  });

  test('the tank the player drives is never suggested, so the next tier fills its slot', () => {
    const usable = [...tierOf(5, 4), ...tierOf(2, 3)];
    const shown = ids(pickSuggested(usable, [], new Random(1), 't5-0'));
    expect(shown).toHaveLength(SUGGESTED_COUNT);
    expect(shown).not.toContain('t5-0');
    expect(shown.slice(0, 3)).toEqual(['t5-1', 't5-2', 't5-3']);
    expect(shown[3]).toMatch(/^t2-/);
  });

  test('a library tank and a built-in tank of one tier are both picked: no preference', () => {
    const usable = [...tierOf(3, 5, 'builtin'), ...tierOf(3, 5, 'workshop:lib')];
    const firsts = new Set<string>();
    for (let seed = 1; seed <= 40; seed++)
      for (const id of ids(pickSuggested(usable, [], new Random(seed))))
        firsts.add(id.startsWith('builtin') ? 'builtin' : 'library');
    expect(firsts).toEqual(new Set(['builtin', 'library']));
  });
});

describe('World suggestions', () => {
  /** A world at level 1, its upgrade menu opened by a full growth bar. */
  function opened(seed: number, favorites: readonly string[] = [], own?: Random) {
    const world = new World([], [], seed);
    world.favoriteTanks = favorites;
    if (own) world.suggestRng = own;
    world.growth = 50;
    world.step(emptyInput());
    expect(world.mode).toBe('upgrade');
    return world;
  }

  test('opening the upgrade menu suggests four tanks, favorites first; finishing clears them', () => {
    const level1 = new World([], [AVATARS[0], AVATARS[0]], 3).usableOffers();
    expect(level1.length).toBeGreaterThan(1);
    const favorite = level1[level1.length - 1].tank.id;
    const world = opened(3, [favorite]);
    // The tank the player drives is not suggested (decisions row 61), so it is not counted.
    const others = world.usableOffers().filter((u) => u.tank.id !== world.player.design.id);
    expect(world.suggested.length).toBe(Math.min(SUGGESTED_COUNT, others.length));
    expect(world.suggested[0].id).toBe(favorite);
    const usable = new Set(world.usableOffers().map((u) => u.tank.id));
    for (const tank of world.suggested) expect(usable.has(tank.id)).toBe(true);
    world.selectUpgrade(world.offers[0]);
    expect(world.suggested).toEqual([]);
  });

  test('the tank the player drives is never suggested, not even as a favorite (decisions row 61)', () => {
    const history = [AVATARS[0], AVATARS[0]];
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const world = new World([], history, seed);
      const driven = world.player.design.id;
      // The driven tank is usable at the next level, so the rule is what keeps it out.
      world.favoriteTanks = [driven, ...world.usableOffers().map((u) => u.tank.id)];
      world.growth = world.growthLength;
      world.step(emptyInput());
      expect(world.mode).toBe('upgrade');
      expect(world.usableOffers().some((u) => u.tank.id === driven)).toBe(true);
      expect(world.suggested).toHaveLength(SUGGESTED_COUNT);
      expect(world.suggested.map((tank) => tank.id)).not.toContain(driven);
    }
  });

  // Plan, "How the items were read (step 6)": an upgrade with no offer shows the level's default
  // tank. On the new screen the same fallback stands in when nothing can be suggested.
  test('a history above the tier limit still gets four suggestions the player can pick', () => {
    const tier4 = AVATARS.find((avatar) => normalizeDesign(avatar).classId === 4)!;
    expect(classLimitForLevel(2, false)).toBeLessThan(4);
    const world = new World([], [tier4, tier4], 5);
    world.growth = world.growthLength;
    world.step(emptyInput());
    expect(world.mode).toBe('upgrade');
    expect(world.progression.level).toBe(2);
    expect(world.offers.length).toBeGreaterThan(0);
    expect(world.suggested).toHaveLength(SUGGESTED_COUNT);
    for (const tank of world.suggested)
      expect(classLimitForLevel(2, false)).toBeGreaterThanOrEqual(tank.classId);
    expect(world.acceptsUpgrade(world.suggested[0])).toBe(true);
    world.selectUpgrade(world.suggested[0]);
    expect(world.mode).not.toBe('upgrade');
  });

  test('with nothing to suggest, the level’s offers stand in, and nothing random is drawn', () => {
    const tier4 = AVATARS.find((avatar) => normalizeDesign(avatar).classId === 4)!;
    const make = () => {
      const world = new World([], [tier4, tier4], 5);
      world.growth = world.growthLength;
      return world;
    };
    const plain = make(),
      empty = make();
    // Nothing usable: no tank can be suggested.
    empty.usableOffers = () => [];
    plain.step(emptyInput());
    empty.step(emptyInput());
    expect(empty.mode).toBe('upgrade');
    expect(empty.offers.length).toBeGreaterThan(0);
    expect(empty.suggested.map((tank) => tank.id)).toEqual(empty.offers.map((tank) => tank.id));
    expect(empty.rng.state).toBe(plain.rng.state);
    expect(empty.suggestRng.state).toBe(suggestSeed(new Random(5).state));
    // The player can choose it and the menu closes.
    expect(empty.acceptsUpgrade(empty.suggested[0])).toBe(true);
    empty.selectUpgrade(empty.suggested[0]);
    expect(empty.mode).not.toBe('upgrade');
    expect(empty.suggested).toEqual([]);
  });

  test('the favorites arrive as a command, and a later command replaces them', () => {
    // The upgrade to level 2 suggests from the tanks usable at level 2.
    const world = new World([], [AVATARS[0], AVATARS[0]], 3);
    // The run drives AVATARS[0], which is never suggested, so the favorites are other tanks.
    const level2 = usableTanks(AVATARS, 2).filter((u) => u.tank.id !== AVATARS[0].id);
    const [first, last] = [level2[0].tank.id, level2.at(-1)!.tank.id];
    world.command({ type: 'set-favorite-tanks', ids: [last] });
    expect(world.favoriteTanks).toEqual([last]);
    world.command({ type: 'set-favorite-tanks', ids: [first, last] });
    expect(world.favoriteTanks).toEqual([first, last]);
    world.growth = world.growthLength;
    world.step(emptyInput());
    expect(world.mode).toBe('upgrade');
    expect(world.progression.level).toBe(2);
    expect(world.suggested.slice(0, 2).map((tank) => tank.id)).toEqual([first, last]);
  });

  test('the suggestions draw nothing from the rules stream or the offers', () => {
    const plain = opened(11);
    // Another suggestion stream and other favorites change the suggestions only.
    const other = opened(11, [plain.usableOffers()[0].tank.id], new Random(999));
    expect(other.rng.state).toBe(plain.rng.state);
    expect(other.pinataRng.state).toBe(plain.pinataRng.state);
    expect(other.offers.map((tank) => tank.id)).toEqual(plain.offers.map((tank) => tank.id));
  });

  test('the same run suggests the same tanks', () => {
    expect(opened(5).suggested.map((t) => t.id)).toEqual(opened(5).suggested.map((t) => t.id));
  });

  test('a checkpoint keeps the stream where it was; one without it starts from the seed', () => {
    const world = new World([], [], 5);
    world.suggestRng.next();
    const captured = captureCheckpoint(world);
    if (!captured.safe) throw new Error(captured.reason);
    const stored = JSON.parse(JSON.stringify(captured.checkpoint));
    expect(stored.suggestRng).toBe(world.suggestRng.state);
    const restored = restoreCheckpoint(stored);
    if (!restored.ok) throw new Error(restored.reason);
    expect(restored.world.suggestRng.state).toBe(world.suggestRng.state);
    delete stored.suggestRng;
    const older = restoreCheckpoint(stored);
    if (!older.ok) throw new Error(older.reason);
    // An older save has no stream: it starts its own (the generator is never at zero).
    expect(older.world.suggestRng.state).toBeGreaterThan(0);
    expect(older.world.suggestRng.state).not.toBe(world.suggestRng.state);
  });

  test('suggestSeed differs from the run seed and from the piñata seed', () => {
    for (const seed of [1, 7, 21, 0xffffffff]) {
      expect(suggestSeed(seed)).not.toBe(seed);
      expect(suggestSeed(seed)).not.toBe(pinataSeed(seed));
      expect(suggestSeed(seed)).toBeGreaterThan(0);
    }
  });

  test('the coming cards can be named ahead, without changing the run', () => {
    for (const seed of [1, 2, 3, 4]) {
      const world = new World([], [AVATARS[0], AVATARS[0]], seed);
      const state = () =>
        JSON.stringify([
          world.rng.state,
          world.suggestRng.state,
          world.pinataRng.state,
          world.offers,
          world.suggested,
          world.progression,
          world.usableOffers().map((u) => u.tank.id),
        ]);
      const before = state();
      const coming = world.upcomingSuggested()!;
      expect(state()).toBe(before);
      world.growth = world.growthLength;
      world.step(emptyInput());
      expect(world.mode).toBe('upgrade');
      expect(coming.map((tank) => tank.id)).toEqual(world.suggested.map((tank) => tank.id));
    }
  });

  test('the coming cards are asked for once a level, past 80 % growth, in the New look only', () => {
    const asked: [string, number, number, unknown][] = [];
    let wanted = false;
    const prewarm = upgradePrewarm(
      {
        ask: (design, size, scale, options) => {
          asked.push([design.id, size, scale, options]);
          return { done: Promise.resolve(null), cancel() {} };
        },
        prewarm: async () => {},
      },
      () => wanted,
      () => 3,
    );
    const world = new World([], [AVATARS[0], AVATARS[0]], 3);
    world.growth = world.growthLength * 0.79;
    wanted = true;
    prewarm(world);
    expect(asked).toEqual([]);
    world.growth = world.growthLength * 0.8;
    prewarm(world);
    prewarm(world);
    expect(asked.map(([id]) => id)).toEqual(world.upcomingSuggested()!.map((tank) => tank.id));
    expect(asked[0]!.slice(1)).toEqual([72, 3, { priority: 'prewarm' }]);
    // Another look asks for nothing.
    const off = upgradePrewarm(
      { ask: () => expect.unreachable(), prewarm: async () => {} },
      () => false,
      () => 3,
    );
    off(world);
  });

  test('a world has its own suggestion stream, derived from the seed', () => {
    const world = new World([], [], 9);
    expect(world.suggestRng.state).toBe(suggestSeed(new Random(9).state));
  });
});
