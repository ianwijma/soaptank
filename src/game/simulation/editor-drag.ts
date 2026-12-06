import type { TankPart, Vec } from '../core/types';
import { displayPixel } from '../core/display-values';
import { type PartSelection, removeParts, unlinkSelection } from './editor-selection';
import {
  type MirrorMode,
  alignRotations,
  completeGroup,
  sameSpot,
  groupKeys,
  mirrorMode,
  modeAxes,
  roundPosition,
} from './editor-mirror';

type Axis = 'x' | 'y';
/** Snap state of one mirror line: the line y = 0 (axis `y`) or x = 0 (axis `x`). */
interface AxisDrag {
  onSide: Map<string, boolean>;
  reference: string | undefined;
  referenceAt: number;
  snapOffset: number;
  locked: boolean;
}

/** Transient selection drag state. */
export interface SelectionDrag {
  parts: TankPart[];
  selection: PartSelection;
  cursor: Vec;
  /** The old flag: any mirror at all. */
  symmetric: boolean;
  /** The mirror lines of the drag. Selected groups must have this mode. */
  mode: MirrorMode;
  /** Round new positions to hundredths (a mode was passed) or twentieths (the old flag). */
  hundredths: boolean;
  /** The line y = 0. */
  onSide: Map<string, boolean>;
  reference: string | undefined;
  referenceY: number;
  snapOffsetY: number;
  locked: boolean;
  /** The line x = 0, used only when the mode has it. */
  sideX: AxisDrag;
  nextTwin: number;
}
const axisOf = (before: SelectionDrag, axis: Axis): AxisDrag =>
  axis === 'x'
    ? before.sideX
    : {
        onSide: before.onSide,
        reference: before.reference,
        referenceAt: before.referenceY,
        snapOffset: before.snapOffsetY,
        locked: before.locked,
      };

function beginAxis(
  chosen: TankPart[],
  axis: Axis,
  cursor: Vec,
  firstMove: Vec,
  locked: boolean,
): AxisDrag {
  const onSide = new Map(chosen.map((p) => [p.key, p[axis] >= 0 === cursor[axis] >= 0]));
  const reference = chosen.find((p) => onSide.get(p.key)) ?? chosen[0];
  return {
    onSide,
    reference: reference?.key,
    referenceAt: reference?.[axis] ?? 0,
    snapOffset: firstMove[axis] - (reference?.[axis] ?? 0),
    locked,
  };
}

/**
 * `symmetric` is the old flag (true is the top-bottom mirror) or the mode of the selected groups.
 * `locked` carries the snap of the line y = 0 from an earlier drag, as before.
 */
export function beginSelectionDrag(
  parts: TankPart[],
  selection: PartSelection,
  cursor: Vec,
  symmetric: MirrorMode | boolean,
  locked = false,
  firstMove = cursor,
): SelectionDrag {
  const mode = mirrorMode(symmetric);
  const chosen = selection.keys
    .map((key) => parts.find((p) => p.key === key))
    .filter((p) => p !== undefined);
  const y = beginAxis(chosen, 'y', cursor, firstMove, locked);
  return {
    parts,
    selection,
    cursor,
    symmetric: mode !== 'off',
    mode,
    hundredths: typeof symmetric !== 'boolean',
    onSide: y.onSide,
    reference: y.reference,
    referenceY: y.referenceAt,
    snapOffsetY: y.snapOffset,
    locked,
    sideX: beginAxis(chosen, 'x', cursor, firstMove, false),
    nextTwin: 1,
  };
}

/** One mirror line for one mouse move: the part that is nearest to it holds the snap. */
function stepAxis(
  parts: TankPart[],
  selection: PartSelection,
  before: AxisDrag,
  axis: Axis,
  cursor: Vec,
  previous: Vec,
  active: boolean,
) {
  const reference = parts.find((p) => p.key === before.reference)?.[axis] ?? before.referenceAt;
  let delta = cursor[axis] - previous[axis],
    locked = before.locked,
    changed = false;
  let nearest: TankPart | undefined,
    distance = 0.5;
  if (active) {
    for (const key of selection.keys) {
      const p = parts.find((p) => p.key === key);
      if (p && Math.abs(p[axis]) <= 3 && Math.abs(p[axis]) <= distance) {
        distance = Math.abs(p[axis]);
        nearest = p;
      }
    }
    if (nearest) {
      if (!locked) {
        // This assignment is positive too.
        delta = nearest[axis];
        locked = true;
        changed = true;
      } else if (Math.abs(cursor[axis] - reference - before.snapOffset) > distance) {
        delta = cursor[axis] - before.snapOffset - reference;
        locked = false;
        changed = true;
      } else delta = 0;
    }
  }
  return { delta, locked, changed, reference };
}

