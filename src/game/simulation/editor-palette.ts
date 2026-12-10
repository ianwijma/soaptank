import type { PartDefinition } from '../core/types';
import { partUnlocked } from '../core/part-unlocks';
import { buildPointsCap } from '../core/tiers';

export interface PaletteContext {
  avatar: boolean;
  level: number;
  classId: number;
  budget: number;
  gp: number;
  bp: number;
  unlockedParts?: readonly number[];
}
export type AffordabilityReason =
  'complexity' | 'gun-points' | 'minimum-class' | 'maximum-class' | null;

/** The affordability update checks one object, independently of symmetry and locks. */
export function paletteState(part: PartDefinition, context: PaletteContext) {
  let reason: AffordabilityReason = null;
  if (context.bp + part.bp > buildPointsCap(context.classId)) reason = 'complexity';
  else if (part.gp > context.budget - context.gp) reason = 'gun-points';
  else if (
    part.classCost &&
    (part.lower ? context.classId > part.classCost : context.classId < part.classCost)
  )
    reason = part.lower ? 'maximum-class' : 'minimum-class';
  return {
    locked:
      context.avatar && !partUnlocked(part.id, context.level, context.unlockedParts, part.tier),
    affordable: reason === null,
    reason,
  };
}

/** Orders unlocked rows first, then numeric cost and the four-digit object ID. */
export function orderedPalette(parts: readonly PartDefinition[], context: PaletteContext) {
  return [...parts].sort(
    (a, b) =>
      Number(paletteState(a, context).locked) - Number(paletteState(b, context).locked) ||
      a.gp - b.gp ||
      a.id - b.id,
  );
}

export function affordabilityHint(
  part: PartDefinition,
  reason: AffordabilityReason,
  tier: number = 1,
) {
  switch (reason) {
    case 'complexity':
      return `Exceeds maximum complexity (${buildPointsCap(tier)} BP).`;
    case 'gun-points':
      return 'Not enough Gun Points.';
    case 'minimum-class':
      return `Requires Tier ${part.classCost} or higher.`;
    case 'maximum-class':
      return `Requires Tier ${part.classCost} or lower.`;
    default:
      return '';
  }
}
