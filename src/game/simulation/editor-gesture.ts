import type { TankPart, Vec } from '../core/types';
import { groupKeys } from './editor-mirror';
import { advanceSelectionDrag, beginSelectionDrag, type SelectionDrag } from './editor-drag';
import {
  type PartSelection,
  addSelection,
  emptySelection,
  marqueeSelection,
} from './editor-selection';
import { selectionLeaders, selectionMirrorMode } from './editor-selection-summary';
import { nudgeParts } from './editor-transform';

/**
 * What one press on the editor canvas does to the selection and the parts (spec row E13): a press
 * on a part selects its whole mirror group and a drag moves the selection; a press on empty space
 * pans the view (and clears the selection if it was only a click); Ctrl, Shift or Meta adds to
 * the selection (a press on a part toggles its group, a drag from empty space is a marquee).
 * Pure: the canvas supplies the points (tank space) and the hit tests, and tells whether the
 * pointer has moved far enough to count as a drag.
 */

export type Press =
  /** Nothing follows from this press. */
  | { kind: 'none' }
  /** Empty space: the view pans, and a plain click clears the selection. */
  | { kind: 'pan' }
  /** A marquee from `from`, added to the selection held when it began. */
  | { kind: 'marquee'; from: Vec }
  /** A press on a part: a drag moves the selection. */
  | {
      kind: 'part';
      key: string;
      /**
       * A click without a drag selects this group alone, led by this part: the press was on one of
       * several selected groups, or on a faded copy.
       */
      collapse: boolean;
      at: Vec;
      /** The mirror drag of the selection, once it has begun. */
      drag?: SelectionDrag;
      /** Groups of different mirror modes move together without the snap: where they began. */
      base?: TankPart[];
    };

/** Every group the key is in, in or out of the selection: the whole group goes in or out. */
const inSelection = (selection: PartSelection, parts: TankPart[], key: string) =>
  groupKeys(parts, key).some((k) => selection.keys.includes(k));

/** The selection with the group of `key` led by `key`, the rest of the selection as it was. */
function leadGroup(parts: TankPart[], selection: PartSelection, key: string): PartSelection {
  const group = groupKeys(parts, key);
  return {
    keys: [...selection.keys.filter((k) => !group.includes(k)), ...group],
    ghosts: [...selection.ghosts.filter((k) => !group.includes(k)), ...group.slice(1)],
  };
}

/** A press at `at`: `hit` is the part under it (the one drawn on top). */
export function pressAt(
  parts: TankPart[],
  selection: PartSelection,
  hit: string | undefined,
  modifier: boolean,
  at: Vec,
): { press: Press; selection: PartSelection } {
  if (!hit) return { press: modifier ? { kind: 'marquee', from: at } : { kind: 'pan' }, selection };
  const selected = inSelection(selection, parts, hit);
  if (modifier) {
    if (selected) {
      const group = groupKeys(parts, hit);
      return {
        press: { kind: 'none' },
        selection: {
          keys: selection.keys.filter((k) => !group.includes(k)),
          ghosts: selection.ghosts.filter((k) => !group.includes(k)),
        },
      };
    }
    return {
      press: { kind: 'part', key: hit, collapse: false, at },
      selection: addSelection(parts, selection, hit, 'four-way'),
    };
  }
  if (selected) {
    // A press on a faded copy makes it the leader of its group (the drag follows the part held,
    // and the dock reads it). A click on one of several groups narrows to it.
    const lead = selection.ghosts.includes(hit);
    return {
      press: {
        kind: 'part',
        key: hit,
        collapse: selectionLeaders(parts, selection).length > 1 || lead,
        at,
      },
      selection: lead ? leadGroup(parts, selection, hit) : selection,
    };
  }
  return {
    press: { kind: 'part', key: hit, collapse: false, at },
    selection: addSelection(parts, emptySelection(), hit, 'four-way'),
  };
}

/**
 * The pointer has moved past the slop with a press on a part: the selection follows it. Groups of
 * one mirror mode move with that mode's snap to its mirror lines and merge and split of
 * `editor-drag.ts`; groups of different modes move by the same distance, without the snap.
 */
export function dragPress(
  press: Press,
  parts: TankPart[],
  selection: PartSelection,
  at: Vec,
): { press: Press; parts: TankPart[]; selection: PartSelection } | undefined {
  if (press.kind !== 'part') return undefined;
  let { drag, base } = press;
  if (!drag && !base) {
    const mode = selectionMirrorMode(parts, selection);
    if (!mode) return undefined;
    if (mode === 'mixed') base = parts;
    else drag = beginSelectionDrag(parts, selection, press.at, mode);
  }
  if (drag) {
    const next = advanceSelectionDrag(drag, at);
    return { press: { ...press, drag: next, base }, parts: next.parts, selection: next.selection };
  }
  const moved = nudgeParts(
    base!,
    selection,
    Math.round((at.x - press.at.x) * 100),
    Math.round((at.y - press.at.y) * 100),
  );
  return { press: { ...press, base }, parts: moved, selection };
}

/**
 * The pointer lifted at `at`. `moved`: it went past the slop. `commit`: parts were moved, so the
 * canvas records one undo step. `hit` tells whether a part's art covers a point (for the marquee).
 */
export function releasePress(
  press: Press,
  parts: TankPart[],
  selection: PartSelection,
  at: Vec,
  moved: boolean,
  hit: (part: TankPart, x: number, y: number) => boolean,
): { selection: PartSelection; commit: boolean } {
  switch (press.kind) {
    case 'part':
      if (press.drag || press.base) return { selection, commit: true };
      return {
        selection: press.collapse
          ? addSelection(parts, emptySelection(), press.key, 'four-way')
          : selection,
        commit: false,
      };
    case 'pan':
      return {
        selection: moved || !selection.keys.length ? selection : emptySelection(),
        commit: false,
      };
    case 'marquee': {
      if (!moved) return { selection, commit: false };
      // The marquee asks nothing of the mirror: a part inside brings its whole group.
      const found = marqueeSelection(parts, selection, press.from, at, 'four-way', hit);
      return { selection: found.keys.length ? found : selection, commit: false };
    }
    default:
      return { selection, commit: false };
  }
}
