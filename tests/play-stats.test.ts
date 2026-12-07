import { importActorFixtures } from './fixtures/actor-attachments';
import { expect, test } from 'bun:test';
import { FieldVisit } from '../src/game/core/field-visit';
import { Random } from '../src/game/core/math';
import rules from '../src/game/data/rules.json';
import { FieldCache } from '../src/game/simulation/field-cache';
import { UnitRoster, matchesRule } from '../src/game/simulation/waves';
import { validateDesign } from '../src/game/services/profile';
import type { TankDesign } from '../src/game/core/types';
import { AVATARS, BOSSES, ENEMIES, STARTER } from '../src/game/data/catalog';
import { actorSpeed, enemyStats, playerHealth, playStats } from '../src/game/simulation/play-stats';
import { legacyDesign } from './fixtures/legacy-design';
import { createTank } from '../src/game/simulation/tank';
import { tankStats } from '../src/game/simulation/tank-stats';
import { World, emptyInput } from '../src/game/simulation/world';

// `playStats` is the one answer to "what are this design's stats in play as an enemy": stored
// for the game's own bosses, calculated from the parts (`tankStats`, role 'enemy') for every
// other design. Nobody's typed-in or stored number is used for an enemy.

const byName = (name: string) => ENEMIES.find((tank) => tank.name === name)!;
const boss = BOSSES[0];

test('only a tank marked boss keeps its hand-set stored stats', () => {
  expect(playStats(boss, true)).toEqual({
    life: 1000,
    speed: 0.1,
    turnRate: 0.1 * 1.5,
    reward: 200,
    difficulty: 20,
    tier: 6,
    weaponPoints: expect.any(Number),
  });
  // The same design looked up without the flag (waves, roster, viewer) is calculated.
  expect(playStats(boss)).toMatchObject({ life: 1000, speed: 0.15, reward: 414, difficulty: 22 });
  expect(playStats(boss, true)).not.toBe(playStats(boss));
});

test('a design that borrows the boss id, or copies the boss exactly, is not a boss', () => {
  const imposter: TankDesign = {
    ...STARTER,
    id: boss.id,
    avatar: false,
    life: 1000,
    reward: 500,
    speed: 0.1,
  };
  expect(playStats(imposter)).toMatchObject({ life: 1, reward: 1, speed: 2.8 });
  // Boss treatment is how a tank entered the game, not what its design looks like.
  expect(playStats(structuredClone(boss))).toEqual(playStats(boss));
  expect(playStats({ ...boss }).reward).toBe(414);
});

test('an exact copy of the boss design from a profile file spawns with calculated stats', () => {
  // The profile validation accepts it (a boss id is only reserved for the built-ins' own
  // records, not checked in a file); the copy then matches a wave rule like any local tank.
  // A file cannot hold the Boss's own hit circles (some are smaller than its art, decision 84):
  // its exact copy is refused, and the copy with hit circles of the art's size is a plain tank.
  expect(validateDesign(JSON.parse(JSON.stringify(boss)))).toBe(false);
  const copy = JSON.parse(JSON.stringify(legacyDesign(boss))) as TankDesign;
  expect(validateDesign(copy)).toBe(true);
  expect(matchesRule(copy, rules.OpenMiniBoss)).toBe(true);
  const roster = new UnitRoster(new Random(3), [copy]);
  for (const pool of roster.units.values()) for (const tank of pool) expect(tank).not.toBe(boss);

  const world = new World([copy], [], 4);
  world.field.cleared = false;
  world.fieldVisit = new FieldVisit();
  world.field.enemies = [];
  const tank = world.spawnEnemy(copy, { x: 200, y: 0 });
  importActorFixtures(world);
  expect(tank.boss).toBe(false);
  expect([tank.maxLife, tank.life, tank.reward]).toEqual([1000, 1000, 414]);
  expect(actorSpeed(tank)).toBe(0.15);
  const drops: number[] = [];
  const drop = world.dropBubbles.bind(world);
  world.dropBubbles = (pos, amount) => {
    drops.push(amount);
    drop(pos, amount);
  };
  world.damage(tank, 5000);
  expect(drops).toEqual([414]);
});

