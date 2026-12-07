// What the new editor's "Placed" tab lists (plan, workstream E, row E15): the parts on the tank,
// front first, one row per mirror group (decision 34), and what a click, a drop or a menu item does
// to the selection and the draw order. Pure data, no browser.

import { partById } from '../data/catalog';
import { groupAnchor, groupKeys } from '../simulation/editor-mirror';
import {
  moveDown,
  moveToBack,
  moveToFront,
  moveToIndex,
  moveUp,
  placedRows,
} from '../simulation/editor-order';
import { removeParts, type PartSelection } from '../simulation/editor-selection';
import { selectionLeaders, wholeGroups } from '../simulation/editor-selection-summary';
import { toCounts } from '../simulation/editor-transform';
import type { TankPart } from './types';

/** One row of the list. X and Y are the counts of the member drawn first (hundredths). */
export interface PlacedRowView {
  /** The member drawn first: the key the row stands for. */
  key: string;
  type: number;
  name: string;
  x: number;
  y: number;
  /** Mirror copies the row stands for besides the part itself. */
  copies: number;
  selected: boolean;
  /** Some member fails its placement. */
  invalid: boolean;
}

/** The rows, front first, as the list shows them. */
export function placedRowViews(
  parts: readonly TankPart[],
  selection: PartSelection,
  invalid: ReadonlySet<string>,
): PlacedRowView[] {
  const list = [...parts],
    chosen = new Set(selection.keys);
  return placedRows(list).map((row) => {
    const part = list.find((p) => p.key === row.key)!;
    return {
      key: row.key,
      type: part.type,
      name: partById(part.type)?.name ?? `Part ${part.type}`,
      x: toCounts(part.x),
      y: toCounts(part.y),
      copies: row.keys.length - 1,
      selected: row.keys.some((k) => chosen.has(k)),
      invalid: row.keys.some((k) => invalid.has(k)),
    };
  });
}

/** The row keys of the selection, in the order the rows were chosen. */
export function selectedRowKeys(parts: readonly TankPart[], selection: PartSelection): string[] {
  const list = [...parts];
  return selectionLeaders(list, selection).map((key) => groupAnchor(list, key));
}

/** The rows whose part name holds the search words (all of them, in any order); all when empty. */
export function matchingRows(rows: readonly PlacedRowView[], query: string): PlacedRowView[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return words.length
    ? rows.filter((row) => words.every((word) => row.name.toLowerCase().includes(word)))
    : [...rows];
}

export type RowClick = 'one' | 'toggle' | 'range';

/**
 * The selection after a click on a row (front-first `rows`): a plain click selects that row alone,
 * Ctrl or Meta adds or removes it, and Shift takes every row from `from` (the row clicked last) to
 * it. Every selected row is a whole mirror group; the row's own part leads. `visible` holds the
 * row keys the list shows (a search hides the others): a Shift range takes only those.
 */
export function rowSelection(
  parts: readonly TankPart[],
  current: PartSelection,
  key: string,
  how: RowClick,
  from?: string,
  visible?: readonly string[],
): PartSelection {
  const list = [...parts],
    rows = placedRows(list),
    at = rows.findIndex((row) => row.key === key);
  if (at < 0) return current;
  const chosen = selectedRowKeys(list, current);
  if (how === 'toggle')
    return wholeGroups(
      list,
      chosen.includes(key) ? chosen.filter((k) => k !== key) : [...chosen, key],
    );
  const start = rows.findIndex((row) => row.key === from);
  if (how === 'range' && start >= 0) {
    const [low, high] = start < at ? [start, at] : [at, start],
      span = rows
        .slice(low, high + 1)
        .map((row) => row.key)
        .filter((k) => !visible || visible.includes(k));
    // The row clicked leads, as it does on the canvas.
    return wholeGroups(list, [key, ...span.filter((k) => k !== key)]);
  }
  return wholeGroups(list, [key]);
}

/** What the five menu items do. */
export type RowAction = 'top' | 'bottom' | 'up' | 'down' | 'delete';

/** The menu's items, in order, for `count` selected rows (decision 36). */
export const rowMenuItems = (count: number): { action: RowAction; label: string }[] => [
  { action: 'top', label: 'Send to top' },
  { action: 'bottom', label: 'Send to bottom' },
  { action: 'up', label: 'Move up one' },
  { action: 'down', label: 'Move down one' },
  { action: 'delete', label: count > 1 ? `Delete ${count} parts` : 'Delete' },
];

/**
 * The parts after a menu item on the rows `keys`. A move that changes nothing (a row already at
 * the end it is sent to) gives the same array back; deleting takes every member of a row.
 */
export function applyRowAction(
  parts: TankPart[],
  action: RowAction,
  keys: readonly string[],
): TankPart[] {
  const rows = [...keys];
  switch (action) {
    case 'top':
      return moveToFront(parts, rows);
    case 'bottom':
      return moveToBack(parts, rows);
    case 'up':
      return moveUp(parts, rows);
    case 'down':
      return moveDown(parts, rows);
    case 'delete':
      return removeParts(
        parts,
        rows.flatMap((key) => groupKeys(parts, key)),
      );
  }
}

/**
 * Where a drop lands: the slot in the front-first list of the rows that stay (the dragged rows
 * lifted out), which is the index `moveToIndex` takes. `over` is the row index under the pointer
 * in the full list and `lower` says the pointer is in its lower half.
 */
export function dropSlot(dragged: ReadonlySet<number>, over: number, lower: boolean): number {
  let slot = 0;
  for (let i = 0; i < over; i++) if (!dragged.has(i)) slot++;
  return lower && !dragged.has(over) ? slot + 1 : slot;
}

/** Drops the rows `keys` at `slot` (see `dropSlot`). */
export const dropRows = (parts: TankPart[], keys: readonly string[], slot: number) =>
  moveToIndex(parts, [...keys], slot);

/** How many rows lie wholly above the first visible one (nearer the front). */
export const rowsInFront = (scrollTop: number, rowHeight: number) =>
  Math.max(0, Math.floor((scrollTop + 1) / rowHeight));
