import { importAvatarFixture } from '../tools/fixtures/avatar-attachments';
import { setFieldFixtureLayout } from '../tools/fixtures/field-layout';
import { importActorFixtures } from './fixtures/actor-attachments';
import { FieldVisit } from '../src/game/core/field-visit';
import { describe, expect, test } from 'bun:test';
import { World, emptyInput } from '../src/game/simulation/world';
import { movementFrom, type Directions } from '../src/game/core/movement';
import { createTank } from '../src/game/simulation/tank';
import { playerHealth, playStats } from '../src/game/simulation/play-stats';
import { normalizeDesign } from '../src/game/simulation/design-stats';
import { AVATARS, ENEMIES, STARTER, costs, PARTS } from '../src/game/data/catalog';
import { availableWaves, matchesRule, rollWave } from '../src/game/simulation/waves';
import { Random } from '../src/game/core/math';
import { growthAtDistance } from '../src/game/core/field-radius';
import rules from '../src/game/data/rules.json';
import { GROWTH_LENGTH } from '../src/game/core/constants';
import { collectBubble } from '../src/game/simulation/pickups';
const input = emptyInput;
function finishTransit(world: World) {
  for (let i = 0; i < 300 && world.mode === 'transit'; i++) world.step(input());
}
type Change = Partial<ReturnType<typeof input>> & Partial<Directions>;
function step(world: World, n: number, change: Change = {}) {
  for (let i = 0; i < n; i++) world.step({ ...input(), ...movementFrom(change), ...change });
}
/**
 * A throw that replaces a crossing in progress has to end in a normal, playable state: the throw
 * arrives, the tank plays, and a later crossing over the east edge starts and arrives like any other.
 */
function playOnAfterThrow(world: World) {
  finishTransit(world);
  expect(world.mode).toBe('playing');
  expect(world.transit).toBeNull();
  const from = { ...world.mapPosition };
  // Line up on the middle row, then drive east out of the field.
  for (let i = 0; i < 900 && !world.transit; i++) {
    const { y } = world.player;
    step(world, 1, { up: y > 40, down: y < -40, right: Math.abs(y) <= 40 });
  }
  expect(world.mode).toBe('transit');
  expect(world.transit?.direction).toEqual({ x: 1, y: 0 });
  finishTransit(world);
  expect(world.mode).toBe('playing');
  expect(world.transit).toBeNull();
  expect(world.mapPosition).toEqual({ col: from.col + 1, row: from.row });
}

