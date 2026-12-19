import { describe, expect, test } from 'bun:test';
import { FieldVisit } from '../src/game/core/field-visit';
import { FIELD_RADIUS } from '../src/game/core/constants';
import { Random } from '../src/game/core/math';
import rules from '../src/game/data/rules.json';
import { readFileSync } from 'node:fs';
import {
  BOSSES,
  ENEMIES,
  PINATA,
  PINATA_LIFE,
  PINATA_SPEED,
  tankRadius,
} from '../src/game/data/catalog';
import { captureCheckpoint } from '../src/game/simulation/checkpoint';
import { restoreCheckpoint } from '../src/game/simulation/checkpoint-restore';
import { captureForSave } from '../src/game/simulation/save-moments';
import { moveActor } from '../src/game/simulation/actor-movement';
import {
  PINATA_MAX_BUBBLES,
  PINATA_UID_BASE,
  pinataPickupValues,
  pinataReward,
  pinataSeed,
  rollPinata,
} from '../src/game/simulation/pinata';
import { enemyStats, playStats } from '../src/game/simulation/play-stats';
import { createTank } from '../src/game/simulation/tank';
import { MAX_REWARD, TURN_PER_SPEED } from '../src/game/simulation/tank-stats';
import { matchesRule, UnitRoster } from '../src/game/simulation/waves';
import { World, emptyInput } from '../src/game/simulation/world';

const byName = (name: string) => ENEMIES.find((tank) => tank.name === name)!;
const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);

/** A world whose next wave does (or does not) bring a piñata, and the field it jumped to. */
function arrival(seed: number, spawns: boolean) {
  const world = new World([], [], seed);
  world.pinataRng.next = () => (spawns ? 0 : 0.99);
  world.jump({ x: 1, y: 0 });
  for (let i = 0; i < 300 && world.mode === 'transit'; i++) world.step(emptyInput());
  expect(world.mode).toBe('playing');
  return world;
}

describe('the piñata design and stats', () => {
  test('has hand-set stats: life 1, speed 2.5, turn speed times the turn factor, no weapons', () => {
    const tank = createTank(1, PINATA, 'enemy', 0, 0, undefined, undefined, undefined, false, true);
    expect(tank.pinata).toBe(true);
    expect([tank.maxLife, tank.life]).toEqual([PINATA_LIFE, PINATA_LIFE]);
    expect(PINATA_LIFE).toBe(1);
    expect(PINATA_SPEED).toBe(2.5);
    expect(tank.guns).toEqual([]);
    expect(PINATA.parts.every((part) => part.type < 2000)).toBe(true);
    const stats = enemyStats(tank)!;
    expect([stats.life, stats.speed, stats.turnRate, stats.difficulty]).toEqual([
      1,
      2.5,
      2.5 * TURN_PER_SPEED,
      0,
    ]);
    expect(stats).toEqual(playStats(PINATA, false, true));
  });

  test('has the Chunky pony body: 12 bubbles laid out as in the chosen shape (decision 242)', () => {
    const shape = JSON.parse(
      readFileSync('design/photoreal-lab/pinata-shapes/b-chunky-pony.json', 'utf8'),
    ) as { parts: { type: number; x: number; y: number; scale: number }[] };
    expect(PINATA.parts).toHaveLength(12);
    expect(PINATA.parts.every((part) => part.type === 1001 || part.type === 1002)).toBe(true);
    expect(PINATA.parts.map((part) => [part.type, part.x, part.y])).toEqual(
      shape.parts.map((part) => [part.type, part.x, part.y]),
    );
    expect(PINATA.parts.map((part) => Math.round(part.scale! * 1000) / 1000)).toEqual(
      shape.parts.map((part) => part.scale),
    );
    // It is its own entry, not the Decoy Tank's body, and keeps its id, name and hand-set stats.
    expect([PINATA.id, PINATA.name, PINATA.reward, PINATA.difficulty]).toEqual([
      'P10000001',
      'Piñata',
      0,
      0,
    ]);
    expect(PINATA.parts).not.toEqual(byName('Decoy Tank').parts);
    expect(tankRadius(PINATA)).toBeCloseTo(37.48, 1);
  });

  test('normal designs keep calculated stats, also when they look like the piñata', () => {
    const decoy = byName('Decoy Tank');
    expect(playStats(decoy)).not.toEqual(playStats(decoy, false, true));
    expect(playStats(PINATA).life).not.toBe(PINATA_LIFE);
    const plain = createTank(2, decoy, 'enemy');
    expect(plain.pinata).toBeUndefined();
    expect(enemyStats(plain)).toEqual(playStats(decoy));
    // Only an enemy can be one: an ally of this design is not.
    expect(createTank(3, PINATA, 'ally', 0, 0, 15, undefined, undefined, false, true).pinata).toBe(
      undefined,
    );
  });
});

