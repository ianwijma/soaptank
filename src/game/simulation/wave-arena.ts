import { fieldRadius } from '../core/field-radius';
import * as exactMath from '../core/exact-math';
import { holdsNoField } from '../core/field-visit';
import type { Random } from '../core/math';
import type { Field, TankDesign } from '../core/types';
import { ENEMIES } from '../data/catalog';
import rules from '../data/rules.json';
import data from '../data/wave-arena.json';
import { matchesRule } from './waves';
import type { World } from './world';

/**
 * The wave arena (decisions 33, 35, 46): a field of its own kind that can come up after the first
 * boss. Six fixed waves, each started 150 frames after the one before was cleared; the field's
 * edge stays closed until the sixth is cleared. Its state lives in the world, never in a save: no
 * checkpoint is taken inside (`captureRefusal`), so a reload resumes before it.
 */
export const ARENA_MIN_DISTANCE = data.minDistance;
export const ARENA_CHANCE = data.chance;
/** The size factor of the arena's field. No distance growth comes on top of it. */
export const ARENA_SCALE = data.scale;
/** Frames between a cleared wave and the start of the next. */
export const ARENA_WAVE_GAP = data.gap;
/** The bubbles dropped when the last wave falls. */
export const ARENA_REWARD = data.reward;
export const ARENA_WAVE_COUNT = data.waves.length;
export const ARENA_BADGE = 'Arena Badge';

/** Whether an unvisited field at a distance is a wave arena. Draws once, only from the minimum. */
export function rollWaveArena(distance: number, rng: Random): boolean {
  return Math.floor(distance) >= ARENA_MIN_DISTANCE && rng.next() < ARENA_CHANCE;
}

interface ArenaUnit {
  key?: string;
  tier?: number;
  count: number;
}

/**
 * The built-in enemies a unit asks for: those of a rule key, or of a tier. A tier with no built-in
 * enemy takes the nearest tier that has one (the lower first), so a wave is never empty.
 */
function unitPool(unit: ArenaUnit): readonly TankDesign[] {
  if (unit.key)
    return ENEMIES.filter((tank) => matchesRule(tank, rules[unit.key as keyof typeof rules]));
  const tier = unit.tier ?? 1;
  const tiers = [...new Set(ENEMIES.map((tank) => tank.classId))].sort(
    (a, b) => Math.abs(a - tier) - Math.abs(b - tier) || a - b,
  );
  const nearest = tiers[0];
  return ENEMIES.filter((tank) => tank.classId === nearest);
}

/** The tanks of a wave (1-based), in the order they appear. One tank per unit, drawn from `rng`. */
export function arenaWaveDesigns(wave: number, rng: Random): TankDesign[] {
  const designs: TankDesign[] = [];
  for (const unit of data.waves[wave - 1].units as ArenaUnit[]) {
    const pool = unitPool(unit);
    const design = pool[rng.int(0, pool.length - 1)];
    for (let i = 0; i < unit.count; i++) designs.push(design);
  }
  return designs;
}

/** What the arena has done in this visit. */
export class WaveArena {
  /** How many waves have started: 0 until the first. */
  wave = 0;
  /** Frames until the next wave starts; 0 while a wave is up (or none is waiting). */
  timer = 0;
  /** The last wave is cleared: the edge is open and the arena only waits to be left. */
  finished = false;
  constructor(readonly field: Field) {}
}

function startWave(world: World, arena: WaveArena) {
  arena.wave++;
  const radius = fieldRadius(arena.field) * 0.55;
  for (const design of arenaWaveDesigns(arena.wave, world.rng)) {
    const angle = (world.rng.int(0, 359) * Math.PI) / 180;
    const enemy = world.spawnEnemy(design, {
      x: exactMath.cos(angle) * radius,
      y: exactMath.sin(angle) * radius,
    });
    enemy.rotation = world.rng.int(-180, 180);
  }
  world.revision++;
}

function finish(world: World, arena: WaveArena) {
  arena.finished = true;
  world.arenaSites.delete(`${arena.field.col},${arena.field.row}`);
  world.dropBubbles({ x: 0, y: 0 }, ARENA_REWARD, true);
  world.award(ARENA_BADGE);
  world.revision++;
}

/** One frame of the arena's field: starts waves, waits between them, ends with the sixth. */
export function tickWaveArena(world: World, arena: WaveArena) {
  if (arena.finished) return;
  if (arena.timer > 0) {
    if (--arena.timer === 0) startWave(world, arena);
    return;
  }
  if (arena.wave === 0) return startWave(world, arena);
  if (!holdsNoField(arena.field.enemies)) return;
  if (arena.wave >= ARENA_WAVE_COUNT) finish(world, arena);
  else arena.timer = ARENA_WAVE_GAP;
}

/** What the wave counter shows: frame data for the HUD. */
export interface WaveArenaReadout {
  wave: number;
  waves: number;
  /** Frames until the next wave; 0 while one is up. */
  countdown: number;
}