describe('gameplay rules', () => {
  test('new game starts in an empty tutorial field with full health and an empty growth bar', () => {
    const w = new World([], [], 1);
    // The starter's build gives the lowest player health, 50; growth is 0 of 50.
    expect(w.player.life).toBe(50);
    expect(w.player.maxLife).toBe(50);
    expect(w.growth).toBe(0);
    expect(w.growthLength).toBe(50);
    expect(w.field.enemies).toHaveLength(0);
    expect(w.field.tutorial).toBe(1);
  });
  test('diagonal motion has the same top speed, and coasting snaps to rest', () => {
    const w = new World([], [], 1);
    step(w, 10, { right: true, down: true });
    expect(w.player.velocity.x).toBeCloseTo(6 * Math.SQRT1_2);
    expect(w.player.velocity.y).toBeCloseTo(6 * Math.SQRT1_2);
    step(w, 1);
    expect(w.player.velocity.x).toBeCloseTo(5.91 * Math.SQRT1_2);
    step(w, 65);
    expect(w.player.velocity.x).toBe(0);
    expect(w.player.velocity.y).toBe(0);
  });
  test('basic cannon fires once every 14 frames, cooldown runs while released', () => {
    const w = new World([], [], 1);
    step(w, 14, { fire: true });
    expect(w.stats.shots).toBe(1);
    step(w, 1, { fire: true });
    expect(w.stats.shots).toBe(2);
    step(w, 14);
    step(w, 1, { fire: true });
    expect(w.stats.shots).toBe(3);
    expect(w.drainEvents().filter((event) => event.type === 'shoot')).toHaveLength(3);
  });
  test('kills grant no health until life bubbles are collected', () => {
    const w = new World([], [], 4),
      enemy = createTank(
        100,
        // The bubbles an enemy drops are the reward its build calculates, not its stored one.
        ENEMIES.find((e) => playStats(e).reward === 5)!,
        'enemy',
        200,
        0,
      );
    w.field.cleared = false;
    w.fieldVisit = new FieldVisit();
    w.field.enemies = [enemy];
    importActorFixtures(w);
    w.player.life = 1;
    w.damage(enemy, 1000);
    expect(w.player.life).toBe(1);
    expect(w.pickups.reduce((sum, p) => sum + p.value, 0)).toBe(5);
    const pickupCount = w.pickups.length;
    step(w, 1);
    expect(w.field.cleared).toBe(true);
    expect(w.pickups.every((p) => p.forced)).toBe(true);
    expect(w.stats.completed).toBe(1);
    step(w, 60);
    expect(w.player.life).toBe(6);
    expect(w.stats.collected).toBe(pickupCount);
  });
  test('filling growth opens the upgrade choice; the chosen tank starts full, growth empty', () => {
    const w = new World([], [], 1);
    w.growth = 50;
    step(w, 1);
    expect(w.mode).toBe('upgrade');
    expect(w.progression.level).toBe(1);
    expect(w.growth).toBe(0);
    expect(w.growthLength).toBe(100);
    expect(w.offers.length).toBeGreaterThan(0);
    w.selectUpgrade(w.offers[0]);
    expect(w.mode).toBe('playing');
    // Replaces the old floor(max/75)+1 start: the new tank has its build's full health.
    expect(w.player.maxLife).toBe(playerHealth(w.player.design));
    expect(w.player.life).toBe(w.player.maxLife);
    expect(w.growth).toBe(0);
  });
  test('a bubble collected after the upgrade opens its menu stays in the new growth bar', () => {
    const w = new World([], [], 1);
    w.growth = 50;
    step(w, 1);
    expect(w.mode).toBe('upgrade');
    expect(w.growth).toBe(0);
    // The player is at full health, so all 5 go to the growth bar.
    collectBubble(w, 5);
    expect(w.growth).toBe(5);
    w.selectUpgrade(w.offers[0]);
    expect(w.mode).toBe('playing');
    expect(w.growth).toBe(5);
    expect(w.player.life).toBe(w.player.maxLife);
  });
  test('a bubble collected after a re-earned level (no menu) is kept as well', () => {
    const w = new World([], [], 1);
    w.growth = 50;
    step(w, 1);
    w.selectUpgrade(w.offers[0]);
    w.damage(w.player, 1000);
    step(w, 1);
    expect(w.progression.level).toBe(0);
    w.growth = 50;
    step(w, 1);
    expect(w.progression.level).toBe(1);
    expect(w.mode).toBe('playing');
    expect(w.growth).toBe(0);
    collectBubble(w, 5);
    expect(w.growth).toBe(5);
  });
  test('a full growth bar at level 6 does not upgrade', () => {
    const w = new World([], [], 1);
    w.progression.level = 6;
    expect(w.growthLength).toBe(2000);
    w.growth = 2000;
    step(w, 1);
    expect(w.mode).toBe('playing');
    expect(w.progression.level).toBe(6);
    expect(w.growth).toBe(2000);
  });
  test('full health alone does not upgrade', () => {
    const w = new World([], [], 1);
    expect(w.player.life).toBe(w.player.maxLife);
    w.growth = 49;
    step(w, 1);
    expect(w.mode).toBe('playing');
    expect(w.progression.level).toBe(0);
  });
  test('death loses a level; re-earning it restores the same design without another menu', () => {
    const w = new World([], [], 1);
    w.growth = 50;
    step(w, 1);
    const chosen = w.offers[0];
    w.selectUpgrade(chosen);
    w.growth = 30;
    w.damage(w.player, 1000);
    step(w, 1);
    // Replaces the old max - 1 after a downgrade: full health, empty growth, one level down.
    expect(w.progression.level).toBe(0);
    expect(w.player.life).toBe(w.player.maxLife);
    expect(w.player.maxLife).toBe(50);
    expect(w.growth).toBe(0);
    // Re-earning the level means filling the whole growth bar again, not one bubble.
    w.growth = 50;
    step(w, 1);
    expect(w.mode).toBe('playing');
    expect(w.progression.level).toBe(1);
    expect(w.player.design.id).toBe(chosen.id);
    expect(w.player.life).toBe(w.player.maxLife);
    expect(w.growth).toBe(0);
  });
  test('level-zero death in the start field escapes into a deadhead field, full and half grown', () => {
    const w = new World([], [], 1);
    w.growth = 10;
    w.damage(w.player, 50);
    step(w, 1);
    expect(w.mode).toBe('transit');
    expect(w.progression.level).toBe(0);
    expect(w.player.life).toBe(w.player.maxLife);
    expect(w.growth).toBe(25);
    expect(w.transit?.next.enemies.length).toBeGreaterThan(0);
    expect(w.transit?.next.enemies.every((e) => costs(e.design.parts).gp === 0)).toBe(true);
  });
  test('level-zero death throws the tank back into the field it came from', () => {
    const w = new World([], [], 8);
    expect(w.cameFrom).toBeNull();
    w.jump({ x: 1, y: 0 });
    finishTransit(w);
    w.jump({ x: 0, y: 1 });
    finishTransit(w);
    expect(w.mapPosition).toEqual({ col: 1, row: 1 });
    expect(w.cameFrom).toEqual({ col: 1, row: 0 });
    const triggered = w.bossTriggered;
    w.damage(w.player, 1000);
    expect(w.transit?.next.col).toBe(1);
    expect(w.transit?.next.row).toBe(0);
    expect(w.mapPosition).toEqual({ col: 1, row: 0 });
    expect(w.progression.level).toBe(0);
    expect(w.player.life).toBe(w.player.maxLife);
    expect(w.growth).toBe(25);
    expect(w.bossTriggered).toBe(triggered);
    finishTransit(w);
    expect(w.mapPosition).toEqual({ col: 1, row: 0 });
    expect(w.cameFrom).toEqual({ col: 1, row: 1 });
  });
  describe('the throw falls back to the nearest exit', () => {
    // Out east, then south: the tank is in (1,1) and came from (1,0).
    const afterTwoJumps = () => {
      const w = new World([], [], 8);
      w.jump({ x: 1, y: 0 });
      finishTransit(w);
      w.jump({ x: 0, y: 1 });
      finishTransit(w);
      expect(w.mapPosition).toEqual({ col: 1, row: 1 });
      expect(w.cameFrom).toEqual({ col: 1, row: 0 });
      return w;
    };
    // The tank arrives at the north edge (y -321.75, x -1.1). Driving down for 80 frames brings it
    // to y 131.25, so the nearest exit is south, away from the north the throw aims at.
    const driveSouth = (w: World) => {
      step(w, 80, { down: true });
      expect(w.player.y).toBeCloseTo(125.95, 2); // re-pinned for field growth (step 10)
    };
    test('when the field it came from was destroyed', () => {
      const w = afterTwoJumps();
      w.cache.get(1, 0)!.destroyed = true;
      driveSouth(w);
      w.damage(w.player, 1000);
      // Without the fallback the throw would aim north, over the hole, at (1,-1).
      expect(w.transit?.direction).toEqual({ x: 0, y: 1 });
      expect(w.mapPosition).toEqual({ col: 1, row: 2 });
      expect(w.player.life).toBe(w.player.maxLife);
      expect(w.growth).toBe(25);
      playOnAfterThrow(w);
    });
    test('when a death mid-crossing would need a diagonal step', () => {
      const w = afterTwoJumps();
      driveSouth(w);
      // Mid-crossing east: the map position is already (2,1); (1,0) is one west and one north.
      w.jump({ x: 1, y: 0 });
      expect(w.mapPosition).toEqual({ col: 2, row: 1 });
      w.damage(w.player, 1000);
      expect(w.transit?.direction).toEqual({ x: 0, y: 1 });
      expect(w.mapPosition).toEqual({ col: 2, row: 2 });
      expect(w.growth).toBe(25);
      playOnAfterThrow(w);
    });
    test('when a death mid-crossing would need a zero step', () => {
      const w = new World([], [], 8);
      w.jump({ x: 1, y: 0 });
      finishTransit(w);
      expect(w.cameFrom).toEqual({ col: 0, row: 0 });
      // Mid-crossing back west: the map position is (0,0), the field it came from.
      w.jump({ x: -1, y: 0 });
      expect(w.mapPosition).toEqual({ col: 0, row: 0 });
      w.damage(w.player, 1000);
      // The tank arrived at the west edge, so that is the nearest exit; a zero step would stay put.
      expect(w.transit?.direction).toEqual({ x: -1, y: 0 });
      expect(w.mapPosition).toEqual({ col: -1, row: 0 });
      expect(w.growth).toBe(25);
      playOnAfterThrow(w);
    });
  });
  test('hits never reduce growth', () => {
    const w = new World([], [STARTER, STARTER], 1);
    w.growth = 60;
    w.damage(w.player, 10);
    expect(w.growth).toBe(60);
    w.damage(w.player, 10_000);
    expect(w.growth).toBe(60);
  });
  test('a continued run starts at its level with full health and an empty growth bar', () => {
    const top = AVATARS.find((a) => a.name === 'Destroyer')!;
    const w = new World([], [STARTER, STARTER, STARTER, STARTER, STARTER, STARTER, top], 1);
    expect(w.progression.level).toBe(6);
    expect(w.player.maxLife).toBe(playerHealth(top));
    expect(w.player.life).toBe(w.player.maxLife);
    expect(w.growth).toBe(0);
    expect(w.growthLength).toBe(2000);
  });
  test('visited enemies retain position and damage; cleared fields remain reachable', () => {
    const w = new World([], [], 8);
    w.jump({ x: 1, y: 0 });
    finishTransit(w);
    const first = w.field;
    first.enemies[0].life = 1;
    first.enemies[0].x = 19;
    w.jump({ x: 1, y: 0 });
    finishTransit(w);
    const cached = first.enemies[0];
    const departedAt = { x: cached.x, y: cached.y, age: cached.age };
    step(w, 5);
    expect({ x: cached.x, y: cached.y, age: cached.age }).toEqual(departedAt);
    w.jump({ x: -1, y: 0 });
    expect(w.transit?.next === first).toBe(false);
    expect(w.transit!.next.enemies[0]).toBe(cached);
    expect(first.enemies[0].life).toBe(1);
    expect(first.enemies[0]).toBe(cached);
    expect({ x: cached.x, y: cached.y, age: cached.age }).toEqual(departedAt);
    finishTransit(w);
    first.cleared = true;
    w.jump({ x: -1, y: 0 });
    expect(w.transit?.next).toBe(w.fields.get('0,0'));
  });
  test('boss gate: level 6 and 1000 of 2000 growth at a crossing, latched for the session', () => {
    const w = new World([], [], 1);
    w.progression.level = 6;
    w.growth = 999;
    w.jump({ x: 1, y: 0 });
    expect(w.transit?.next.boss).toBe(false);
    finishTransit(w);
    w.growth = 1000;
    w.jump({ x: 1, y: 0 });
    expect(w.transit?.next.boss).toBe(true);
    expect(w.bossTriggered).toBe(true);
  });
  test('boss gate: a crossing into a visited field never brings the boss, the next new field does', () => {
    // Decided by the maintainer on 2026-12-03 (plan, section 2): the boss comes on the first
    // crossing into a field not visited before. It is rolled where a field is created.
    const w = new World([], [], 1);
    w.progression.level = 6;
    w.growth = 999;
    w.jump({ x: 1, y: 0 });
    finishTransit(w);
    w.growth = 1000;
    w.jump({ x: -1, y: 0 });
    expect(w.transit?.next).toBe(w.fields.get('0,0'));
    expect(w.transit?.next.boss).toBe(false);
    expect(w.bossTriggered).toBe(false);
    finishTransit(w);
    w.jump({ x: -1, y: 0 });
    expect(w.transit?.next.boss).toBe(true);
    expect(w.bossTriggered).toBe(true);
  });
  test('boss gate ignores health and levels below the top', () => {
    const w = new World([], [], 1);
    w.progression.level = 5;
    w.growth = 1000;
    w.player.life = 5000;
    w.jump({ x: 1, y: 0 });
    expect(w.transit?.next.boss).toBe(false);
    expect(w.bossTriggered).toBe(false);
  });
  test('maps record attached crossings once, without connecting adjacent untraveled fields', () => {
    const w = new World([], [], 8);
    for (const dir of [
      { x: 1, y: 0 },
      { x: 0, y: 1 },
      { x: -1, y: 0 },
    ]) {
      const previous = w.connections.size;
      w.jump(dir);
      expect(w.connections.size).toBe(previous + 1);
      finishTransit(w);
    }
    expect(w.connections.size).toBe(3);
    expect(w.connections.has('0,0|0,1')).toBe(false);
    w.jump({ x: 0, y: -1 });
    finishTransit(w);
    expect(w.field).toBe(w.fields.get('0,0')!);
    expect(w.connections.size).toBe(4);
    w.jump({ x: 0, y: 1 });
    finishTransit(w);
    expect(w.connections.size).toBe(4);
  });
  test('a field crossing animates, can pause mid-flight, and resumes at the same point', () => {
    const w = new World([], [], 8);
    w.player.x = 425;
    setFieldFixtureLayout(w);
    w.jump({ x: 1, y: 0 });
    const target = w.transit!.target.x,
      start = w.player.x;
    step(w, 1);
    expect(start).toBe(425);
    expect(target).toBe(1077.815); // re-pinned for field growth (step 10)
    // The display root write precedes the receiver-local Point read.
    expect(w.player.x).toBe(483.7);
    expect(w.transit?.age).toBe(1);
    w.pause();
    const paused = w.player.x;
    step(w, 100);
    expect(w.player.x).toBe(paused);
    expect(w.transit?.age).toBe(1);
    w.resume();
    expect(w.mode).toBe('transit');
    finishTransit(w);
    expect(w.field.col).toBe(1);
    expect(w.connections.size).toBe(1);
  });
  test('downgrading restores the previous complete design and its secondary attack', () => {
    const lower = {
      ...STARTER,
      id: 'lower',
      name: 'Lower shield tank',
      parts: [...STARTER.parts, { ...STARTER.parts[1], key: 'shield', type: 3010 }],
    };
    const higher = {
      ...STARTER,
      id: 'higher',
      name: 'Higher seeker tank',
      parts: [...STARTER.parts, { ...STARTER.parts[1], key: 'seeker', type: 3009 }],
    };
    const w = new World([], [STARTER, lower, higher], 8);
    const previous = w.player.uid;
    w.damage(w.player, 1000);
    step(w, 1);
    expect(w.player.uid).not.toBe(previous);
    // The World keeps its own normalised copy of a design it is given.
    expect(w.player.design).toEqual(normalizeDesign(lower));
    // The health bar comes from the build (a single bubble: the lowest, 50), full after a downgrade.
    // The copy the World keeps is the same build, so it gives the same health.
    expect(w.player.maxLife).toBe(playerHealth(lower));
    expect(w.player.maxLife).toBe(playerHealth(w.player.design));
    expect(w.player.maxLife).toBe(50);
    expect(w.player.life).toBe(50);
    expect(w.growth).toBe(0);
    expect(w.player.guns.map((gun) => gun.part.type)).toContain(3010);
    expect(w.mode).toBe('secondary-help');
    w.closeSecondaryHelp();
    step(w, 1, { secondary: true });
    expect(w.player.shield).toBe(25);
    expect(w.secondaryCounter).toBe(60);
  });
  test('pause freezes all gameplay including position and counters', () => {
    const w = new World([], [], 1);
    w.pause();
    const p = { ...w.player };
    step(w, 100, { right: true, fire: true });
    expect(w.player.x).toBe(p.x);
    expect(w.player.age).toBe(p.age);
    expect(w.stats.frames).toBe(0);
  });
  test('shield blocks damage and weakened doubles it before forcefield absorption', () => {
    const w = new World([], [], 1);
    w.player.life = 40;
    w.player.shield = 5;
    w.damage(w.player, 3);
    expect(w.player.life).toBe(40);
    w.player.shield = 0;
    w.player.status.weaken = 80;
    w.damage(w.player, 3);
    expect(w.player.life).toBe(34);
  });
  test('secondary weapons fire together on the largest mounted cooldown', () => {
    const w = new World([], [], 1);
    const design = {
      ...STARTER,
      parts: [
        ...STARTER.parts,
        { ...STARTER.parts[1], key: 's1', type: 3009 },
        { ...STARTER.parts[1], key: 's2', type: 3004 },
      ],
    };
    w.player = createTank(100, design, 'player', 0, 0, 50, 1);
    importAvatarFixture(w);
    step(w, 1, { secondary: true });
    expect(w.stats.shots).toBe(2);
    // The targetless avatar seeker is removed in this empty field's bullet phase.
    expect(w.bullets).toHaveLength(1);
    expect(w.secondaryCounter).toBe(140);
    step(w, 139, { secondary: true });
    expect(w.stats.shots).toBe(2);
    step(w, 1, { secondary: true });
    expect(w.stats.shots).toBe(2); // Counter reaches zero; its reset frame is separate.
    step(w, 1, { secondary: true });
    expect(w.stats.shots).toBe(4);
  });
});
describe('catalog and wave tables', () => {
  test('all parts have linked artwork symbols and all built-in parts exist', () => {
    expect(PARTS).toHaveLength(100);
    expect(PARTS.every((p) => p.symbol > 0)).toBe(true);
    const ids = new Set(PARTS.map((p) => p.id));
    expect(ENEMIES.every((t) => t.parts.length > 0 && t.parts.every((p) => ids.has(p.type)))).toBe(
      true,
    );
    expect(GROWTH_LENGTH).toEqual([50, 100, 170, 250, 400, 800, 2000, 5000, 12500]);
  });
  test('early wave options select by the distance branch', () => {
    expect(availableWaves(1)).toHaveLength(2);
    expect(availableWaves(3)).toHaveLength(2);
    expect(availableWaves(5)).toHaveLength(3);
    expect(availableWaves(7)).toHaveLength(5);
    expect(availableWaves(8)).toHaveLength(6);
    expect(availableWaves(8, true)).toHaveLength(8);
  });
  test('local fallback evaluates strict RULE conditions, including EarlyHeavy GP == 2', () => {
    const pool = ENEMIES.filter((e) => matchesRule(e, rules.EarlyHeavy));
    // Hide and Seek joined with the widened bounds (life < 23 instead of < 19).
    expect(pool.map((t) => t.name).sort()).toEqual(['Hide and Seek', 'Returned', 'Sticky Again']);
    expect(
      ENEMIES.filter((e) => matchesRule(e, rules.TinyDeadHead))
        .map((t) => t.name)
        .sort(),
    ).toEqual(['Deadhead', 'Floaty', 'Squirt', 'Swift', 'Tester', 'Tester Tiny', 'Whispy']);
    // The five joined with the widened bounds (speed < 2.9 instead of < 1.1).
  });
  test('seeded waves are deterministic and have valid scales in every distance band', () => {
    for (const d of [-1, 1, 3, 7, 9, 10, 15, 19, 20, 28, 50]) {
      const a = rollWave(d, new Random(781));
      const b = rollWave(d, new Random(781));
      expect(a).toEqual(b);
      expect(a.scale).toBeGreaterThanOrEqual(0.8);
      expect(a.scale).toBeLessThanOrEqual(2 * growthAtDistance(d));
      expect(a.designs.length).toBeGreaterThan(0);
    }
  });
});

