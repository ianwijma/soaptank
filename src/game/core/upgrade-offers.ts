import { GUN_BUDGET } from './constants';
import type { TankDesign } from './types';
import { costs, PART_BY_ID } from '../data/catalog';
import { PLAYER_MAX_CLASS } from './tiers';
import type { Random } from './math';

/** This tier is cached when an avatar enters its local library. */
export function avatarLibraryTier(tank: TankDesign) {
  const points = costs(tank.parts).gp;
  let tier = 0;
  for (const threshold of GUN_BUDGET[tank.classId - 1] ?? []) {
    if (points < threshold) break;
    ++tier;
  }
  // The lookup returns the zero-based row, unlike the one-based unlock level.
  // Its raw ID lookup also does not apply the renderer's legacy2013 alias.
  for (const part of tank.parts) tier = Math.max(tier, (PART_BY_ID.get(part.type)?.tier ?? 0) - 1);
  return tier;
}

/**
 * Adjacent class order is preserved, including empty slots. The built-in tier 7 and 8 tanks are
 * offered at levels 7 and 8 (decision 58): from level 7 on, the level's own class limit (`limit`)
 * is a slot too, so a tier 6 tank reaching level 7 is offered the tier 8 tank.
 */
export function upgradeClasses(currentClass: number, limit?: number) {
  const classes = [currentClass - 1, currentClass, currentClass + 1];
  if (limit !== undefined && limit >= 7 && limit > currentClass + 1) classes.push(limit);
  return classes.filter((id) => id > 0 && id <= PLAYER_MAX_CLASS);
}

/**
 * The built-in tank offered for tier 7 or 8 (decision 64): one of the built-in tanks of this class
 * whose gun points are at or under the level's budget and whose parts the level has unlocked,
 * picked with the given rule rng. Null when the class is below 7 or nothing is eligible. The tank
 * with the id `excludeId` (the one the player drives) is never picked while another is eligible.
 */
export function builtinHighTierTank(
  builtins: readonly TankDesign[],
  classId: number,
  level: number,
  rng: Random,
  excludeId?: string,
) {
  if (classId < 7) return null;
  const budget = GUN_BUDGET[classId - 1]?.[level - 1] ?? 0;
  const eligible = builtins.filter(
    (tank) =>
      tank.avatar &&
      tank.classId === classId &&
      costs(tank.parts).gp <= budget &&
      avatarLibraryTier(tank) <= level,
  );
  const others = eligible.filter((tank) => tank.id !== excludeId);
  const pool = others.length ? others : eligible;
  return pool.length ? rng.pick(pool) : null;
}

/** Default-tank lookup: exact class/GP/tier, newest matching profile record first. */
export function defaultUpgradeTank(library: readonly TankDesign[], classId: number, level: number) {
  const thresholds = GUN_BUDGET[classId - 1];
  if (!thresholds) return null;
  // The gun-point entry at level - 1 is stored as an int; an absent level-zero entry becomes0.
  const budget = thresholds[level - 1] ?? 0;
  for (let index = library.length - 1; index >= 0; --index) {
    const tank = library[index];
    if (
      tank.avatar &&
      tank.classId === classId &&
      costs(tank.parts).gp === budget &&
      avatarLibraryTier(tank) === level
    )
      return tank;
  }
  return null;
}