test('the real boss encounter spawns the boss: reward 200, speed 0.1, life 1000, kept on revisit', () => {
  const world = new World([], [], 11);
  world.progression.level = 6;
  world.growth = 1000;
  world.jump({ x: 1, y: 0 });
  expect(world.transit!.next.boss).toBe(true);
  const [tank] = world.transit!.next.enemies;
  expect(tank.design).toBe(BOSSES[0]);
  expect(tank.boss).toBe(true);
  expect([tank.maxLife, tank.life, tank.reward, actorSpeed(tank)]).toEqual([1000, 1000, 200, 0.1]);
  expect(enemyStats(tank)).toEqual(playStats(boss, true));
  // The field cache keeps the tank itself, so its flag survives a revisit.
  const cache = new FieldCache();
  cache.store(world.transit!.next, 1, 0);
  expect(cache.restore(cache.get(1, 0)!)[0].boss).toBe(true);
  // Nothing else in the world is a boss, and wave enemies never are.
  expect([world.player, ...world.field.enemies, ...world.allies].some((t) => t.boss)).toBe(false);
});

test('a wave enemy is never a boss, whatever its id', () => {
  const world = new World([], [], 4);
  const tank = createTank(1, { ...byName('Loki'), id: 'B1-local' }, 'enemy', 0, 0, 5, 5, world);
  expect(tank.boss).toBe(false);
  expect([tank.maxLife, tank.life]).toEqual([5, 5]);
  // Only the encounter's explicit flag makes a boss, and only for an enemy.
  expect(createTank(2, boss, 'enemy', 0, 0, undefined, undefined, undefined, true).boss).toBe(true);
  expect(createTank(3, boss, 'ally', 0, 0, 15, undefined, undefined, true).boss).toBe(false);
});

test('a built-in enemy gets the stats its parts calculate, not the stored ones', () => {
  // Loki: stored life 200, reward 45, speed 0.9, difficulty 10 (tests/tank-stats.test.ts pins the
  // calculated examples).
  const loki = byName('Loki');
  expect(loki.life).toBe(200);
  expect(playStats(loki)).toMatchObject({
    life: 99,
    reward: 57,
    speed: 0.9,
    turnRate: 1.35,
    difficulty: 9,
    tier: 2,
    weaponPoints: 13,
  });
  for (const tank of ENEMIES) {
    const s = tankStats({ parts: tank.parts, role: 'enemy' });
    expect(playStats(tank)).toEqual({
      life: s.health,
      speed: s.speed,
      turnRate: s.turnRate,
      reward: s.reward,
      difficulty: s.difficulty,
      tier: s.tier,
      weaponPoints: s.weaponPoints,
    });
  }
});

test('the stats of a design are calculated once, and again only for other parts', () => {
  const design: TankDesign = { ...byName('Loki') };
  const first = playStats(design);
  expect(playStats(design)).toBe(first);
  design.parts = byName('Whispy').parts;
  expect(playStats(design)).not.toBe(first);
  expect(playStats(design).life).toBe(2);
});

test('a design whose parts are changed in place gives the same player health live and in a clone', () => {
  // The cache is per design object, so a change inside the same parts list must not be missed:
  // a live World built from the object and a replay built from its clone have to agree.
  const big = AVATARS.find((avatar) => avatar.name === 'Destroyer')!;
  for (const [from, to] of [
    [big, STARTER],
    [STARTER, big],
  ]) {
    const design: TankDesign = structuredClone(from);
    const before = playerHealth(design);
    design.parts.splice(0, design.parts.length, ...structuredClone(to.parts));
    const clone = structuredClone(design);
    const expected = tankStats({ parts: to.parts, role: 'player' }).health;
    expect(expected).not.toBe(before);
    expect(playerHealth(clone)).toBe(expected);
    expect(playerHealth(design)).toBe(expected);
    const live = new World([], [design], 1);
    const replay = new World([], [clone], 1);
    expect([live.player.maxLife, live.player.life]).toEqual([expected, expected]);
    expect([replay.player.maxLife, replay.player.life]).toEqual([expected, expected]);
  }
});