describe('advanced parts', () => {
  test('forcefield absorbs 40, recharges partially, and rearms after 320 broken frames', () => {
    const w = new World([], [], 1),
      base = STARTER.parts[1];
    w.player = createTank(
      800,
      { ...STARTER, parts: [...STARTER.parts, { ...base, key: 'forcefield', type: 5005 }] },
      'player',
      0,
      0,
      100,
      50,
    );
    importAvatarFixture(w);
    w.damage(w.player, 10);
    expect(w.player.life).toBe(50);
    expect(w.player.forcefield).toBe(30);
    step(w, 20);
    expect(w.player.forcefield).toBe(31);
    w.damage(w.player, 35);
    expect(w.player.life).toBe(46);
    expect(w.player.forcefieldReady).toBe(false);
    step(w, 319);
    expect(w.player.forcefieldReady).toBe(false);
    step(w, 1);
    expect(w.player.forcefieldReady).toBe(true);
    expect(w.player.forcefield).toBe(40);
  });
  test('Massive Cannon defers its projectile until its 26-frame effect completes', () => {
    const w = new World([], [], 1);
    const gun = {
      part: { ...STARTER.parts[1], type: 3008 },
      counter: -1,
      angle: 0,
      burst: 0,
      burstTimer: 0,
    };
    w.fireGun(w.player, gun, input());
    expect(w.bullets).toHaveLength(0);
    step(w, 25);
    expect(w.bullets).toHaveLength(0);
    step(w, 1);
    expect(w.bullets.some((b) => b.damage === 100)).toBe(true);
  });
  test('a carrier hit releases six seekers and removes only that mounted part', () => {
    const w = new World([], [], 4),
      part = { ...STARTER.parts[1], type: 4013, x: 0, y: 0, radius: 18 };
    const carrier = createTank(
      900,
      { ...STARTER, id: 'carrier', avatar: false, life: 10, reward: 1, speed: 0, parts: [part] },
      'enemy',
      60,
      0,
    );
    w.field.cleared = false;
    w.fieldVisit = new FieldVisit();
    w.field.enemies = [carrier, createTank(901, ENEMIES[0], 'enemy', 0, 300)];
    importActorFixtures(w);
    const released: number[] = [];
    const addBullet = w.addBullet.bind(w);
    w.addBullet = (bullet) => {
      if (bullet.kind === 'seeker') released.push(bullet.uid);
      return addBullet(bullet);
    };
    step(w, 5, { fire: true });
    expect(carrier.removedParts.has(part.key)).toBe(true);
    expect(carrier.displayChildren).not.toContain(`part:${part.key}`);
    expect(carrier.dead).toBe(true);
    expect(new Set(released).size).toBe(6);
    // Live-array children also run immediately and can already have been shot down.
    expect(w.bullets.filter((b) => b.kind === 'seeker').every((b) => b.age > 0)).toBe(true);
  });
  test('shield turrets build over three builder arrivals and protect the owner', () => {
    const w = new World([], [], 9),
      part = { ...STARTER.parts[1], type: 4032 };
    const enemy = createTank(
      999,
      {
        ...STARTER,
        id: 'turret-tank',
        avatar: false,
        parts: [...STARTER.parts.filter((p) => p.type < 2000), part],
      },
      'enemy',
      200,
      200,
      100,
    );
    // No calculated enemy stands still, so the builder is held in place by the stationary flag.
    enemy.movement.stationary = true;
    w.field.cleared = false;
    w.fieldVisit = new FieldVisit();
    w.field.enemies = [enemy];
    importActorFixtures(w);
    // Use the actual 80-frame cadence: simultaneous builders collide with one another.
    step(w, 380);
    expect(w.bullets.find((b) => b.kind === 'turret')?.build).toBe(4);
    expect(enemy.shield).toBeGreaterThan(0);
    w.damage(enemy, 50);
    expect(enemy.life).toBe(100);
  });
});

