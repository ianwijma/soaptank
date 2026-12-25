import { expect, test } from 'bun:test';
import { ENEMIES } from '../src/game/data/catalog';
import { GunCache, type GunModels } from '../src/game/render/photoreal/gun-cache';
import { GunLive, UPCOMING_GUN_BYTES } from '../src/game/render/photoreal/gun-live';
import { upcomingWeapons } from '../src/game/render/photoreal/upcoming-guns';
import { captureCheckpoint } from '../src/game/simulation/checkpoint';
import { createTank } from '../src/game/simulation/tank';
import { World } from '../src/game/simulation/world';

const weapons = (parts: { type: number }[]) =>
  parts.map((part) => part.type).filter((type) => type >= 2000);

/** Everything a roll of the rules could move. */
function rules(world: World) {
  const all = world as unknown as Record<string, { state: number }>;
  return JSON.stringify([
    ['rng', 'visualRng', 'pinataRng', 'suggestRng'].map((name) => all[name]!.state),
    captureCheckpoint(world),
    [...world.roster.units.keys()],
    [...world.cache.tanks()].length,
  ]);
}

test('reading what may come moves no random number and changes nothing of the world', () => {
  const world = new World([], [], 17);
  expect(captureCheckpoint(world).safe).toBe(true);
  // Near the start, and far out after the first boss with a high tier: every table is read.
  for (const [col, level, tier] of [
    [6, 4, 4],
    [30, 14, 8],
  ] as const) {
    world.mapPosition = { col, row: 0 };
    world.progression.level = level;
    world.player.design = { ...world.player.design, classId: tier };
    const before = rules(world);
    expect(upcomingWeapons(world).length).toBeGreaterThan(0);
    expect(rules(world)).toBe(before);
  }
});

test('the guns of a neighbour already met come before those that may only come', () => {
  const world = new World([], [], 17);
  world.mapPosition = { col: 6, row: 0 };
  const unmet = upcomingWeapons(world);
  // A built-in enemy with a gun no field around here can roll.
  const design = ENEMIES.find((tank) => weapons(tank.parts).some((t) => !unmet.includes(t)))!;
  const rare = weapons(design.parts).find((type) => !unmet.includes(type))!;
  const enemy = createTank(900, design, 'enemy');
  world.cache.store({ col: 7, row: 0, scale: 1, enemies: [enemy] } as never, 7, 0);
  const order = upcomingWeapons(world);
  expect(order.slice(0, new Set(weapons(design.parts)).size)).toContain(rare);
});

test('the upcoming guns load one at a time, not those of the field, within their budget', async () => {
  const guns = new GunLive();
  const loads: number[] = [];
  const size = 10 * 1024 * 1024;
  const inside = guns as unknown as { models: GunModels; cache: GunCache<never> };
  inside.models.has = () => true;
  inside.cache = new GunCache(async (id) => {
    loads.push(id);
    return {
      bytes: size,
      cpuBytes: size,
      warm: () => true,
      reset() {},
      commit() {},
      destroy() {},
    } as never;
  });
  const frame = async () => {
    guns.loadUpcoming();
    await new Promise((resolve) => setTimeout(resolve, 0));
    guns.begin();
    guns.end();
  };
  guns.prefetch([2001]);
  await frame();
  guns.setUpcoming([2001, 2002, 2003, 2004, 2005, 2006, 2007]);
  guns.loadUpcoming();
  guns.loadUpcoming();
  expect(loads).toEqual([2001, 2002]);
  for (let i = 0; i < 20; i++) await frame();
  // 20 MB each: after three of them no fourth fits.
  expect(3 * 2 * size).toBeLessThanOrEqual(UPCOMING_GUN_BYTES);
  expect(loads).toEqual([2001, 2002, 2003, 2004]);
  guns.destroy();
});
