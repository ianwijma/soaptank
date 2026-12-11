import type { TankPart } from '../core/types';
import { weaponPointsAllowed } from './tank-stats';
import { CLASS_RINGS } from '../core/constants';
import { buildPointsCap, PRE_BOSS_MAX_CLASS } from '../core/tiers';
import { costs, partById } from '../data/catalog';
import { invalidParts } from './editor-transform';

export type CreatorEditError = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7;
export const CREATOR_EDIT_ERRORS = {
  1: 'Exceeds maximum tank size',
  2: 'Not enough Gun Points!',
  3: 'Your parts require a smaller Tier.',
  4: 'Your parts require a larger Tier.',
  5: 'Exceeds your maximum Tier.',
  6: 'Exceeds max complexity.',
  7: 'You may only place one type of Behavior Part.',
} as const;

/** The message of a limit code ('' for 0: nothing is over). */
export function creatorLimitMessage(limit: CreatorEditError): string {
  return limit ? CREATOR_EDIT_ERRORS[limit] : '';
}

/**
 * The weapon points the creator allows a build of this class. A tank that is played as the
 * player's (a design flagged `avatar`, or any design edited in a run, whatever its stored flag
 * says) has the level's budget; an enemy being built has one and a half times the top level's.
 * The budget follows how the design is used, never only its stored field.
 */
export function creatorBudget(classId: number, level: number, asPlayer: boolean): number {
  return weaponPointsAllowed(classId, asPlayer ? 'player' : 'enemy', level);
}

/**
 * What the SAVE click checks of a build the player did not edit (a tank loaded into the creator
 * already over the level's limits): only the calculated tier and the weapon points against what
 * the level allows, with the codes and order `creatorEditError` uses for them (1 or 5 for the
 * class, 2 for the gun points). 0 means the build may be saved.
 */
export function creatorSaveLimitError(
  parts: readonly TankPart[],
  classId: number,
  maxClass: number,
  budget: number,
): CreatorEditError {
  if (maxClass < PRE_BOSS_MAX_CLASS && classId > maxClass) return 1;
  if (((budget - Math.max(0, costs(parts).gp)) | 0) < 0) return 2;
  return classId > maxClass ? 5 : 0;
}

export const PAST_EDGE_MESSAGE = 'Past the edge: move it inside to save';

/**
 * The new editor's save check (row 50). A part past the edge, or outside the ring of the
 * tier, stays where it is but blocks saving, whatever the tier: `invalid` lists them. The limits
 * of `creatorSaveLimitError` are checked too when a `budget` is given (a tank edited in a run).
 * `message` is what to tell the player ('' when the build may be saved).
 */
export function editorSaveCheck(
  parts: readonly TankPart[],
  tier: number,
  maxTier: number,
  budget?: number,
): { blocked: boolean; limit: CreatorEditError; invalid: TankPart[]; message: string } {
  const invalid = invalidParts([...parts], tier, maxTier),
    // Without a budget (the editor outside a run) the tier is still held to the cap: a build that
    // grew past it (scaled, a bigger hit size) is refused, as in a run.
    limit =
      budget === undefined
        ? tier > maxTier
          ? maxTier < PRE_BOSS_MAX_CLASS
            ? 1
            : 5
          : 0
        : creatorSaveLimitError(parts, tier, maxTier, budget);
  return {
    blocked: invalid.length > 0 || limit !== 0,
    limit,
    invalid,
    // A build over the tier its level allows says so (the old creator's words): its parts are past
    // that tier's ring too, but the size is the reason. Otherwise a part past the edge comes first.
    message:
      invalid.length && limit !== 1 && limit !== 5 ? PAST_EDGE_MESSAGE : creatorLimitMessage(limit),
  };
}

/** The caller supplies the retained class and budget values. */
export function creatorEditError(
  parts: readonly TankPart[],
  classId: number,
  maxClass: number,
  budget: number,
): CreatorEditError {
  const total = costs(parts);
  if (Math.max(0, total.bp) > buildPointsCap(classId)) return 6;
  if (maxClass < PRE_BOSS_MAX_CLASS && classId > maxClass) return 1;
  if (((budget - Math.max(0, total.gp)) | 0) < 0) return 2;
  if (classId > maxClass) return 5;
  let behavior: number | undefined;
  for (let i = parts.length - 1; i >= 0; i--) {
    const part = parts[i];
    if (part.type >= 1000 && part.type <= 1999) continue;
    const def = partById(part.type);
    if (def?.classCost) {
      if (def.lower && classId > def.classCost) return 3;
      if (!def.lower && classId < def.classCost) return 4;
    }
    // Duplicate instances are allowed; distinct types fail.
    if (part.type > 6000 && part.type < 7000) {
      if (behavior !== undefined && behavior !== part.type) return 7;
      behavior = part.type;
    }
  }
  // Only five radii are built. Index5 is undefined/NaN, so class6 has no final radial gate.
  const radius = maxClass < PRE_BOSS_MAX_CLASS ? CLASS_RINGS[maxClass - 1] : undefined;
  if (radius !== undefined)
    for (const part of parts) {
      let extent = Math.sqrt(part.x * part.x + part.y * part.y);
      if (part.type >= 1000 && part.type <= 1999) extent += part.radius * part.scale;
      if (extent > radius) return 1;
    }
  return 0;
}