test('the roster expands at its distance milestones', () => {
  const w = new World([], [], 123);
  expect(w.roster.units.has('Heavy')).toBe(false);
  w.roster.update(7);
  expect(w.roster.units.has('Heavy')).toBe(true);
  expect(w.roster.stage).toBe(2);
  w.roster.update(17);
  expect(w.roster.stage).toBe(3);
});
test('star burst splits after its fuse into 36 ordinary five-damage shots', () => {
  const w = new World([], [], 2);
  const gun = {
    part: { ...STARTER.parts[1], type: 3005 },
    counter: -1,
    angle: 0,
    burst: 0,
    burstTimer: 0,
  };
  w.fireGun(w.player, gun, input());
  step(w, 45);
  expect(w.bullets.filter((b) => b.kind === 'shell')).toHaveLength(0);
  step(w, 1);
  expect(
    w.bullets.filter((b) => b.kind === 'shell' && b.damage === 5 && b.speed === 7),
  ).toHaveLength(36);
});
test('Drone Converter changes enemy homing projectiles, never enemy tanks', () => {
  const w = new World([], [], 1),
    enemy = createTank(1234, ENEMIES[0], 'enemy', 100, 0);
  w.field.cleared = false;
  w.fieldVisit = new FieldVisit();
  w.field.enemies = [enemy];
  importActorFixtures(w);
  const gun = {
    part: { ...STARTER.parts[1], type: 4002 },
    counter: 0,
    angle: 0,
    burst: 0,
    burstTimer: 0,
  };
  w.fireGun(enemy, gun, input());
  expect(w.bullets[0].enemy).toBe(true);
  w.fireGun(w.player, { ...gun, part: { ...gun.part, type: 3006 } }, input());
  expect(w.field.enemies).toHaveLength(1);
  expect(w.allies).toHaveLength(0);
  expect(
    w.bullets.filter((b) => !b.dead && !b.enemy && b.kind === 'seeker' && b.damage === 15),
  ).toHaveLength(1);
});
test('orbital seekers fill six slots without a target, orbit, and disappear with their owner', () => {
  const w = new World([], [], 5);
  w.player = createTank(
    100,
    { ...STARTER, parts: [...STARTER.parts, { ...STARTER.parts[1], key: 'orbital', type: 5006 }] },
    'player',
    0,
    0,
    50,
    1,
  );
  importAvatarFixture(w);
  step(w, 130);
  const seekers = w.bullets.filter((b) => b.kind === 'orbital');
  expect(seekers).toHaveLength(6);
  const first = seekers[0],
    angle = first.angle;
  step(w, 1);
  expect(first.angle).toBeCloseTo(angle + 5);
  expect(first.symbol).toBe(2016);
  w.player.dead = true;
  step(w, 1);
  expect(first.dead).toBe(false); // Dead does not itself detach the home clip.
  w.player = createTank(w.nextId(), STARTER, 'player');
  importAvatarFixture(w);
  step(w, 1);
  expect(first.dead).toBe(true);
});
test('Apocalypse uses the visual field wall, waits on its fuse, and collapses the field before escape', () => {
  const w = new World([], [], 5);
  const oldField = w.field;
  oldField.cleared = false;
  oldField.enemies = [createTank(200, { ...ENEMIES[0], life: 100, speed: 0 }, 'enemy', -250, 0)];
  const gun = {
    part: { ...STARTER.parts[1], type: 3017 },
    counter: 0,
    angle: 0,
    burst: 0,
    burstTimer: 0,
  };
  w.fireGun(w.player, gun, input());
  const bullet = w.bullets[0];
  bullet.x = 420;
  bullet.y = 0;
  step(w, 2);
  expect(bullet.detonating).toBeUndefined();
  expect(bullet.dead).toBe(false);
  step(w, 1);
  expect(bullet.detonating).toBe(1);
  const x = bullet.x;
  step(w, 52);
  expect(bullet.x).toBe(x);
  expect(w.mode).toBe('playing');
  step(w, 1);
  expect(w.mode).toBe('collapse');
  step(w, 119, { right: true, fire: true });
  expect(oldField.destroyed).not.toBe(true);
  expect(w.player.x).toBe(0);
  step(w, 1);
  expect(oldField.destroyed).toBe(true);
  expect(w.stats.kills).toBe(1);
  expect(w.mode).toBe('transit');
  finishTransit(w);
  expect(w.field.col).toBe(-1);
});
