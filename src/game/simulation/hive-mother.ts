import * as exactMath from '../core/exact-math';
import type { Tank, TankDesign } from '../core/types';
import { ENEMIES } from '../data/catalog';
import type { World } from './world';

/**
 * The second boss, the Hive Mother (decisions 37 and 47). Its design is hand-set in `tanks.json`;
 * the rules that make it differ from the first boss are here: a field twice the usual size, a slow
 * circle around the field's centre, and two escort rings at fixed shares of its life.
 */
export const FIRST_BOSS_ID = 'B10000001';
export const HIVE_MOTHER_ID = 'B10000002';
export const FIRST_BOSS_BADGE = 'Boss Badge';
export const HIVE_BADGE = 'Hive Badge';

/** The badge for the first win over a boss; a boss with none of its own gives the first boss's. */
export function bossBadge(id: string | null): string {
  return id === HIVE_MOTHER_ID ? HIVE_BADGE : FIRST_BOSS_BADGE;
}

/**
 * The player weapons a hand-set boss fires besides the enemy ones: the Prism Beam and the
 * Singularity (decision 47). Since decision 180 a regular enemy also fires every primary,
 * secondary and passive part it is built with; a boss still fires only these two.
 */
export const BOSS_PLAYER_WEAPONS: readonly number[] = [2024, 3020];

/** The size factor of a boss's field; a boss not listed has the usual size. */
const BOSS_FIELD_SCALE: Readonly<Record<string, number>> = { [HIVE_MOTHER_ID]: 2 };
export function bossFieldScale(design: TankDesign): number {
  return BOSS_FIELD_SCALE[design.id] ?? 1;
}

/** Bosses that circle the field's centre, at this radius (pixels). Others hold the centre. */
const BOSS_ORBIT: Readonly<Record<string, number>> = { [HIVE_MOTHER_ID]: 150 };

/** Where a boss stands after `age` frames: the centre, or a point of its circle. */
export function bossPosition(design: TankDesign, speed: number, age: number) {
  const radius = BOSS_ORBIT[design.id];
  if (!radius) return { x: 0, y: 0 };
  // Its speed is pixels per frame along the circle.
  const angle = (age * speed) / radius;
  return { x: exactMath.cos(angle) * radius, y: exactMath.sin(angle) * radius };
}

/** The shares of its life at which the Hive Mother calls a ring of escorts, each once. */
export const HIVE_PHASES: readonly number[] = [0.66, 0.33];
export const HIVE_ESCORT_COUNT = 6;
/** The escorts' tier: no built-in tier 6 enemy exists, so the nearest tier that has one (5). */
export const HIVE_ESCORT_TIER = 5;
/** The escorts stand on a ring of this radius around the field's centre (pixels). */
export const HIVE_ESCORT_RING = 300;

function escortPool(): readonly TankDesign[] {
  return ENEMIES.filter((tank) => tank.classId === HIVE_ESCORT_TIER);
}

/** Calls the escorts that the Hive Mother's life has earned. Run once a frame for a boss. */
export function tickBossPhases(world: World, boss: Tank) {
  if (boss.design.id !== HIVE_MOTHER_ID || boss.dead) return;
  const called = boss.escortRings ?? 0;
  if (called >= HIVE_PHASES.length || boss.life > boss.maxLife * HIVE_PHASES[called]) return;
  boss.escortRings = called + 1;
  const pool = escortPool();
  if (!pool.length) return;
  const design = pool[world.rng.int(0, pool.length - 1)],
    turn = (2 * Math.PI) / HIVE_ESCORT_COUNT,
    start = (world.rng.int(0, 359) * Math.PI) / 180;
  for (let i = 0; i < HIVE_ESCORT_COUNT; i++) {
    const angle = start + i * turn,
      enemy = world.spawnEnemy(design, {
        x: exactMath.cos(angle) * HIVE_ESCORT_RING,
        y: exactMath.sin(angle) * HIVE_ESCORT_RING,
      });
    enemy.rotation = world.rng.int(-180, 180);
  }
  world.revision++;
}