describe('the reward', () => {
  test('is 3 times the reward of the wave strongest enemy, capped at the reward cap', () => {
    const swift = byName('Swift'),
      talon = byName('Talon');
    const rewardOf = (design: typeof swift) => playStats(design).reward;
    expect(pinataReward([swift])).toBe(3 * rewardOf(swift));
    const strongest = Math.max(rewardOf(swift), rewardOf(talon));
    expect(pinataReward([swift, talon, talon])).toBe(3 * strongest);
    expect(pinataReward([talon, swift])).toBe(pinataReward([swift, talon]));
    // No wave enemy is worth a third of the cap, so a design with the cap's worth stands in.
    const rich = { ...swift, parts: BOSSES[0].parts };
    expect(playStats(rich).reward).toBeGreaterThan(MAX_REWARD / 3);
    expect(playStats(rich).reward * 3).toBeGreaterThan(MAX_REWARD);
    expect(pinataReward([rich, rich])).toBe(MAX_REWARD);
  });

  test('is 0 for a wave without enemies, and no piñata comes with it', () => {
    expect(pinataReward([])).toBe(0);
    const world = new World([], [], 4);
    world.pinataRng.next = () => 0;
    world.jump({ x: 0, y: 0 });
    for (const field of world.fields.values())
      expect(field.enemies.some((tank) => tank.pinata) && field.enemies.length === 1).toBe(false);
  });

  test('is fixed on the spawned tank: 3 times the wave strongest enemy', () => {
    const world = arrival(21, true);
    const { enemies } = world.field;
    const bonus = enemies.filter((tank) => tank.pinata);
    expect(bonus).toHaveLength(1);
    const wave = enemies.filter((tank) => !tank.pinata).map((tank) => tank.design);
    expect(wave.length).toBeGreaterThan(0);
    expect(bonus[0].reward).toBe(pinataReward(wave));
    expect(bonus[0].reward).toBeGreaterThan(0);
    expect(bonus[0].uid).toBeGreaterThanOrEqual(PINATA_UID_BASE);
  });
});

