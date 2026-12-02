import type { TankDesign } from '../core/types';
import { tankStats, type TankStats } from './tank-stats';

/** The fields of a stored design that the build decides (plan, section 2: "Stats come from the build"). */
export type CalculatedFields = Pick<
  TankDesign,
  'classId' | 'life' | 'reward' | 'speed' | 'difficulty'
>;

/**
 * The tier, life, reward, speed and difficulty an enemy design stores: the numbers `tankStats`
 * calculates from its parts (role `'enemy'`), which are also what play uses (`playStats`). The
 * editor writes them into every enemy design it saves, so the tank viewer, the tank code and
 * profile validation read the same numbers; nothing in play reads the stored ones.
 */
export function calculatedFields(stats: TankStats): CalculatedFields {
  return {
    classId: stats.tier,
    life: stats.health,
    reward: stats.reward,
    speed: stats.speed,
    difficulty: stats.difficulty,
  };
}

/**
 * The design the editor shows, hands to the save and exports: the tier always comes from the
 * build, and an enemy design also takes the calculated life, reward, speed and difficulty, so
 * whatever was stored or typed before is replaced. A player design (`avatar`) keeps its other
 * stored numbers.
 */
export function withCalculatedFields(design: TankDesign, stats: TankStats): TankDesign {
  return { ...design, ...(design.avatar ? { classId: stats.tier } : calculatedFields(stats)) };
}

/** The stored numbers of an enemy design with no parts: the starting point of a new enemy tank. */
export const EMPTY_ENEMY_FIELDS: CalculatedFields = calculatedFields(
  tankStats({ parts: [], role: 'enemy' }),
);
