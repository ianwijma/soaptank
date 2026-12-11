import { expect, test } from 'bun:test';
import { BOSSES, ENEMIES } from '../src/game/data/catalog';
import { World, emptyInput } from '../src/game/simulation/world';

test('fresh boss field completes weapon Setup before drawing its display pose', () => {
  const world = new World([], [], 11);
  const fighters = ENEMIES.slice(0, 3);
  world.roster.units.set('SmallFighter', fighters);
  world.progression.level = 6;
  world.growth = 1000;
  const draws: number[][] = [];
  let position = 0,
    fighter = 0;
  world.rng.int = (minimum, maximum) => {
    draws.push([minimum, maximum]);
    if (minimum === 1 && maximum === 1) return 1; // Singleton boss selection.
    if (minimum === -200 && maximum === 200) return [50, -30][position++];
    if (minimum === -180 && maximum === 180) return 90;
    if (minimum === 0 && maximum === fighters.length - 1) return [0, 2][fighter++];
    if (minimum === 1 && maximum === 2) return 2;
    throw new Error(`Unexpected construction draw ${minimum}..${maximum}`);
  };
  world.jump({ x: 1, y: 0 });
  const field = world.transit!.next;
  expect(field.boss).toBe(true);
  expect(field.enemies).toHaveLength(1);
  const boss = field.enemies[0];
  expect(boss.design).toBe(BOSSES[0]);
  expect(boss.guns.filter((gun) => gun.part.type === 4003).map((gun) => gun.spawnDesign)).toEqual([
    fighters[0],
    fighters[2],
  ]);
  expect([boss.x, boss.y, boss.rotation]).toEqual([50, -30, 90]);
  // Tank setup comes first, then X, Y and rotation in this order.
  // No acquisition or cached-spawner selection can consume entropy after the X draw.
  expect(draws.slice(-3)).toEqual([
    [-200, 200],
    [-200, 200],
    [-180, 180],
  ]);
  expect(draws.slice(0, -3).every(([minimum]) => minimum >= 0)).toBe(true);
});

test('a normal scaled field samples fresh poses before the background scale setter', () => {
  // Builtin-only route: no injected roster, local design, RNG result or boss gate.
  const world = new World([], [], 5);
  for (let crossing = 0; crossing < 2; crossing++) {
    world.jump({ x: 1, y: 0 });
    for (let frame = 0; frame < 200 && world.transit; frame++) world.step(emptyInput());
    expect(world.mode).toBe('playing');
    expect(world.transit).toBeNull();
  }
  expect(world.mapPosition).toEqual({ col: 2, row: 0 });
  // Isolate construction from corrected crossing duration and Main's entropy draws.
  // Recorded before the third jump, after 119 travel frames.
  // The exact 35 construction draws and eight spawn poses remain below.
  world.rng.state = 612916067;
  const draws: number[][] = [];
  const int = world.rng.int.bind(world.rng);
  world.rng.int = (minimum, maximum) => {
    const value = int(minimum, maximum);
    draws.push([minimum, maximum, value]);
    return value;
  };
  world.jump({ x: 1, y: 0 });
  const field = world.transit!.next;
  expect(world.mapPosition).toEqual({ col: 3, row: 0 });
  expect(field.boss).toBe(false);
  expect(world.bossTriggered).toBe(false);
  expect(field.scale).toBeCloseTo(1.2 * (1 + 3 / 60), 10); // option 1.2, grown at distance 3
  expect(field.enemies.map((tank) => tank.design.id)).toEqual([
    'E10000034',
    'E10000034',
    'E10000038',
    'E10000018',
    'E10000018',
    'E10000018',
    'E10000018',
    'E10000018',
  ]);
  // Wave selection at distance3: prepare both options' seven counts, then ticket15.
  // The first rule's roster pool now holds two tanks (the widened bounds, step K2), so choosing
  // from it draws [0, 1] before the first tank is built; a singleton pool draws nothing. The third
  // tank is Hide and Seek (it joined EarlyHeavy), whose setup draws ([1, 2] twice) occur
  // immediately before that tank's X/Y/rotation, not before all births.
  expect(draws).toEqual([
    [0, 2, 2],
    [1, 2, 1],
    [2, 5, 4],
    [1, 1, 1],
    [0, 2, -0],
    [1, 2, 2],
    [1, 1, 1],
    [0, 100, 15],
    [0, 1, 1],
    [-200, 200, -10],
    [-200, 200, 51],
    [-180, 180, 94],
    [-200, 200, 169],
    [-200, 200, -113],
    [-180, 180, -114],
    [1, 2, 2],
    [1, 2, 1],
    [-200, 200, 16],
    [-200, 200, 52],
    [-180, 180, 13],
    [-200, 200, 140],
    [-200, 200, -94],
    [-180, 180, -2],
    [-200, 200, -65],
    [-200, 200, 147],
    [-180, 180, -118],
    [-200, 200, 163],
    [-200, 200, -21],
    [-180, 180, 155],
    [-200, 200, 104],
    [-200, 200, 71],
    [-180, 180, -93],
    [-200, 200, -8],
    [-200, 200, 194],
    [-180, 180, -179],
  ]);
  // Hide and Seek's first mount is a behavior part, so its weapon is the first with a target.
  expect(field.enemies[2].guns.find((gun) => gun.targeting)!.targeting!.target).toBe(world.player);
  // Independent expectation: each integer X/Y draw times authored
  // BF_BG_mc.scaleX=1, before the world writes 1.2. Rotation is unscaled.
  expect(field.enemies.map((tank) => [tank.x, tank.y, tank.rotation])).toEqual([
    [-10, 51, 94],
    [169, -113, -114],
    [16, 52, 13],
    [140, -94, -2],
    [-65, 147, -118],
    [163, -21, 155],
    [104, 71, -93],
    [-8, 194, -179],
  ]);
});

test('reattaching a scaled cached field restores saved poses without new pose draws', () => {
  const world = new World([], [], 5);
  const tank = world.spawnEnemy(ENEMIES[0], { x: 315.25, y: -71.5 });
  tank.rotation = 43.75;
  const enemies = [tank];
  world.cache.store({ ...world.currentWrapper, col: 1, row: 0, scale: 1.6, enemies });
  tank.x = 999;
  tank.y = 999;
  tank.rotation = 999;
  const draws: number[][] = [];
  const int = world.rng.int.bind(world.rng);
  world.rng.int = (minimum, maximum) => {
    draws.push([minimum, maximum]);
    return int(minimum, maximum);
  };
  world.jump({ x: 1, y: 0 });
  const field = world.transit!.next;
  expect(field.scale).toBe(1.6);
  expect(field.enemies).toEqual(enemies);
  expect(field.enemies[0]).toBe(tank);
  expect([tank.x, tank.y, tank.rotation]).toEqual([315.25, -71.5, 43.75]);
  expect(draws).toEqual([]);
});