describe('the spawn', () => {
  test('is a 50% chance per wave, the same for a seed every time', () => {
    const roll = (seed: number) => rollPinata(new Random(pinataSeed(seed)));
    let hits = 0;
    for (let seed = 1; seed <= 1000; seed++) {
      expect(roll(seed)).toBe(roll(seed));
      if (roll(seed)) hits++;
    }
    expect(hits).toBeGreaterThanOrEqual(450);
    expect(hits).toBeLessThanOrEqual(550);
  });

  test('a world brings one only when the roll says so, and never in the boss wave', () => {
    expect(arrival(21, true).field.enemies.filter((tank) => tank.pinata)).toHaveLength(1);
    expect(arrival(21, false).field.enemies.some((tank) => tank.pinata)).toBe(false);
    const boss = new World([], [], 11);
    boss.pinataRng.next = () => 0;
    boss.progression.level = 6;
    boss.growth = 1000;
    boss.jump({ x: 1, y: 0 });
    expect(boss.transit!.next.boss).toBe(true);
    expect(boss.transit!.next.enemies.some((tank) => tank.pinata)).toBe(false);
  });

  test('moves no roll of the rules at its spawn: the world generator is unchanged up to and including it', () => {
    // After the spawn only: the piñata then moves like other enemies, on the shared generator.
    const state = (spawns: boolean) => {
      const world = new World([], [], 33);
      world.pinataRng.next = () => (spawns ? 0 : 0.99);
      world.jump({ x: 1, y: 0 });
      const next = world.transit!.next;
      return { rng: world.rng.state, uid: world.nextId(), kinds: next.enemies.length };
    };
    const without = state(false),
      withOne = state(true);
    expect(withOne.rng).toBe(without.rng);
    expect(withOne.uid).toBe(without.uid);
    expect(withOne.kinds).toBe(without.kinds + 1);
  });

  test('is kept by a checkpoint: the piñata with its reward, and the stream where it was', () => {
    const world = arrival(21, true);
    const bonus = world.field.enemies.find((tank) => tank.pinata)!;
    bonus.reward = 77;
    world.pinataRng.next();
    const captured = captureCheckpoint(world);
    if (!captured.safe) throw new Error(captured.reason);
    const result = restoreCheckpoint(JSON.parse(JSON.stringify(captured.checkpoint)));
    if (!result.ok) throw new Error(result.reason);
    const restored = result.world.field.enemies.find((tank) => tank.pinata)!;
    expect(restored.reward).toBe(77);
    expect(restored.maxLife).toBe(1);
    expect(enemyStats(restored)!.speed).toBe(2.5);
    expect(restored.guns).toEqual([]);
    expect(result.world.pinataRng.state).toBe(world.pinataRng.state);
    expect(result.world.field.enemies.filter((tank) => tank.pinata)).toHaveLength(1);
  });

  test('re-entering a cleared field with a living piñata shows the edit slider', () => {
    const world = arrival(21, true);
    world.progression.level = 1;
    const bonus = world.field.enemies.find((tank) => tank.pinata)!;
    bonus.x = bonus.y = 0;
    // The next cell was visited and cleared before, and only its piñata is left.
    world.cache.store({ ...world.field, enemies: [bonus] }, 2, 0);
    world.fields.set('2,0', { ...world.field, col: 2, row: 0, cleared: true, enemies: [bonus] });
    world.editSlider.enabled = false;
    world.jump({ x: 1, y: 0 });
    expect(world.transit!.next.enemies).toEqual([bonus]);
    expect(world.editSlider.enabled).toBe(true);
  });

  test('a cleared field resumed with a living piñata still shows the edit slider', () => {
    const world = arrival(21, true);
    world.field.enemies = world.field.enemies.filter((tank) => tank.pinata);
    world.field.cleared = true;
    world.fieldVisit.completed = true;
    world.progression.history.push(world.progression.history[0] ?? world.player.design);
    world.progression.level = 1;
    const captured = captureCheckpoint(world);
    if (!captured.safe) throw new Error(captured.reason);
    const result = restoreCheckpoint(JSON.parse(JSON.stringify(captured.checkpoint)));
    if (!result.ok) throw new Error(result.reason);
    expect(result.world.field.enemies.some((tank) => tank.pinata)).toBe(true);
    expect(result.world.editSlider.enabled).toBe(true);
  });
});

describe('the wave rules', () => {
  test('never pick it: it matches no rule, is not in the enemies and is in no roster', () => {
    expect(ENEMIES).not.toContain(PINATA);
    for (const rule of Object.values(rules)) expect(matchesRule(PINATA, rule)).toBe(false);
    const roster = new UnitRoster(new Random(5));
    roster.update(40);
    roster.update(40);
    for (const designs of roster.units.values()) expect(designs).not.toContain(PINATA);
  });

  test('a field clears with only a piñata left, and not with another enemy', () => {
    const bonus = createTank(
      1,
      PINATA,
      'enemy',
      0,
      0,
      undefined,
      undefined,
      undefined,
      false,
      true,
    );
    const other = createTank(2, byName('Swift'), 'enemy');
    const field = {
      col: 1,
      row: 0,
      scale: 1,
      enemies: [bonus],
      cleared: false,
      boss: false,
      tutorial: 1,
    };
    expect(new FieldVisit().canComplete(field)).toBe(true);
    expect(new FieldVisit().canComplete({ ...field, enemies: [bonus, other] })).toBe(false);
    expect(new FieldVisit().canComplete({ ...field, enemies: [] })).toBe(true);
  });

  test('the field completes in play while the piñata is alive', () => {
    const world = arrival(21, true);
    for (const tank of world.field.enemies.filter((enemy) => !enemy.pinata))
      world.damage(tank, 9999);
    for (let i = 0; i < 5; i++) world.step(emptyInput());
    expect(world.field.enemies.map((tank) => tank.pinata)).toEqual([true]);
    expect(world.field.cleared).toBe(true);
  });
});

describe('the movement', () => {
  test('is the movement of other enemies, at its own speed: it does not flee', () => {
    const tank = createTank(
      1,
      PINATA,
      'enemy',
      100,
      0,
      undefined,
      undefined,
      undefined,
      false,
      true,
    );
    tank.rotation = 0;
    // Facing the avatar, it keeps its heading and moves forward by its speed; it does not turn away.
    moveActor(tank, 1, new Random(1), { x: 200, y: 0 });
    expect(tank.rotation).toBe(0);
    expect(tank.x).toBeCloseTo(100 + PINATA_SPEED, 1);
    expect(tank.y).toBe(0);
  });

  test('is popped by the edge rule, like other enemies', () => {
    const world = arrival(21, true);
    const bonus = world.field.enemies.find((tank) => tank.pinata)!;
    bonus.x = FIELD_RADIUS * 2;
    bonus.y = 0;
    bonus.reward = 240;
    const pickups = world.runtimeFor(world.currentWrapper).pickups;
    const before = pickups.length;
    world.step(emptyInput());
    expect(bonus.dead).toBe(true);
    expect(world.stats.sumo).toBe(1);
    // It still drops its burst of reward bubbles.
    const dropped = pickups.slice(before);
    expect(dropped.length).toBeGreaterThan(1);
    expect(sum(dropped.map((pickup) => pickup.value))).toBe(240);
  });
});

