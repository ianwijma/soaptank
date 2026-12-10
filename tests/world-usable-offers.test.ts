import { describe, expect, test } from 'bun:test';
import { classLimitForLevel, MAX_LEVEL } from '../src/game/core/tiers';
import type { TankDesign, TankPart } from '../src/game/core/types';
import { AVATARS, STARTER } from '../src/game/data/catalog';
import { World } from '../src/game/simulation/world';
import { usableTanks } from '../src/game/simulation/usable-tanks';

// `World.usableOffers` is the list the new upgrade screen and the in-run Edit menu show (plan,
// workstream H, "As the player's tank"): every tank usable at the run's level, built-in and library.

const base = AVATARS[0];
const bubble = base.parts.find((p) => Math.floor(p.type / 1000) === 1)!;
const part = (type: number, key: string): TankPart => ({ ...bubble, key, type, twin: '' });
/** A library tank: one body of the starter and the given weapons. */
function own(id: string, weapons: number[], over: Partial<TankDesign> = {}): TankDesign {
  return {
    ...base,
    id,
    sourceCode: undefined,
    parts: [bubble, ...weapons.map((type, i) => part(type, `w${i}`))],
    ...over,
  };
}
/** A world at `level`: its history holds the starter for every level up to it. */
const worldAt = (level: number, library: TankDesign[] = []) =>
  new World([], Array(level + 1).fill(STARTER), 1, undefined, undefined, library);
const ids = (world: World) => world.usableOffers().map((u) => u.tank.id);

describe('World.usableOffers', () => {
  test('a fresh library lists the built-in tanks usable at each level', () => {
    // [level, built-in player tanks usable at it] (the stored counts of usable-tanks.test.ts)
    const counts = [1, 4, 9, 14, 19, 25, 31];
    counts.forEach((count, level) => {
      const world = worldAt(level);
      expect(world.progression.level).toBe(level);
      expect(world.usableOffers(), `level ${level}`).toHaveLength(count);
    });
  });

  test('every listed tank is within the level and the tier limit, and is a player tank', () => {
    for (let level = 0; level <= MAX_LEVEL; level++)
      for (const u of worldAt(level).usableOffers()) {
        expect(u.tank.avatar).toBe(true);
        expect(u.fromLevel).toBeLessThanOrEqual(level);
        expect(u.tier).toBeLessThanOrEqual(classLimitForLevel(level, level > 6));
      }
  });

  test('library tanks are listed after the built-in ones, with the same checks', () => {
    const fits = own('L1', [2001]),
      locked = own('L2', [3001]), // Sticky Burst, from level 2
      enemy = own('L3', [2001], { avatar: false });
    const library = [fits, locked, enemy];
    expect(ids(worldAt(1, library))).toEqual([...ids(worldAt(1)), 'L1']);
    expect(ids(worldAt(2, library))).toEqual([...ids(worldAt(2)), 'L1', 'L2']);
  });

  test('a subscribed tank for the player is listed like a library tank, at the version held (G13)', () => {
    const followed = own('workshop:abc', [2001], { name: 'Followed' });
    const world = worldAt(1, [followed]);
    expect(ids(world)).toEqual([...ids(worldAt(1)), 'workshop:abc']);
    // A later pick is a new set of designs for the run's menu: the run lists the new one.
    world.command({
      type: 'set-avatar-library',
      designs: [{ ...followed, name: 'Followed v2' }],
    });
    expect(world.usableOffers().find((u) => u.tank.id === 'workshop:abc')?.tank.name).toBe(
      'Followed v2',
    );
  });

  test('the run keeps its own library: a tank it does not hold is not listed', () => {
    expect(ids(worldAt(3))).not.toContain('L1');
    expect(ids(worldAt(3, [own('L1', [2001])]))).toContain('L1');
  });

  test('a tank in both lists under one id is listed once, in its library form', () => {
    const newer = own(AVATARS[0].id, [2001]),
      world = worldAt(0, [newer]),
      found = world.usableOffers().filter((u) => u.tank.id === newer.id);
    expect(found).toHaveLength(1);
    expect(found[0].tank.parts.map((p) => p.type)).toEqual(newer.parts.map((p) => p.type));
  });

  test('a locked library form does not hide the built-in tank of the same id', () => {
    const locked = own(AVATARS[0].id, [3001]), // Sticky Burst, from level 2
      at0 = worldAt(0, [locked]).usableOffers(),
      at2 = worldAt(2, [locked]).usableOffers();
    expect(at0.map((u) => u.tank.id)).toEqual(ids(worldAt(0)));
    expect(at0[0].tank.parts).toEqual(AVATARS[0].parts);
    expect(at2.find((u) => u.tank.id === locked.id)!.tank.parts).toEqual(locked.parts);
  });

  test('the answer is the usable-tank function over the built-in tanks and the library', () => {
    const library = [own('L1', [2001]), own('L2', [2002, 2002])];
    for (let level = 0; level <= MAX_LEVEL; level++)
      expect(worldAt(level, library).usableOffers()).toEqual(
        usableTanks([...AVATARS, ...worldAt(level, library).avatarLibrary], level),
      );
  });

  test('a downgraded run keeps its unlocks: its Edit list has the tanks they allow', () => {
    const kept = own('L2', [3001]); // Sticky Burst, unlocked at level 2; the tank itself is tier 2
    const run = worldAt(1, [kept]);
    expect(ids(run)).not.toContain('L2'); // level 1 has not unlocked it yet
    // The run reached level 2 earlier and went down: the part stays unlocked.
    const unlocked = run.unlockedParts;
    run.restoreUnlockedParts([...unlocked, 3001]);
    expect(ids(run)).toContain('L2');
    expect(run.progression.level).toBe(1);
    // The tier and the weapon points still follow the level: nothing above them comes in.
    for (const u of run.usableOffers()) expect(u.tier).toBeLessThanOrEqual(2);
    // It never takes a tank away: whatever the level alone lists stays listed.
    expect(ids(run)).toEqual(expect.arrayContaining(ids(worldAt(1))));
    // And it is still a pure read: the run's own list is not changed.
    expect(run.unlockedParts).toContain(3001);
  });

  test('it changes nothing: no random number, no unlock, the offers stay as they were', () => {
    const world = worldAt(3, [own('L1', [2001])]),
      before = { rng: world.keptDraws, offers: [...world.offers] };
    world.usableOffers();
    world.usableOffers();
    expect(world.keptDraws).toEqual(before.rng);
    expect(world.offers).toEqual(before.offers);
  });

  test('the three-card offers of today are untouched', () => {
    // Up to one default per adjacent tier, none above the level's limit (`getOffers`).
    for (let level = 1; level <= MAX_LEVEL; level++) {
      const offers = worldAt(level).getOffers();
      // No built-in tank has class 7 or 8 yet, so levels 7 and 8 may offer none by default; the
      // upgrade screen then lists the usable tanks.
      if (level <= 6) expect(offers.length).toBeGreaterThan(0);
      expect(offers.length).toBeLessThanOrEqual(3);
    }
  });
});
