import { describe, expect, test } from 'bun:test';
import { STARTER } from '../src/game/data/catalog';
import { captureCheckpoint, CHECKPOINT_VERSION } from '../src/game/simulation/checkpoint';
import { restoreCheckpoint } from '../src/game/simulation/checkpoint-restore';
import { isCheckpoint } from '../src/game/simulation/checkpoint-shape';
import { BOSS_TRIGGER_GROWTH } from '../src/game/core/constants';
import { ProfileClassAllowance } from '../src/game/core/profile-class';
import { usableFromLevel } from '../src/game/simulation/tank-stats';
import { World, emptyInput } from '../src/game/simulation/world';

// Step 10, WP5 (decisions 24, 39, 48): levels 7 and 8 open once the first boss is beaten.

function capture(world: World) {
  const result = captureCheckpoint(world);
  if (!result.safe) throw new Error(`Not safe to capture: ${result.reason}`);
  return result.checkpoint;
}

/** A world at level 6 (the boss level), one tank per level so far. */
function atLevel6() {
  return new World([], Array(7).fill(STARTER), 17);
}

/** Fills the growth bar and steps once; the level goes up, or not. */
function fill(world: World) {
  world.growth = world.growthLength;
  world.step(emptyInput());
}

describe('levels 7 and 8', () => {
  test('level 6 does not rise before the first boss is beaten', () => {
    const world = atLevel6();
    expect(world.progression.level).toBe(6);
    expect(world.firstBossBeaten).toBe(false);
    fill(world);
    expect(world.progression.level).toBe(6);
    expect(world.mode).toBe('playing');
  });

  test('after the first boss the run rises to level 7 and then level 8, and stops there', () => {
    const world = atLevel6();
    world.bossDefeated = true;
    expect(world.firstBossBeaten).toBe(true);
    fill(world);
    expect(world.progression.level).toBe(7);
    expect(world.growthLength).toBe(5000);
    expect(world.profileClass.value).toBe(8);
    expect(world.mode).toBe('upgrade');
    world.selectUpgrade(STARTER);
    fill(world);
    expect(world.progression.level).toBe(8);
    expect(world.growthLength).toBe(12500);
    world.selectUpgrade(STARTER);
    fill(world);
    expect(world.progression.level).toBe(8);
  });

  test('the class limit is 6 before the boss and 7 then 8 after it', () => {
    const world = atLevel6();
    const limit = () => world['withinClassLimit']({ ...STARTER, classId: 7 });
    expect(limit()).toBe(false);
    world.bossDefeated = true;
    expect(limit()).toBe(true);
    expect(world['withinClassLimit']({ ...STARTER, classId: 8 })).toBe(false);
    world.progression.level = 7;
    expect(world['withinClassLimit']({ ...STARTER, classId: 8 })).toBe(true);
  });

  test('a run that starts above level 6 counts as having beaten the first boss', () => {
    const world = new World([], Array(8).fill(STARTER), 17);
    expect(world.progression.level).toBe(7);
    expect(world.bossDefeated).toBe(false);
    expect(world.firstBossBeaten).toBe(true);
  });

  test('the boss still comes at level 6 only', () => {
    const world = atLevel6();
    world.growth = BOSS_TRIGGER_GROWTH;
    world.jump({ x: 1, y: 0 });
    for (let i = 0; i < 300 && world.mode === 'transit'; i++) world.step(emptyInput());
    expect(world.bossTriggered).toBe(true);
    expect(world.currentWrapper.boss).toBe(true);
  });

  test('beating the boss opens the win screen, notes the boss id and lets level 6 rise', () => {
    const world = atLevel6();
    world.growth = BOSS_TRIGGER_GROWTH;
    world.jump({ x: 1, y: 0 });
    for (let i = 0; i < 300 && world.mode === 'transit'; i++) world.step(emptyInput());
    const boss = world.currentWrapper.enemies.find((tank) => tank.boss)!;
    for (const tank of world.currentWrapper.enemies) world.damage(tank, 1e9);
    for (let i = 0; i < 300 && world.mode === 'playing'; i++) world.step(emptyInput());
    expect(world.bossDefeated).toBe(true);
    expect(world.bossesBeaten).toEqual([boss.design.id]);
    expect(world.firstBossBeaten).toBe(true);
  });

  test('the profile allowance follows the state it is given', () => {
    const allowance = new ProfileClassAllowance();
    allowance.recordUpgrade(6, false);
    expect(allowance.value).toBe(6);
    allowance.recordUpgrade(6, true);
    expect(allowance.value).toBe(7);
  });
});

describe('usable tiers 7 and 8', () => {
  const parts = [{ type: 1001 }, { type: 2001 }];
  test('outside a run tier 7 is first usable at level 7, in a run after the boss at level 6', () => {
    expect(usableFromLevel(6, parts)).toBe(5);
    expect(usableFromLevel(7, parts)).toBe(7);
    expect(usableFromLevel(8, parts)).toBe(7);
    expect(usableFromLevel(7, parts, true)).toBe(6);
    expect(usableFromLevel(8, parts, true)).toBe(7);
  });
});

describe('checkpoint version 2', () => {
  test('holds the bosses beaten and restores them', () => {
    const world = atLevel6();
    world.bossDefeated = true;
    world.bossesBeaten = ['B10000001'];
    fill(world);
    world.selectUpgrade(STARTER);
    const checkpoint = capture(world);
    expect(checkpoint.version).toBe(2);
    expect(CHECKPOINT_VERSION).toBe(2);
    expect(checkpoint.level).toBe(7);
    expect(checkpoint.boss).toEqual({ triggered: false, defeated: true, beaten: ['B10000001'] });
    const result = restoreCheckpoint(JSON.parse(JSON.stringify(checkpoint)));
    if (!result.ok) throw new Error(result.reason);
    expect(result.world.progression.level).toBe(7);
    expect(result.world.bossDefeated).toBe(true);
    expect(result.world.bossesBeaten).toEqual(['B10000001']);
    expect(result.world.firstBossBeaten).toBe(true);
  });

  test('a save of level 8 and class 8 has the right shape; level 9 and class 9 do not', () => {
    const world = atLevel6();
    world.bossDefeated = true;
    const checkpoint = JSON.parse(JSON.stringify(capture(world)));
    checkpoint.level = 8;
    checkpoint.history = Array(9).fill(checkpoint.history[0]);
    expect(isCheckpoint(checkpoint)).toBe(true);
    expect(isCheckpoint({ ...checkpoint, level: 9 })).toBe(false);
    // The history must hold a tank for the level; no padding.
    expect(isCheckpoint({ ...checkpoint, history: checkpoint.history.slice(0, 8) })).toBe(false);
    const tank = { ...checkpoint.tank, design: { ...checkpoint.tank.design, classId: 8 } };
    expect(isCheckpoint({ ...checkpoint, tank })).toBe(true);
    const over = { ...checkpoint.tank, design: { ...checkpoint.tank.design, classId: 9 } };
    expect(isCheckpoint({ ...checkpoint, tank: over })).toBe(false);
    expect(isCheckpoint({ ...checkpoint, boss: { triggered: false, defeated: true } })).toBe(false);
  });

  test('a version 1 save does not match, and a newer one does not either', () => {
    const checkpoint = JSON.parse(JSON.stringify(capture(atLevel6())));
    expect(restoreCheckpoint({ ...checkpoint, version: 1 })).toEqual({
      ok: false,
      reason: 'does-not-match',
    });
    expect(restoreCheckpoint({ ...checkpoint, version: 3 })).toEqual({
      ok: false,
      reason: 'does-not-match',
    });
  });
});
