import { expect, test } from 'bun:test';
import type { TankPart } from '../src/game/core/types';
import { placementGroup, setGroupMode } from '../src/game/simulation/editor-mirror';
import {
  moveDown,
  moveToBack,
  moveToFront,
  moveToIndex,
  moveUp,
  normalizeGroups,
  placedRows,
} from '../src/game/simulation/editor-order';

const part = (key: string, twin = ''): TankPart => ({
  key,
  type: 1001,
  x: 10,
  y: 10,
  twin,
  radius: 10,
  scale: 1,
  rotation: 0,
});
const keys = (parts: TankPart[]) => parts.map((p) => p.key).join(' ');
/** Singles a b c d e, back to front. */
const singles = () => ['a', 'b', 'c', 'd', 'e'].map((k) => part(k));
/** a, the pair p/q, c, the pair r/s, e: back to front. */
const grouped = () => [
  part('a'),
  part('p', 'q'),
  part('q', 'p'),
  part('c'),
  part('r', 's'),
  part('s', 'r'),
  part('e'),
];

test('rows list the front first, one row per mirror group', () => {
  expect(placedRows(singles()).map((r) => r.key)).toEqual(['e', 'd', 'c', 'b', 'a']);
  expect(placedRows(grouped())).toEqual([
    { key: 'e', keys: ['e'] },
    { key: 'r', keys: ['r', 's'] },
    { key: 'c', keys: ['c'] },
    { key: 'p', keys: ['p', 'q'] },
    { key: 'a', keys: ['a'] },
  ]);
  expect(placedRows([])).toEqual([]);
});

test('to front and to back keep the relative order of several selected parts', () => {
  expect(keys(moveToFront(singles(), ['b', 'd']))).toBe('a c e b d');
  expect(keys(moveToBack(singles(), ['b', 'd']))).toBe('b d a c e');
  // The click order of the selection does not matter, only the order of the parts.
  expect(keys(moveToFront(singles(), ['d', 'b']))).toBe('a c e b d');
  expect(keys(moveToBack(singles(), ['d', 'b']))).toBe('b d a c e');
});

test('up one and down one move each selected part one place', () => {
  expect(keys(moveUp(singles(), ['b']))).toBe('a c b d e');
  expect(keys(moveDown(singles(), ['d']))).toBe('a b d c e');
  expect(keys(moveUp(singles(), ['a', 'c']))).toBe('b a d c e');
  expect(keys(moveDown(singles(), ['b', 'd']))).toBe('b a d c e');
});

test('up one at the front and down one at the back change nothing', () => {
  const parts = singles();
  expect(moveUp(parts, ['e'])).toBe(parts);
  expect(moveDown(parts, ['a'])).toBe(parts);
  // A selected block at the front stays; the part below it does not jump over it.
  expect(moveUp(parts, ['d', 'e'])).toBe(parts);
  expect(moveDown(parts, ['a', 'b'])).toBe(parts);
  expect(moveToFront(parts, ['e'])).toBe(parts);
  expect(moveToBack(parts, ['a'])).toBe(parts);
});

test('a selected block with a gap moves as far as it can, rows keep their order', () => {
  // The block d e is at the front; b below it still moves up one.
  expect(keys(moveUp(singles(), ['b', 'd', 'e']))).toBe('a c b d e');
  expect(keys(moveUp(singles(), ['c', 'd']))).toBe('a b e c d');
  expect(keys(moveDown(singles(), ['b', 'c']))).toBe('b c a d e');
});

test('move to index drops the selection as one block at a list position', () => {
  // Index 0 is the front of the list. The index counts the rows that stay.
  expect(keys(moveToIndex(singles(), ['a'], 0))).toBe('b c d e a');
  expect(keys(moveToIndex(singles(), ['e'], 4))).toBe('e a b c d');
  expect(keys(moveToIndex(singles(), ['e'], 2))).toBe('a b e c d');
  expect(keys(moveToIndex(singles(), ['b', 'd'], 1))).toBe('a c b d e');
  expect(keys(moveToIndex(singles(), ['a', 'c'], 0))).toBe('b d e a c');
  // Out of range or not a number: the front or the back, never a hole.
  expect(keys(moveToIndex(singles(), ['a'], -3))).toBe('b c d e a');
  expect(keys(moveToIndex(singles(), ['e'], 99))).toBe('e a b c d');
  expect(keys(moveToIndex(singles(), ['a'], Number.NaN))).toBe('b c d e a');
  expect(keys(moveToIndex(singles(), ['e'], Infinity))).toBe('e a b c d');
  expect(keys(moveToIndex(singles(), ['a'], -Infinity))).toBe('b c d e a');
  const parts = singles();
  expect(moveToIndex(parts, ['c'], 2)).toBe(parts);
});