describe('the drop', () => {
  test('is made of ones up to the bubble limit, then fives, and always adds up', () => {
    for (const reward of [0, 1, 7, 50, 99, 100]) {
      const values = pinataPickupValues(reward);
      expect(values).toHaveLength(reward);
      expect(values.every((value) => value === 1)).toBe(true);
    }
    for (const reward of [101, 102, 103, 104, 105, 137, 250, 333, 438, 495, 496, 499, MAX_REWARD]) {
      const values = pinataPickupValues(reward);
      expect(sum(values)).toBe(reward);
      expect(values.every((value) => value === 1 || value === 5)).toBe(true);
      // Within the limit, except at the top of the range, where ones and fives cannot reach it.
      expect(values.length).toBeLessThanOrEqual(reward < 496 ? PINATA_MAX_BUBBLES : 103);
      // As many ones as the limit allows: the burst is as big as it can be.
      expect(values.length).toBeGreaterThanOrEqual(PINATA_MAX_BUBBLES - 3);
    }
  });

  test('scatters wider and faster than a normal drop, and its value is the reward', () => {
    const world = arrival(21, true);
    const bonus = world.field.enemies.find((tank) => tank.pinata)!;
    const pickups = world.runtimeFor(world.currentWrapper).pickups;
    const before = pickups.length;
    bonus.reward = 240;
    world.kill(bonus);
    const dropped = pickups.slice(before);
    expect(sum(dropped.map((pickup) => pickup.value))).toBe(240);
    expect(dropped.length).toBeLessThanOrEqual(PINATA_MAX_BUBBLES);
    expect(dropped.every((pickup) => pickup.value === 1 || pickup.value === 5)).toBe(true);
    for (const pickup of dropped)
      expect(Math.hypot(pickup.vx, pickup.vy)).toBeGreaterThanOrEqual(9);
    const normal = arrival(21, false);
    const field = normal.runtimeFor(normal.currentWrapper).pickups;
    normal.dropBubbles({ x: 0, y: 0 }, 240);
    expect(Math.max(...field.map((pickup) => Math.hypot(pickup.vx, pickup.vy)))).toBeLessThan(23);
    expect(world.mode).toBe('playing');
  });

  test('in a crossing lands where a normal enemy drop lands', () => {
    const landing = (pinata: boolean) => {
      const world = new World([], [], 21);
      world.pinataRng.next = () => (pinata ? 0 : 0.99);
      world.jump({ x: 1, y: 0 });
      const next = world.transit!.next;
      const victim = next.enemies.find((tank) => !!tank.pinata === pinata)!;
      victim.reward = 40;
      const outgoing = world.runtimeFor(world.currentWrapper).pickups.length;
      const incoming = world.runtimeFor(next).pickups.length;
      world.kill(victim);
      return {
        outgoing: world.runtimeFor(world.currentWrapper).pickups.length - outgoing,
        incoming: world.runtimeFor(next).pickups.length - incoming,
      };
    };
    const normal = landing(false),
      bonus = landing(true);
    expect(normal.incoming > 0).toBe(bonus.incoming > 0);
    expect(normal.outgoing > 0).toBe(bonus.outgoing > 0);
  });

  test('is pulled to the player when the piñata dies after the field is cleared', () => {
    const killWith = (cleared: boolean) => {
      const world = arrival(21, true);
      const bonus = world.field.enemies.find((tank) => tank.pinata)!;
      const pickups = world.runtimeFor(world.currentWrapper).pickups;
      const before = pickups.length;
      bonus.reward = 240;
      world.field.cleared = cleared;
      world.kill(bonus);
      return pickups.slice(before);
    };
    const late = killWith(true);
    expect(late.length).toBeGreaterThan(0);
    expect(late.every((pickup) => pickup.forced && !pickup.scattering)).toBe(true);
    expect(killWith(false).some((pickup) => pickup.forced)).toBe(false);
  });

  test('the XP pull of a cleared field waits for the piñata, then pulls everything', () => {
    const world = arrival(21, true);
    const pickups = world.runtimeFor(world.currentWrapper).pickups;
    for (const tank of world.field.enemies.filter((enemy) => !enemy.pinata))
      world.damage(tank, 9999);
    for (let i = 0; i < 5; i++) world.step(emptyInput());
    expect(world.field.cleared).toBe(true);
    expect(pickups.length).toBeGreaterThan(0);
    expect(pickups.some((pickup) => pickup.forced)).toBe(false);
    const bonus = world.field.enemies.find((tank) => tank.pinata)!;
    bonus.reward = 240;
    world.kill(bonus);
    expect(pickups.every((pickup) => pickup.forced && !pickup.scattering)).toBe(true);
  });

  test('a save keeps the XP that waits for the piñata: Continue credits it', () => {
    const clearedWithPinata = () => {
      const world = arrival(21, true);
      for (const tank of world.field.enemies.filter((enemy) => !enemy.pinata))
        world.damage(tank, 9999);
      for (let i = 0; i < 5; i++) world.step(emptyInput());
      return world;
    };
    const world = clearedWithPinata();
    const waiting = world.runtimeFor(world.currentWrapper).pickups;
    expect(waiting.length).toBeGreaterThan(0);
    const saved = captureForSave(world);
    if (!saved.safe) throw new Error(saved.reason);
    // The save does not wait for the piñata, and the checkpoint holds the bubbles as landed.
    expect(saved.checkpoint.stats.collected).toBe(waiting.length);
    const plain = captureCheckpoint(world);
    if (!plain.safe) throw new Error(plain.reason);
    expect(plain.checkpoint.stats.collected).toBe(0);
    const restored = restoreCheckpoint(JSON.parse(JSON.stringify(saved.checkpoint)));
    if (!restored.ok) throw new Error(restored.reason);
    expect(restored.world.stats.collected).toBe(waiting.length);
    expect(restored.world.field.enemies.some((tank) => tank.pinata)).toBe(true);
  });

  test('leaving a cleared field with its piñata alive forfeits the piñata and the waiting XP', () => {
    const world = arrival(21, true);
    for (const tank of world.field.enemies.filter((enemy) => !enemy.pinata))
      world.damage(tank, 9999);
    for (let i = 0; i < 5; i++) world.step(emptyInput());
    const outgoing = world.currentWrapper;
    expect(world.runtimeFor(outgoing).pickups.length).toBeGreaterThan(0);
    expect(outgoing.enemies.some((tank) => tank.pinata)).toBe(true);
    world.jump({ x: 1, y: 0 });
    for (let i = 0; i < 300 && world.mode === 'transit'; i++) world.step(emptyInput());
    expect(world.mode).toBe('playing');
    // Decided on 2026-12-06: crossing out is allowed and the waiting XP is lost.
    expect(world.runtimeFor(outgoing).pickups).toHaveLength(0);
    expect(outgoing.enemies).toHaveLength(0);
  });

  test('a piñata popped by the edge in the incoming field pulls that field, not the outgoing one', () => {
    const world = new World([], [], 21);
    world.pinataRng.next = () => 0;
    world.jump({ x: 1, y: 0 });
    const next = world.transit!.next;
    const bonus = next.enemies.find((tank) => tank.pinata)!;
    next.enemies = [bonus];
    next.cleared = true;
    bonus.reward = 240;
    bonus.x = FIELD_RADIUS * 4;
    bonus.y = 0;
    // The burst lands where every drop lands (the current field); the release follows the owner.
    world.currentWrapper.cleared = false;
    const landing = world.runtimeFor(world.currentWrapper).pickups;
    const before = landing.length;
    world.kill(bonus);
    const dropped = landing.slice(before);
    expect(dropped.length).toBeGreaterThan(1);
    expect(dropped.every((pickup) => pickup.forced && !pickup.scattering)).toBe(true);
  });

  test('the field with no piñata pulls its bubbles when it clears', () => {
    const world = arrival(21, false);
    const pickups = world.runtimeFor(world.currentWrapper).pickups;
    for (const tank of [...world.field.enemies]) world.damage(tank, 9999);
    for (let i = 0; i < 5; i++) world.step(emptyInput());
    expect(world.field.cleared).toBe(true);
    expect(pickups.length).toBeGreaterThan(0);
    expect(pickups.every((pickup) => pickup.forced)).toBe(true);
  });
});
