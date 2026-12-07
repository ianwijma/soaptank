import { expect, test } from 'bun:test';
import {
  applyRowAction,
  dropRows,
  dropSlot,
  matchingRows,
  placedRowViews,
  rowMenuItems,
  rowSelection,
  rowsInFront,
  selectedRowKeys,
} from '../src/game/core/editor-placed';
import type { TankPart } from '../src/game/core/types';
import { emptySelection } from '../src/game/simulation/editor-selection';

const part = (key: string, over: Partial<TankPart> = {}): TankPart => ({
  key,
  type: 1001,
  x: 10,
  y: 10,
  twin: '',
  radius: 10,
  scale: 1,
  rotation: 0,
  ...over,
});
const keys = (parts: TankPart[]) => parts.map((p) => p.key).join(' ');
/** Back to front: a, the pair p/q (a cannon), c, d. */
const tank = () => [
  part('a'),
  part('p', { type: 4001, x: 12.35, y: -30, twin: 'q' }),
  part('q', { type: 4001, x: 12.35, y: 30, twin: 'p' }),
  part('c'),
  part('d'),
];
const none = new Set<string>();

test('the list shows the front first, one row per group, with its name, counts and mirror copies', () => {
  const rows = placedRowViews(tank(), emptySelection(), none);
  expect(rows.map((r) => r.key)).toEqual(['d', 'c', 'p', 'a']);
  const pair = rows[2];
  expect([pair.name, pair.x, pair.y, pair.copies]).toEqual(['Basic Cannon', 1235, -3000, 1]);
  expect(rows[0].copies).toBe(0);
  expect(rows.some((r) => r.selected || r.invalid)).toBe(false);
});

test('a row is selected when any member is, and invalid when any member is', () => {
  const parts = tank(),
    rows = placedRowViews(parts, rowSelection(parts, emptySelection(), 'p', 'one'), new Set(['q']));
  expect(rows.map((r) => r.selected)).toEqual([false, false, true, false]);
  expect(rows.map((r) => r.invalid)).toEqual([false, false, true, false]);
});

test('a plain click selects the whole group with the row part leading', () => {
  const parts = tank(),
    selection = rowSelection(parts, emptySelection(), 'p', 'one');
  expect(selection.keys).toEqual(['p', 'q']);
  expect(selection.ghosts).toEqual(['q']);
  expect(selectedRowKeys(parts, selection)).toEqual(['p']);
  expect(rowSelection(parts, selection, 'a', 'one').keys).toEqual(['a']);
});

test('ctrl adds and removes rows; shift takes the rows between', () => {
  const parts = tank();
  let selection = rowSelection(parts, emptySelection(), 'd', 'one');
  selection = rowSelection(parts, selection, 'a', 'toggle');
  expect(selectedRowKeys(parts, selection)).toEqual(['d', 'a']);
  selection = rowSelection(parts, selection, 'p', 'toggle');
  expect(selectedRowKeys(parts, selection)).toEqual(['d', 'a', 'p']);
  selection = rowSelection(parts, selection, 'a', 'toggle');
  expect(selectedRowKeys(parts, selection)).toEqual(['d', 'p']);
  // d to a covers all four rows, the clicked one leads.
  const range = rowSelection(
    parts,
    rowSelection(parts, emptySelection(), 'd', 'one'),
    'a',
    'range',
    'd',
  );
  expect(selectedRowKeys(parts, range)).toEqual(['a', 'd', 'c', 'p']);
  // Backwards works too, and without a starting row it is a plain click.
  expect(
    selectedRowKeys(parts, rowSelection(parts, emptySelection(), 'c', 'range', 'a')).sort(),
  ).toEqual(['a', 'c', 'p']);
  expect(rowSelection(parts, emptySelection(), 'c', 'range').keys).toEqual(['c']);
  expect(rowSelection(parts, selection, 'nope', 'one')).toBe(selection);
});

test('a shift range takes only the rows the list shows', () => {
  const parts = tank(),
    // A search hides the pair row between d and a.
    visible = ['d', 'c', 'a'],
    start = rowSelection(parts, emptySelection(), 'd', 'one'),
    range = rowSelection(parts, start, 'a', 'range', 'd', visible);
  expect(selectedRowKeys(parts, range).sort()).toEqual(['a', 'c', 'd']);
  expect(range.keys).not.toContain('p');
});

test('the search keeps the rows whose name holds every word', () => {
  const rows = placedRowViews(tank(), emptySelection(), none);
  expect(matchingRows(rows, '  ').length).toBe(4);
  expect(matchingRows(rows, 'cannon').map((r) => r.key)).toEqual(['p']);
  expect(matchingRows(rows, 'BASIC can').map((r) => r.key)).toEqual(['p']);
  expect(matchingRows(rows, 'cannon bubble')).toEqual([]);
});

test('the menu has the five items of decision 36 and counts the rows to delete', () => {
  expect(rowMenuItems(1).map((i) => i.label)).toEqual([
    'Send to top',
    'Send to bottom',
    'Move up one',
    'Move down one',
    'Delete',
  ]);
  expect(rowMenuItems(3)[4].label).toBe('Delete 3 parts');
});

test('each menu item moves the rows and keeps a group together; a no-op gives the same parts', () => {
  const parts = tank();
  expect(keys(applyRowAction(parts, 'top', ['a']))).toBe('p q c d a');
  expect(keys(applyRowAction(parts, 'bottom', ['d', 'c']))).toBe('c d a p q');
  expect(keys(applyRowAction(parts, 'up', ['q']))).toBe('a c p q d');
  expect(keys(applyRowAction(parts, 'down', ['c']))).toBe('a c p q d');
  expect(applyRowAction(parts, 'top', ['d'])).toBe(parts);
  expect(applyRowAction(parts, 'bottom', ['a'])).toBe(parts);
  expect(applyRowAction(parts, 'up', ['d'])).toBe(parts);
  expect(applyRowAction(parts, 'down', ['a'])).toBe(parts);
});

test('delete takes every member of each row', () => {
  const parts = tank();
  expect(keys(applyRowAction(parts, 'delete', ['p']))).toBe('a c d');
  expect(keys(applyRowAction(parts, 'delete', ['p', 'a', 'd']))).toBe('c');
});

test('a drop slot counts the rows that stay and follows the half under the pointer', () => {
  const dragged = new Set([1]);
  // Rows 0 2 3 stay. Over row 0: top half is slot 0, lower half slot 1.
  expect(dropSlot(dragged, 0, false)).toBe(0);
  expect(dropSlot(dragged, 0, true)).toBe(1);
  // Over the dragged row itself: no change either way.
  expect(dropSlot(dragged, 1, false)).toBe(1);
  expect(dropSlot(dragged, 1, true)).toBe(1);
  expect(dropSlot(dragged, 3, true)).toBe(3);
  expect(dropSlot(new Set(), 2, false)).toBe(2);
});

test('dropping rows at a slot reorders them, groups stay together', () => {
  const parts = tank();
  // d is dragged to the back (past the end).
  expect(keys(dropRows(parts, ['d'], 3))).toBe('d a p q c');
  // a dragged to the front.
  expect(keys(dropRows(parts, ['a'], 0))).toBe('p q c d a');
  // Dropped where it already is: untouched.
  expect(dropRows(parts, ['c'], 1)).toBe(parts);
});

test('the rows scrolled out of sight in front are counted from the scroll', () => {
  expect(rowsInFront(0, 44)).toBe(0);
  expect(rowsInFront(43, 44)).toBe(1);
  expect(rowsInFront(44 * 3, 44)).toBe(3);
});
