// The guns that can be on screen soon, most likely first, so that they are up before their tank is
// (photoreal-only spec, section 6; decision 287). It only READS the world: the enemies of a field
// not yet met do not exist, so its possible designs come from the same tables the rules roll on,
// without a draw from any random generator and without a change to the roster or the cache.

import { BOSS_TRIGGER_GROWTH } from '../../core/constants';
import { FIRST_BOSS_LEVEL } from '../../core/tiers';
import type { TankDesign } from '../../core/types';
import { ENEMIES, PINATA } from '../../data/catalog';
import postBoss from '../../data/post-boss-waves.json';
import rules from '../../data/rules.json';
import arena from '../../data/wave-arena.json';
import { BAY_PARTS, bayDesign } from '../../simulation/ally-bays';
import { HIVE_ESCORT_TIER, HIVE_MOTHER_ID } from '../../simulation/hive-mother';
import { ARENA_CHANCE, ARENA_MIN_DISTANCE } from '../../simulation/wave-arena';
import {
  availableWaves,
  bossChance,
  bossPool,
  matchesRule,
  miniBossChance,
  postBossMix,
  type WaveOption,
} from '../../simulation/waves';
import type { World } from '../../simulation/world';

/** The bands of the order: what a tank here can call up, what a met field holds, what may come. */
const SPAWNED = 100;
const MET = 10;
/** The fighter spawner (4003) takes the roster's small fighters, else these two (`tank.ts`). */
const FIGHTERS = ['Pew Pew', 'Flittering Terror'];

type Scores = Map<number, number>;

function add(scores: Scores, design: TankDesign, score: number) {
  for (const { type } of design.parts)
    if (type >= 2000) scores.set(type, (scores.get(type) ?? 0) + score);
}

function addPool(scores: Scores, pool: readonly TankDesign[], score: number) {
  for (const design of pool) add(scores, design, score / pool.length);
}

/** What a tank of this design can call up: bay minions, fighters, the Hive Mother's escorts. */
function addSpawns(scores: Scores, world: World, design: TankDesign) {
  for (const { type } of design.parts) {
    if (BAY_PARTS.includes(type)) add(scores, bayDesign(type), SPAWNED);
    if (type === 4003)
      for (const fighter of world.roster.units.get('SmallFighter') ??
        ENEMIES.filter((tank) => FIGHTERS.includes(tank.name)))
        add(scores, fighter, SPAWNED);
  }
  if (design.id === HIVE_MOTHER_ID)
    for (const escort of ENEMIES)
      if (escort.classId === HIVE_ESCORT_TIER) add(scores, escort, SPAWNED);
}

/** The built-in enemies that fit each rule; the table does not change. */
const builtin = new Map<string, readonly TankDesign[]>();
const fitting = (key: string): readonly TankDesign[] => {
  let pool = builtin.get(key);
  if (!pool) {
    const rule = rules[key as keyof typeof rules];
    builtin.set(key, (pool = ENEMIES.filter((tank) => matchesRule(tank, rule))));
  }
  return pool;
};

/** The tanks a wave may take for a key: the roster's, else every one `tanksFor` could pick. */
function poolFor(world: World, key: string): readonly TankDesign[] {
  const loaded = world.roster.units.get(key);
  if (loaded?.length) return loaded;
  const rule = rules[key as keyof typeof rules],
    local = world.roster.localTanks.filter((tank) => !tank.avatar && matchesRule(tank, rule));
  return [...fitting(key), ...local];
}

function addWaves(scores: Scores, world: World, list: readonly WaveOption[], share: number) {
  const total = list.reduce((sum, option) => sum + option.chance, 0);
  if (!total || share <= 0) return;
  for (const option of list)
    for (const { key, max } of option.instructions)
      if (max > 0) addPool(scores, poolFor(world, key), (share * option.chance) / total);
}

/** The pools of an arena wave (1-based), as `wave-arena.ts` draws from them. */
function addArenaWave(scores: Scores, wave: number, score: number) {
  const units: readonly { key?: string; tier?: number }[] = arena.waves[wave - 1]?.units ?? [];
  for (const { key, tier = 1 } of units) {
    if (key) addPool(scores, fitting(key), score);
    else {
      const nearest = [...new Set(ENEMIES.map((tank) => tank.classId))].sort(
        (a, b) => Math.abs(a - tier) - Math.abs(b - tier) || a - b,
      )[0];
      addPool(
        scores,
        ENEMIES.filter((tank) => tank.classId === nearest),
        score,
      );
    }
  }
}

/** A field not met yet: every design its roll could give, weighted by how likely it is. */
function addUnmet(scores: Scores, world: World, col: number, row: number) {
  const distance = Math.hypot(col, row),
    tier = world.player.design.classId,
    level = world.progression.level,
    beaten = world.firstBossBeaten,
    local = world.roster.localTanks.length > 0;
  if (level === FIRST_BOSS_LEVEL && !world.bossTriggered) {
    // Below the trigger the growth may still reach it on the way: both are possible.
    addPool(scores, bossPool(distance, tier, true), 1);
    if (world.growth >= BOSS_TRIGGER_GROWTH) return;
  }
  if (beaten && tier >= 7) addPool(scores, bossPool(distance, tier), bossChance(distance, tier));
  if (beaten && distance >= ARENA_MIN_DISTANCE) addArenaWave(scores, 1, ARENA_CHANCE);
  const mix = beaten ? postBossMix(distance) : null;
  addWaves(scores, world, availableWaves(distance, local), mix ? mix.far / 100 : 1);
  if (mix) {
    addWaves(scores, world, postBoss.tier7, mix.tier7 / 100);
    addWaves(scores, world, postBoss.tier8, mix.tier8 / 100);
  }
  if (beaten && tier >= 7)
    addWaves(
      scores,
      world,
      postBoss.miniBoss[tier >= 8 ? 'tier8' : 'tier7'],
      miniBossChance(distance, tier),
    );
  // A level zero escape may roll the deadhead list.
  if (level === 0) addWaves(scores, world, availableWaves(-1), 0.1);
  add(scores, PINATA, 0.05);
}

/**
 * The weapon part types that may soon be seen beside those of the current field, most likely first.
 * The neighbours are the four fields a jump can reach.
 */
export function upcomingWeapons(world: World): number[] {
  const scores: Scores = new Map();
  const here = [
    world.player,
    ...world.currentWrapper.enemies,
    ...(world.transit?.next.enemies ?? []),
  ];
  for (const tank of here) {
    addSpawns(scores, world, tank.design);
    for (const gun of tank.guns) if (gun.spawnDesign) add(scores, gun.spawnDesign, SPAWNED);
  }
  const waves = world.waveArena;
  if (waves && !waves.finished) addArenaWave(scores, Math.max(1, waves.wave + 1), SPAWNED);
  if (!world.arena)
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ] as const) {
      let col = world.mapPosition.col + dx,
        row = world.mapPosition.row + dy;
      // A jump passes over destroyed fields.
      while (world.cache.get(col, row)?.destroyed) {
        col += dx;
        row += dy;
      }
      const live = world.currentWrapper;
      const met =
        live.col === col && live.row === row
          ? live.enemies
          : world.cache.get(col, row)?.enemies.map((stored) => stored.tank);
      if (!met) addUnmet(scores, world, col, row);
      else
        for (const tank of met) {
          add(scores, tank.design, MET);
          addSpawns(scores, world, tank.design);
        }
    }
  return [...scores].sort((a, b) => b[1] - a[1] || a[0] - b[0]).map(([type]) => type);
}
