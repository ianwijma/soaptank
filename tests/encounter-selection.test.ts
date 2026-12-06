import { expect, test } from 'bun:test';
import { Random } from '../src/game/core/math';
import { BOSSES, ENEMIES } from '../src/game/data/catalog';
import rules from '../src/game/data/rules.json';
import { UnitRoster, matchesRule } from '../src/game/simulation/waves';
import { World } from '../src/game/simulation/world';

test('offline builtin candidates use the rounded index instead of a floor pick', () => {
  const pool = ENEMIES.filter((tank) => matchesRule(tank, rules.Balanced));
  expect(pool).toHaveLength(3);
  const rng = new Random(11);
  rng.next = () => 0.33;
  const roster = new UnitRoster(rng);
  // round(.33 * (2 + .8) - .4) = 1; floor(.33 * 3) would choose entry0.
  expect(roster.units.get('Balanced')).toEqual([pool[1]]);
});

test('matching saved candidates join the built-in ones in one uniform pick by rounded index', () => {
  const template = ENEMIES.find((tank) => matchesRule(tank, rules.Balanced))!;
  const saved = [0, 1, 2].map((index) => {
    const tank = { ...template, id: `saved-balanced-${index}` };
    delete tank.sourceCode; // Edited records must not retain a builtin's encrypted identity.
    return tank;
  });
  const rng = new Random(11);
  // Step 9 (H1): the pool is the three saved tanks, then the three built-in ones, and one 0..5
  // roll picks from it: round(.33 * (5 + .8) - .4) = 2. It was a coin first and then a pick.
  rng.next = () => 0.33;
  const roster = new UnitRoster(rng, saved);
  expect(roster.units.get('Balanced')).toEqual([saved[2]]);
});

test('the singleton builtin boss consumes its 1-based selection draw before Setup', () => {
  const world = new World([], [], 11);
  // The boss trigger: the top level with at least 1000 growth.
  world.progression.level = 6;
  world.growth = 1000;
  const ranges: number[][] = [];
  let entropy = 0;
  world.rng.next = () => {
    entropy++;
    return 0.5;
  };
  const integer = world.rng.int.bind(world.rng);
  world.rng.int = (minimum, maximum) => {
    ranges.push([minimum, maximum]);
    return integer(minimum, maximum);
  };
  world.jump({ x: 1, y: 0 });
  expect(world.transit!.next.boss).toBe(true);
  expect(world.transit!.next.enemies[0].design).toBe(BOSSES[0]);
  // The boss table keeps a sentinel at0; the roll samples1..length-1 even for one boss.
  expect(ranges[0]).toEqual([1, BOSSES.length]);
  expect(entropy).toBe(ranges.length);
});