/** Advance one mouse-move event, preserving the pre-move snap test. */
export function advanceSelectionDrag(before: SelectionDrag, cursor: Vec): SelectionDrag {
  let parts = before.parts,
    selection = before.selection;
  const round = before.hundredths ? roundPosition : displayPixel;
  const axes = modeAxes(before.mode);
  const steps = {
    x: stepAxis(
      parts,
      selection,
      axisOf(before, 'x'),
      'x',
      cursor,
      before.cursor,
      axes.includes('x'),
    ),
    y: stepAxis(
      parts,
      selection,
      axisOf(before, 'y'),
      'y',
      cursor,
      before.cursor,
      axes.includes('y'),
    ),
  };
  // With no mirror the selection leaves its groups; with a mirror line that is not part of the
  // mode (a left-right drag has no line y = 0), nothing snaps there.
  if (before.mode === 'off') parts = unlinkSelection(parts, selection);
  const onSide = new Map(before.onSide),
    onSideX = new Map(before.sideX.onSide);
  parts = parts.map((p) => {
    if (!selection.keys.includes(p.key)) return p;
    const dx = steps.x.delta * (axes.includes('x') && !onSideX.get(p.key) ? -1 : 1),
      dy = steps.y.delta * (axes.includes('y') && !onSide.get(p.key) ? -1 : 1);
    return { ...p, x: round(p.x + dx), y: round(p.y + dy) };
  });
  let nextTwin = before.nextTwin;
  for (const axis of axes) {
    const { changed, locked } = steps[axis];
    if (changed && locked) {
      // Twin merge: members of one group that are exactly on top of each other become one.
      for (const key of selection.keys) {
        const p = parts.find((p) => p.key === key);
        if (!p || p[axis] !== 0) continue;
        const twin = groupKeys(parts, key)
          .filter((k) => k !== key && selection.keys.includes(k))
          .map((k) => parts.find((other) => other.key === k))
          .find((other) => other && other[axis] === 0 && (axes.length === 1 || sameSpot(other, p)));
        if (!twin) continue;
        const removed =
          selection.ghosts.includes(p.key) && !selection.ghosts.includes(twin.key)
            ? p.key
            : twin.key;
        const kept = removed === p.key ? twin.key : p.key;
        parts = removeParts(parts, [removed]);
        // The survivor's copies turn the way its own mirror images do, whichever twin went.
        const anchor = groupKeys(parts, kept).find((k) => !selection.ghosts.includes(k)) ?? kept;
        parts = alignRotations(parts, anchor);
        selection = {
          keys: selection.keys.filter((k) => k !== removed),
          ghosts: selection.ghosts.filter((k) => k !== removed),
        };
        onSide.delete(removed);
        onSideX.delete(removed);
      }
    } else if (changed && !locked) {
      // Split: a part that has just left the line gets the copies its mode needs.
      const candidates = selection.keys.filter(
        (key) => before.parts.find((p) => p.key === key)?.[axis] === 0,
      );
      for (const key of candidates) {
        const index = parts.findIndex((p) => p.key === key),
          p = parts[index];
        if (!p) continue;
        const completed = completeGroup(
          parts,
          key,
          before.mode,
          (base) => {
            let twinKey: string;
            do {
              twinKey = `${base}-twin-${nextTwin++}`;
            } while (parts.some((p) => p.key === twinKey));
            return twinKey;
          },
          round,
        );
        parts = completed.parts;
        for (const twinKey of completed.added) {
          selection = {
            keys: [...selection.keys, twinKey],
            ghosts: [...selection.ghosts, twinKey],
          };
          // A copy that flips a line sits on the other side of it, and so moves the other way.
          const twin = parts.find((t) => t.key === twinKey);
          const side = (side: Map<string, boolean>, line: Axis) =>
            (side.get(key) ?? true) === (!twin || twin[line] === p[line]);
          onSide.set(twinKey, side(onSide, 'y'));
          onSideX.set(twinKey, side(onSideX, 'x'));
        }
      }
    }
  }
  const y = steps.y,
    x = steps.x;
  return {
    ...before,
    parts,
    selection,
    onSide,
    cursor,
    referenceY: y.reference,
    locked: y.locked,
    sideX: { ...before.sideX, onSide: onSideX, referenceAt: x.reference, locked: x.locked },
    nextTwin,
  };
}
