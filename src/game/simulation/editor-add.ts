import { partRadius } from '../core/tank-build';
import type { TankPart, Vec } from '../core/types';
import { CREATOR_EDIT_ERRORS, creatorBudget, creatorEditError } from './editor-validation';
import type { MirrorMode } from './editor-mirror';
import { placementParts } from './editor-placement';
import { tankStats } from './tank-stats';

/** What the build is checked against when a part is added. */
export interface AddContext {
  /** The design is a player tank (its gun points follow the level). */
  avatar: boolean;
  level: number;
  /** The highest tier the editor allows. */
  maxTier: number;
}

export type AddResult = { parts: TankPart[] } | { error: string };

/**
 * Adds a new part where the player clicked or dropped it: the part and its mirror copies, after the
 * parts already there (so they are drawn on top). A part past the edge is allowed (row 50: it is
 * outlined and blocks saving); what is refused is what the old editor refuses, with its messages:
 * too many gun points or too much complexity, a part that needs another tier, a second behavior.
 */
export function addPart(
  parts: readonly TankPart[],
  type: number,
  point: Vec,
  mode: MirrorMode,
  key: string,
  { avatar, level, maxTier }: AddContext,
): AddResult {
  const next = [...parts, ...placementParts(type, partRadius(type), point, mode, key)];
  const tier = tankStats({ parts: next, role: avatar ? 'player' : 'enemy' }).tier;
  const error = creatorEditError(next, tier, maxTier, creatorBudget(tier, level, avatar));
  return error ? { error: CREATOR_EDIT_ERRORS[error] } : { parts: next };
}