/** A part whose `x` counts how often it is read, to tell a cache hit from a new calculation. */
function countedPart(part: TankDesign['parts'][number]) {
  let reads = 0;
  const counted = { ...part };
  Object.defineProperty(counted, 'x', {
    enumerable: true,
    get: () => (reads++, part.x),
  });
  return { counted, reads: () => reads };
}

test('a cache hit does not calculate again, and a changed build does', () => {
  const { counted, reads } = countedPart(STARTER.parts[0]);
  const design: TankDesign = { ...structuredClone(STARTER), parts: [counted] };
  const first = playerHealth(design);
  const afterFirst = reads();
  // The first call reads the part for the key and again for the calculation.
  expect(afterFirst).toBeGreaterThan(1);
  // A hit reads each field of each part once, for the key, and calculates nothing.
  expect(playerHealth(design)).toBe(first);
  expect(reads() - afterFirst).toBe(1);
  expect(playerHealth(design)).toBe(first);
  expect(reads() - afterFirst).toBe(2);
  // A changed build (a part added in place) misses and is calculated.
  const before = reads();
  design.parts.push(...structuredClone(AVATARS.find((tank) => tank.name === 'Destroyer')!.parts));
  const expected = tankStats({ parts: design.parts, role: 'player' }).health;
  expect(expected).not.toBe(first);
  expect(playerHealth(design)).toBe(expected);
  expect(reads() - before).toBeGreaterThan(1);
});

test('a part whose twin cannot be turned into text is read like any other', () => {
  // Profile validation does not look at `twin`, so a profile can hold this; it must load and play.
  const odd = JSON.parse(`{"toString": 1}`) as unknown as string;
  const design: TankDesign = {
    ...structuredClone(STARTER),
    parts: STARTER.parts.map((part, index) => (index === 0 ? { ...part, twin: odd } : part)),
  };
  expect(validateDesign(JSON.parse(JSON.stringify(design)))).toBe(true);
  expect(playerHealth(design)).toBe(tankStats({ parts: STARTER.parts, role: 'player' }).health);
  const world = new World([], [design, design], 1);
  for (let frame = 0; frame < 10; frame++) world.step({ ...emptyInput() });
  expect(world.player.maxLife).toBe(playerHealth(design));
});

test('two builds that once gave the same key give the same health live and in a clone', () => {
  // Parts' `twin` text is not read by the stats, but it used to be part of the key: one part
  // whose twin held the next parts' fields, with `,` and `;`, made the key of a larger build.
  const big = structuredClone(AVATARS.find((tank) => tank.name === 'Destroyer')!);
  const [head, ...rest] = big.parts;
  const field = (p: TankDesign['parts'][number]) =>
    `${p.type},${p.x},${p.y},${p.rotation},${p.scale},${p.radius},${p.twin}`;
  const forged = { ...head, twin: `${head.twin};${rest.map(field).join(';')}` };
  expect(rest.length).toBeGreaterThan(0);
  const design: TankDesign = structuredClone(big);
  const large = playerHealth(design);
  design.parts.splice(0, design.parts.length, forged);
  const clone = structuredClone(design);
  const expected = tankStats({ parts: [forged], role: 'player' }).health;
  expect(expected).not.toBe(large);
  expect(playerHealth(clone)).toBe(expected);
  expect(playerHealth(design)).toBe(expected);
});

test('the key tells builds apart by part count, order and values', () => {
  const [a, b] = STARTER.parts;
  const design = (parts: TankDesign['parts']): TankDesign => ({
    ...structuredClone(STARTER),
    parts,
  });
  const health = (parts: TankDesign['parts']) => playerHealth(design(structuredClone(parts)));
  const exact = (parts: TankDesign['parts']) => tankStats({ parts, role: 'player' }).health;
  for (const parts of [[a], [a, a], [a, b], [b, a], [{ ...a, x: a.x + 1 }], [{ ...a, scale: 2 }]])
    expect(health(parts)).toBe(exact(parts));
});

