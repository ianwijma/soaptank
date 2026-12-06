import type { TankPart } from '../core/types';
import { groupKeys } from './editor-mirror';

/**
 * Draw order of the placed parts. Array order is draw order: the array end is drawn last, so it
 * is the front, and the placed-parts list shows it first. A mirror group is one row and moves as
 * one: its members always sit next to each other, in the order they already had. Moves take any
 * member key of a row to select the whole row, keep the selected rows in their relative order,
 * and give the same array back when nothing changes.
 */

/** One list row: `key` is the member drawn first (see `groupAnchor`), `keys` all members in draw order. */
export interface PlacedRow {
  key: string;
  keys: string[];
}

/**
 * The rows from the back to the front. A group whose members are apart (for example one made
 * before the rules kept them together) sits at the place of its first member and gathers its
 * other members there.
 */
function rowsOf(parts: TankPart[]): TankPart[][] {
  const seen = new Set<string>();
  const rows: TankPart[][] = [];
  for (const part of parts) {
    if (seen.has(part.key)) continue;
    const keys = new Set(groupKeys(parts, part.key));
    const row = parts.filter((p) => keys.has(p.key) && !seen.has(p.key));
    row.forEach((p) => seen.add(p.key));
    rows.push(row);
  }
  return rows;
}

const sameOrder = (a: TankPart[], b: TankPart[]) =>
  a.length === b.length && a.every((p, i) => p === b[i]);
const flatten = (parts: TankPart[], rows: TankPart[][]) => {
  const result = rows.flat();
  return sameOrder(parts, result) ? parts : result;
};

/**
 * The result of a move. When no row changed its place the move is a no-op and the parts come
 * back untouched, even if some group is apart: a blocked move never changes the draw order.
 */
const settle = (parts: TankPart[], before: TankPart[][], after: TankPart[][]) =>
  after.every((row, i) => row === before[i]) ? parts : flatten(parts, after);

/** The list rows, front first. */
export const placedRows = (parts: TankPart[]): PlacedRow[] =>
  rowsOf(parts)
    .reverse()
    .map((row) => ({ key: row[0].key, keys: row.map((p) => p.key) }));

/** Put the members of every mirror group next to each other. Nothing else moves. */
export const normalizeGroups = (parts: TankPart[]): TankPart[] => flatten(parts, rowsOf(parts));

/** Which rows (indexes in the back-to-front rows) the keys select. */
const selectedRows = (rows: TankPart[][], keys: string[]) => {
  const chosen = new Set(keys);
  return rows.map((row) => row.some((p) => chosen.has(p.key)));
};

/** Move the selected rows to the front, in their relative order. */
export function moveToFront(parts: TankPart[], keys: string[]): TankPart[] {
  const rows = rowsOf(parts),
    picked = selectedRows(rows, keys);
  if (!picked.includes(true)) return parts;
  return settle(parts, rows, [
    ...rows.filter((_, i) => !picked[i]),
    ...rows.filter((_, i) => picked[i]),
  ]);
}

/** Move the selected rows to the back, in their relative order. */
export function moveToBack(parts: TankPart[], keys: string[]): TankPart[] {
  const rows = rowsOf(parts),
    picked = selectedRows(rows, keys);
  if (!picked.includes(true)) return parts;
  return settle(parts, rows, [
    ...rows.filter((_, i) => picked[i]),
    ...rows.filter((_, i) => !picked[i]),
  ]);
}

/**
 * Move each selected row one place toward the front. A selected row that has a selected row in
 * front of it up to the front stays, so a block at the front does not move.
 */
export function moveUp(parts: TankPart[], keys: string[]): TankPart[] {
  const before = rowsOf(parts),
    rows = [...before],
    picked = selectedRows(rows, keys);
  if (!picked.includes(true)) return parts;
  for (let i = rows.length - 2; i >= 0; i--) {
    if (!picked[i] || picked[i + 1]) continue;
    [rows[i], rows[i + 1]] = [rows[i + 1], rows[i]];
    [picked[i], picked[i + 1]] = [picked[i + 1], picked[i]];
  }
  return settle(parts, before, rows);
}

/** Move each selected row one place toward the back. A block at the back does not move. */
export function moveDown(parts: TankPart[], keys: string[]): TankPart[] {
  const before = rowsOf(parts),
    rows = [...before],
    picked = selectedRows(rows, keys);
  if (!picked.includes(true)) return parts;
  for (let i = 1; i < rows.length; i++) {
    if (!picked[i] || picked[i - 1]) continue;
    [rows[i], rows[i - 1]] = [rows[i - 1], rows[i]];
    [picked[i], picked[i - 1]] = [picked[i - 1], picked[i]];
  }
  return settle(parts, before, rows);
}

/**
 * Drop the selected rows as one block, in their relative order, at `index` of the front-first
 * list. The index counts the rows that stay (0 is the front, past the end is the back), as a
 * drag shows its drop slot with the dragged rows lifted out.
 */
export function moveToIndex(parts: TankPart[], keys: string[], index: number): TankPart[] {
  const rows = rowsOf(parts),
    picked = selectedRows(rows, keys);
  if (!picked.includes(true)) return parts;
  const moving = rows.filter((_, i) => picked[i]).reverse(),
    staying = rows.filter((_, i) => !picked[i]).reverse();
  // NaN is the front; an infinite index clamps to the back like any index past the end.
  const at = Math.max(0, Math.min(staying.length, Math.trunc(Number.isNaN(index) ? 0 : index)));
  staying.splice(at, 0, ...moving);
  return settle(parts, rows, staying.reverse());
}
