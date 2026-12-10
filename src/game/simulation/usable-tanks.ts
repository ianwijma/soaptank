import type { TankDesign } from '../core/types';
import { tankStats, usableAtLevel, usableFromLevel } from './tank-stats';

/**
 * Which tanks a player can use at a level (plan, workstream H, "Usable"): the tank is marked
 * usable by the player, its tier is unlocked, its weapons are unlocked and its weapon points fit
 * the level's budget. Pure and not wired anywhere yet: the upgrade screen and the in-run Edit
 * menu will read it. The lists to look through (built-in tanks, library tanks) are the caller's.
 */

/** A usable tank and what makes it usable. */
export interface UsableTank {
  tank: TankDesign;
  /** The tier calculated from the build, not the stored `classId`. */
  tier: number;
  /** The first level at which the tank is usable. */
  fromLevel: number;
}

/**
 * Whether the tank is marked usable by the player. Today the one mark is `avatar`, which is the
 * tank's role (`TankDesign.avatar ? 'player' : 'enemy'`). The role rule's two checkboxes (plan,
 * workstream G) will replace this one line; a tank marked for both is then usable here as well.
 */
export function markedUsableByPlayer(tank: TankDesign): boolean {
  return tank.avatar;
}

/**
 * The tank with its tier and first usable level, or `null` if the player can use it at no level:
 * not marked for the player, or a weapon no run unlocks, or more weapon points than the tier's
 * budget ever holds. The tier comes from the stats of the build, as everywhere else.
 */
export function usability(tank: TankDesign, firstBossBeaten = false): UsableTank | null {
  if (!markedUsableByPlayer(tank)) return null;
  const { tier } = tankStats({ parts: tank.parts, role: 'player' }),
    fromLevel = usableFromLevel(tier, tank.parts, firstBossBeaten);
  return fromLevel === null ? null : { tank, tier, fromLevel };
}

/**
 * The tanks the player can use at this level, in the order given. A tank usable at a level stays
 * usable at every higher one: the tier limit, the unlocked parts and the weapon-point budget only
 * grow with the level (a test holds this). Unlocks are what a run has reached by `level`
 * (`usableFromLevel`); a run that was downgraded keeps unlocks of its higher level, which the
 * level-only answer does not know. A caller that has the run's own list of unlocked parts passes
 * it as `unlockedParts` (the in-run Edit menu): then a tank is usable when its tier and weapon
 * points fit the level and every part is in that list, so a downgraded run still lists the tanks
 * its kept unlocks allow. `fromLevel` stays the first level a run would have them by.
 */
export function usableTanks(
  tanks: readonly TankDesign[],
  level: number,
  unlockedParts?: readonly number[],
  firstBossBeaten = false,
): UsableTank[] {
  const usable: UsableTank[] = [];
  for (const tank of tanks) {
    const found = usability(tank, firstBossBeaten);
    if (!found) continue;
    if (
      unlockedParts
        ? usableAtLevel(found.tier, tank.parts, level, unlockedParts, firstBossBeaten)
        : found.fromLevel <= level
    )
      usable.push(found);
  }
  return usable;
}
