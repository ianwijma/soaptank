// What the new editor's "Available" tab lists (plan, workstream E, row E11): the parts a build may
// use, by category, with what each costs and why one cannot be placed. Pure data, no browser.

import { PARTS } from '../data/catalog';
import {
  paletteState,
  orderedPalette,
  type AffordabilityReason,
  type PaletteContext,
} from '../simulation/editor-palette';
import { buildPointsCap } from './tiers';
import type { PartDefinition } from './types';

/** What a dragged card carries, so the canvas knows a part is being dropped on it. */
export const PART_DRAG_TYPE = 'application/x-soaptank-part';

export interface PartCategory {
  /** The thousands of the part ids in it (1 = 1001..1999). */
  id: number;
  label: string;
}

/** The game's own category names (decision 44; "Weapons" is the enemy's primary weapon tab). */
const LABELS: Record<number, string> = {
  1: 'Body',
  2: 'Primary',
  3: 'Secondary',
  4: 'Weapons',
  5: 'Passive',
  6: 'Behavior',
};

/** The tabs the old creator shows a player tank (Body, Primary, Secondary, Passive) or an enemy's. */
export function availableCategories(avatar: boolean): PartCategory[] {
  return (avatar ? [1, 2, 3, 5] : [1, 4, 6]).map((id) => ({ id, label: LABELS[id] }));
}

export const categoryOf = (part: Pick<PartDefinition, 'id'>) => Math.floor(part.id / 1000);

/** What a card needs: the part, and what the tab says about placing it. */
export interface AvailableCard {
  id: number;
  name: string;
  gp: number;
  bp: number;
  /** The part is not unlocked yet. */
  locked: boolean;
  /** It can be placed now. */
  placeable: boolean;
  /** Why not, in a few words ('' when it can be placed). */
  note: string;
}

/** A few words for why a part cannot be placed, in the editor's own wording (Tier, not class). */
export function placementNote(
  part: PartDefinition,
  state: { locked: boolean; reason: AffordabilityReason },
  context: Pick<PaletteContext, 'budget' | 'gp' | 'bp'> & Partial<Pick<PaletteContext, 'classId'>>,
): string {
  if (state.locked) return `unlocks at level ${part.tier}`;
  switch (state.reason) {
    case 'gun-points':
      return `needs ${Math.max(1, part.gp - (context.budget - context.gp))} more GP`;
    case 'complexity':
      return `${context.bp + part.bp - buildPointsCap(context.classId ?? 1)} BP over the limit`;
    case 'minimum-class':
      return `needs Tier ${part.classCost} or more`;
    case 'maximum-class':
      return `needs Tier ${part.classCost} or less`;
    default:
      return '';
  }
}

/** The parts of one category the build can see, unlocked and affordable first, narrowed by a search. */
export function availableCards(
  category: number,
  query: string,
  context: PaletteContext,
): AvailableCard[] {
  const words = query.trim().toLowerCase();
  const inCategory = PARTS.filter(
    (part) =>
      categoryOf(part) === category &&
      (!words ||
        [part.name, part.shortName, part.pluralName].some((text) =>
          text.toLowerCase().includes(words),
        )),
  );
  return orderedPalette(inCategory, context).map((part) => {
    const state = paletteState(part, context);
    return {
      id: part.id,
      name: part.name,
      gp: part.gp,
      bp: part.bp,
      locked: state.locked,
      placeable: !state.locked && state.affordable,
      note: placementNote(part, state, context),
    };
  });
}

/** "22 of 29 unlocked": the parts of the tabs shown, and how many of them are unlocked. */
export function unlockedCount(context: PaletteContext): { unlocked: number; total: number } {
  const shown = new Set(availableCategories(context.avatar).map((c) => c.id));
  const parts = PARTS.filter((part) => shown.has(categoryOf(part)));
  return {
    unlocked: parts.filter((part) => !paletteState(part, context).locked).length,
    total: parts.length,
  };
}

/** The costs of a card as the card prints them: "2 GP · 3 BP". */
export const costText = (part: { gp: number; bp: number }) => `${part.gp} GP · ${part.bp} BP`;