test('every move acts on whole groups, from any member, and keeps them next to each other', () => {
  expect(keys(moveToFront(grouped(), ['q']))).toBe('a c r s e p q');
  expect(keys(moveToBack(grouped(), ['s']))).toBe('r s a p q c e');
  expect(keys(moveUp(grouped(), ['p']))).toBe('a c p q r s e');
  expect(keys(moveDown(grouped(), ['r']))).toBe('a p q r s c e');
  expect(keys(moveDown(grouped(), ['c']))).toBe('a c p q r s e');
  expect(keys(moveToIndex(grouped(), ['p', 'r'], 1))).toBe('a c p q r s e');
  expect(keys(moveToIndex(grouped(), ['p', 'r'], 0))).toBe('a c e p q r s');
});

test('group moves keep the members in their own order and leave the parts untouched', () => {
  const parts = grouped();
  const moved = moveToFront(parts, ['p']);
  expect(moved.map((p) => [p.key, p.twin])).toEqual([
    ['a', ''],
    ['c', ''],
    ['r', 's'],
    ['s', 'r'],
    ['e', ''],
    ['p', 'q'],
    ['q', 'p'],
  ]);
  expect(moved.every((p) => parts.includes(p))).toBe(true);
});

test('a four-way group is one row and moves as one', () => {
  const group = placementGroup(part('f'), 'four-way', undefined);
  const parts = [part('a'), ...group, part('z')];
  expect(placedRows(parts).map((r) => r.keys.length)).toEqual([1, group.length, 1]);
  const moved = moveToFront(parts, [group[2].key]);
  expect(keys(moved)).toBe(['a', 'z', ...group.map((p) => p.key)].join(' '));
  expect(keys(moveDown(moved, [group[0].key]))).toBe(
    ['a', ...group.map((p) => p.key), 'z'].join(' '),
  );
});

test('members that are apart are gathered at the first member, by every move', () => {
  // The finding on E4: [A, unrelated, B] turned four-way left the unrelated part between them.
  const apart = [part('a', 'b'), part('x'), part('b', 'a'), part('y')];
  expect(keys(normalizeGroups(apart))).toBe('a b x y');
  expect(placedRows(apart).map((r) => r.keys.join('+'))).toEqual(['y', 'x', 'a+b']);
  expect(keys(moveToFront(apart, ['x']))).toBe('a b y x');
  expect(keys(moveDown(apart, ['x']))).toBe('x a b y');
  // A blocked move changes nothing, not even the gathering: the draw order stays as it is.
  expect(moveUp(apart, ['y'])).toBe(apart);
  expect(moveDown(apart, ['a'])).toBe(apart);
  expect(moveToFront(apart, ['y'])).toBe(apart);
  expect(moveToBack(apart, ['b'])).toBe(apart);
  expect(moveToIndex(apart, ['y'], 0)).toBe(apart);
  // Already together: the same array comes back.
  const together = [part('a', 'b'), part('b', 'a'), part('x')];
  expect(normalizeGroups(together)).toBe(together);
});

test('a group made by the mirror rules, then reordered, stays one row', () => {
  const base = [part('a'), part('m'), part('z')];
  const mirrored = setGroupMode(base, ['m'], 'four-way');
  expect(placedRows(mirrored).length).toBe(3);
  const gathered = normalizeGroups(mirrored);
  expect(placedRows(gathered).map((r) => r.keys.length)).toEqual([1, 4, 1]);
  const moved = moveToBack(gathered, ['m']);
  expect(moved.slice(0, 4).map((p) => p.key)).toEqual(placedRows(gathered)[1].keys);
});

test('unknown keys and an empty selection change nothing', () => {
  const parts = grouped();
  for (const move of [moveToFront, moveToBack, moveUp, moveDown]) {
    expect(move(parts, [])).toBe(parts);
    expect(move(parts, ['nope'])).toBe(parts);
  }
  expect(moveToIndex(parts, [], 2)).toBe(parts);
  expect(moveToFront([], ['a'])).toEqual([]);
});

test('a broken chain of twin keys is a row of one part', () => {
  const parts = [part('a', 'ghost'), part('b'), part('c', 'a')];
  expect(placedRows(parts).map((r) => r.keys.length)).toEqual([1, 1, 1]);
  expect(keys(moveToFront(parts, ['a']))).toBe('b c a');
});