test('an enemy made by a player plays with the calculated stats, whatever was typed in', () => {
  const absurd: TankDesign = {
    ...byName('Whispy'),
    id: 'L10000099',
    name: 'Typed In',
    sourceCode: undefined,
    life: 100000,
    reward: 10000,
    speed: 4,
    difficulty: 99,
  };
  const calculated = playStats(absurd);
  expect(calculated).toMatchObject({ life: 2, reward: 1, speed: 2.8, difficulty: 0 });

  const world = new World([], [], 4);
  world.field.cleared = false;
  world.fieldVisit = new FieldVisit();
  world.field.enemies = [];
  const tank = world.spawnEnemy(absurd, { x: 200, y: 0 });
  importActorFixtures(world);
  expect([tank.maxLife, tank.life, tank.reward]).toEqual([2, 2, 1]);
  expect(actorSpeed(tank)).toBe(2.8);
  // Destroyed, it drops the bubbles its build calculates.
  world.damage(tank, 1000);
  expect(world.pickups.reduce((sum, pickup) => sum + pickup.value, 0)).toBe(calculated.reward);
});

test('a field collapse divides the reward the build calculates by 3', () => {
  const world = new World([], [], 4);
  world.field.cleared = false;
  world.fieldVisit = new FieldVisit();
  const tank = createTank(
    world.nextId(),
    byName('Cruiser'),
    'enemy',
    100,
    0,
    undefined,
    undefined,
    world,
  );
  expect(tank.reward).toBe(44);
  world.field.enemies = [tank];
  importActorFixtures(world);
  const drops: number[] = [];
  const drop = world.dropBubbles.bind(world);
  world.dropBubbles = (pos, amount) => {
    drops.push(amount);
    drop(pos, amount);
  };
  world.beginCollapse(0);
  (world as unknown as { finishCollapse(): void }).finishCollapse();
  expect(tank.reward).toBe(14);
  expect(drops).toEqual([14]);
});

test('an ally keeps its stored numbers; the player keeps them except health, from its build', () => {
  const design: TankDesign = { ...byName('Loki'), life: 77, reward: 8, speed: 1.25 };
  const ally = createTank(1, design, 'ally', 0, 0, 15);
  expect(enemyStats(ally)).toBeNull();
  expect([ally.maxLife, ally.reward, actorSpeed(ally)]).toEqual([15, 8, 1.25]);
  const playerDesign = { ...design, avatar: true };
  const player = createTank(2, playerDesign, 'player');
  expect(enemyStats(player)).toBeNull();
  const health = tankStats({ parts: design.parts, role: 'player' }).health;
  expect(health).not.toBe(77);
  expect([player.maxLife, player.life, player.reward, actorSpeed(player)]).toEqual([
    health,
    health,
    8,
    1.25,
  ]);
  expect(playerHealth(playerDesign)).toBe(health);
  const enemy = createTank(3, design, 'enemy');
  expect(enemyStats(enemy)).toEqual(playStats(design));
  expect([enemy.maxLife, enemy.reward, actorSpeed(enemy)]).toEqual([99, 57, 0.9]);
});

test("every built-in player tank's health is its player-role build health; the starter's is 50", () => {
  for (const design of [STARTER, ...AVATARS]) {
    const expected = tankStats({ parts: design.parts, role: 'player' }).health;
    expect(playerHealth(design)).toBe(expected);
    const world = new World([], [design], 1);
    expect([world.player.maxLife, world.player.life]).toEqual([expected, expected]);
  }
  expect(playerHealth(STARTER)).toBe(50);
});

test('a player-made avatar gets its calculated health, whatever its stored life', () => {
  const made: TankDesign = {
    ...byName('Loki'),
    id: 'A9999001',
    name: 'Home Made',
    avatar: true,
    life: 5,
  };
  const world = new World([], [STARTER, made], 1);
  const health = tankStats({ parts: made.parts, role: 'player' }).health;
  expect(world.player.design).toBe(world.progression.history[1]);
  expect([world.player.maxLife, world.player.life]).toEqual([health, health]);
});

test('the viewer shows the calculated numbers of an enemy design', async () => {
  // The detail fields of `TankViewer` read `playStats`; this pins that Loki's shown health is
  // the calculated 99 and not the stored 200, without rendering React.
  const source = await Bun.file(`${import.meta.dir}/../src/components/tank-viewer.tsx`).text();
  expect(source).toContain('playStats(design)');
  expect(source).not.toMatch(/selected\.(life|reward|speed|difficulty)/);
});
