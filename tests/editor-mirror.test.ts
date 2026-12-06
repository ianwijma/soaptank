import { expect, test } from 'bun:test';
import type { TankPart } from '../src/game/core/types';
import { advanceSelectionDrag, beginSelectionDrag } from '../src/game/simulation/editor-drag';
import {
  groupAnchor,
  groupKeys,
  groupMode,
  placementGroup,
  setGroupMode,
  type MirrorMode,
} from '../src/game/simulation/editor-mirror';
import { placementParts } from '../src/game/simulation/editor-placement';
import {
  addSelection,
  emptySelection,
  removeParts,
  toggleSelection,
  unlinkPartialSelection,
  unlinkSelection,
} from '../src/game/simulation/editor-selection';

const part = (key: string, x: number, y: number, twin = '', rotation = 0): TankPart => ({
  key,
  type: 1001,
  x,
  y,
  twin,
  radius: 10,
  scale: 1.5,
  rotation,
});
const place = (mode: MirrorMode, x = 40, y = -30) =>
  placementParts(1001, 10, { x, y }, mode, 'p').map((p) => [p.key, p.x, p.y, p.rotation, p.twin]);
const four = () => placementParts(1001, 10, { x: 40, y: -30 }, 'four-way', 'p');
const twins = (parts: TankPart[]) => parts.map((p) => [p.key, p.twin]);

test('each mirror mode places one, two or four parts, as one cycle of twin keys', () => {
  expect(place('off')).toEqual([['p', 40, -30, 0, '']]);
  expect(place('top-bottom')).toEqual([
    ['p', 40, -30, 0, 'p-twin'],
    ['p-twin', 40, 30, 0, 'p'],
  ]);
  expect(place('left-right')).toEqual([
    ['p', 40, -30, 0, 'p-twin'],
    ['p-twin', -40, -30, 180, 'p'],
  ]);
  expect(place('four-way')).toEqual([
    ['p', 40, -30, 0, 'p-twin'],
    ['p-twin', 40, 30, 0, 'p-twin-2'],
    ['p-twin-2', -40, 30, 180, 'p-twin-3'],
    ['p-twin-3', -40, -30, 180, 'p'],
  ]);
});
test('copies mirror the rotation and keep the scale', () => {
  const rotated = placementParts(1001, 10, { x: 40, y: -30 }, 'four-way', 'p').map((p) => ({
    ...p,
    rotation: 70,
    scale: 2,
  }));
  const ring = setGroupMode(rotated, ['p'], 'four-way');
  expect(ring).toEqual(rotated);
  const turned = setGroupMode([{ ...rotated[0], twin: '' }], ['p'], 'four-way');
  expect(turned.map((p) => [p.x, p.y, p.rotation, p.scale])).toEqual([
    [40, -30, 70, 2],
    [40, 30, -70, 2],
    [-40, 30, -110, 2],
    [-40, -30, 110, 2],
  ]);
});
test('a part on a mirror line gets no copy across it, and a part on both gets none', () => {
  expect(place('top-bottom', 40, 2).map((p) => p[2])).toEqual([0]);
  expect(place('four-way', 40, 0).map((p) => [p[0], p[1], p[2], p[3]])).toEqual([
    ['p', 40, 0, 0],
    ['p-twin', -40, 0, 180],
  ]);
  expect(place('four-way', 2, -30).map((p) => [p[1], p[2]])).toEqual([
    [0, -30],
    [0, 30],
  ]);
  expect(place('four-way', 1, 3)).toHaveLength(1);
  expect(place('left-right', 3, 20).map((p) => p[1])).toEqual([0]);
});
test('positions are rounded to hundredths, not twentieths; the old flag keeps twentieths', () => {
  expect(place('left-right', 12.349, 20.014).map((p) => [p[1], p[2]])).toEqual([
    [12.35, 20.01],
    [-12.35, 20.01],
  ]);
  expect(placementParts(1001, 10, { x: 12.349, y: 20.014 }, true, 'p').map((p) => p.x)).toEqual([
    12.3, 12.3,
  ]);
});
test('old pair codes read as groups of two, and modes are read from the shape', () => {
  const pair = [part('a', 0, -30, 'b'), part('b', 0, 30, 'a'), part('c', 5, 5)];
  expect(groupKeys(pair, 'b')).toEqual(['b', 'a']);
  expect(groupKeys(pair, 'c')).toEqual(['c']);
  expect(groupMode(pair, 'a')).toBe('top-bottom');
  expect(groupMode(pair, 'c')).toBe('off');
  const sides = [part('a', 20, 5, 'b'), part('b', -20, 5, 'a')];
  expect(groupMode(sides, 'a')).toBe('left-right');
  expect(groupMode(four(), 'p-twin-2')).toBe('four-way');
  expect(groupKeys(four(), 'p-twin-2')).toEqual(['p-twin-2', 'p-twin-3', 'p', 'p-twin']);
  // A chain that does not come back, or names a missing part, is a single part.
  expect(groupKeys([part('a', 0, 0, 'b'), part('b', 0, 1, 'zzz')], 'a')).toEqual(['a']);
});
test('setGroupMode goes off, four-way, top-bottom, off on one part, keeping the clicked one', () => {
  const lone = [part('before', 0, 80), part('p', 40, -30), part('after', 0, -80)];
  const all = setGroupMode(lone, ['p'], 'four-way');
  expect(all.map((p) => p.key)).toEqual(['before', 'p', 'p-twin', 'p-twin-2', 'p-twin-3', 'after']);
  expect(groupMode(all, 'p')).toBe('four-way');
  const pair = setGroupMode(all, ['p'], 'top-bottom');
  expect(pair.map((p) => [p.key, p.x, p.y, p.twin])).toEqual([
    ['before', 0, 80, ''],
    ['p', 40, -30, 'p-twin'],
    ['p-twin', 40, 30, 'p'],
    ['after', 0, -80, ''],
  ]);
  const off = setGroupMode(pair, ['p'], 'off');
  expect(off.map((p) => [p.key, p.twin])).toEqual([
    ['before', ''],
    ['p', ''],
    ['after', ''],
  ]);
  expect(lone.every((p) => p.twin === '')).toBe(true);
});
test('setGroupMode keeps the member that was chosen and works on several groups at once', () => {
  const start = [
    ...placementParts(1001, 10, { x: 40, y: -30 }, 'top-bottom', 'a'),
    ...placementParts(1001, 10, { x: -60, y: 10 }, 'top-bottom', 'b'),
  ];
  expect(groupAnchor(start, 'a-twin')).toBe('a');
  const side = setGroupMode(start, ['a-twin', 'b'], 'left-right');
  // The group of "a-twin" keeps the part that was clicked; the old top-bottom copy is dropped.
  expect(side.map((p) => [p.key, p.x, p.y, p.twin])).toEqual([
    ['a-twin', 40, 30, 'a-twin-twin'],
    ['a-twin-twin', -40, 30, 'a-twin'],
    ['b', -60, 10, 'b-twin'],
    ['b-twin', 60, 10, 'b'],
  ]);
});
test('setGroupMode ignores a second key of the same group and completes a broken ring', () => {
  const ring = four();
  expect(setGroupMode(ring, ['p', 'p-twin-2'], 'four-way')).toEqual(ring);
  const broken = removeParts(ring, ['p-twin-2']);
  expect(groupMode(broken, 'p')).toBe('four-way');
  const mended = setGroupMode(broken, ['p'], 'four-way');
  expect(mended).toHaveLength(4);
  expect(new Set(groupKeys(mended, 'p')).size).toBe(4);
  expect(mended.map((p) => [p.x, p.y]).sort()).toEqual(ring.map((p) => [p.x, p.y]).sort());
});
test('removing one member repairs the cycle; a lone member is unlinked', () => {
  const ring = four();
  const three = removeParts(ring, ['p-twin-2']);
  expect(twins(three)).toEqual([
    ['p', 'p-twin'],
    ['p-twin', 'p-twin-3'],
    ['p-twin-3', 'p'],
  ]);
  expect(twins(removeParts(three, ['p-twin']))).toEqual([
    ['p', 'p-twin-3'],
    ['p-twin-3', 'p'],
  ]);
  expect(twins(removeParts(ring, ['p-twin', 'p-twin-2', 'p-twin-3']))).toEqual([['p', '']]);
  expect(twins(removeParts(ring, ['p', 'p-twin-2']))).toEqual([
    ['p-twin', 'p-twin-3'],
    ['p-twin-3', 'p-twin'],
  ]);
});
test('selecting, unselecting and unlinking act on the whole cycle', () => {
  const ring = four();
  const s = addSelection(ring, emptySelection(), 'p-twin', 'four-way');
  expect(s.keys).toEqual(['p-twin', 'p-twin-2', 'p-twin-3', 'p']);
  expect(s.ghosts).toEqual(['p-twin-2', 'p-twin-3', 'p']);
  expect(addSelection(ring, emptySelection(), 'p', 'off').keys).toEqual(['p']);
  expect(toggleSelection(ring, s, 'p-twin', 'four-way')).toEqual({
    keys: ['p-twin-2', 'p-twin-3', 'p'],
    ghosts: [],
  });
  expect(unlinkSelection(ring, { keys: ['p-twin-3'], ghosts: [] }).every((p) => !p.twin)).toBe(
    true,
  );
  // Two of four selected: the group is broken, and a whole one is kept.
  expect(
    unlinkPartialSelection(ring, { keys: ['p', 'p-twin'], ghosts: [] }).every((p) => !p.twin),
  ).toBe(true);
  expect(unlinkPartialSelection(ring, { keys: ring.map((p) => p.key), ghosts: [] })).toEqual(ring);
});
test('a four-way drag moves every copy the mirrored way', () => {
  const ring = four();
  const keys = ring.map((p) => p.key);
  let drag = beginSelectionDrag(
    ring,
    { keys, ghosts: keys.slice(1) },
    { x: 40, y: -30 },
    'four-way',
  );
  drag = advanceSelectionDrag(drag, { x: 50, y: -45 });
  expect(drag.parts.map((p) => [p.x, p.y])).toEqual([
    [50, -45],
    [50, 45],
    [-50, 45],
    [-50, -45],
  ]);
  expect(drag.parts.map((p) => p.rotation)).toEqual([0, 0, 180, 180]);
});
test('a left-right drag moves the copy in x only and leaves y alone', () => {
  const pair = placementParts(1001, 10, { x: 40, y: -30 }, 'left-right', 'p');
  const keys = pair.map((p) => p.key);
  const drag = advanceSelectionDrag(
    beginSelectionDrag(pair, { keys, ghosts: ['p-twin'] }, { x: 40, y: -30 }, 'left-right'),
    { x: 50, y: -20 },
  );
  expect(drag.parts.map((p) => [p.x, p.y])).toEqual([
    [50, -20],
    [-50, -20],
  ]);
});
test('dragging a four-way group onto each line snaps, merges the copies, and leaving splits them', () => {
  const ring = four();
  const keys = ring.map((p) => p.key);
  const selection = { keys, ghosts: keys.slice(1) };
  let drag = beginSelectionDrag(ring, selection, { x: 40, y: -30 }, 'four-way');
  // The group is pulled to the line x = 0; the next move finds a part on it and locks.
  drag = advanceSelectionDrag(drag, { x: 0, y: -30 });
  expect(drag.parts.map((p) => p.x)).toEqual([0, 0, 0, 0]);
  expect(drag.parts).toHaveLength(4);
  drag = advanceSelectionDrag(drag, { x: 0, y: -30 });
  expect(drag.sideX.locked).toBe(true);
  // The members that now lie on top of each other are one part each.
  expect(drag.parts.map((p) => [p.key, p.x, p.y, p.twin])).toEqual([
    ['p', 0, -30, 'p-twin'],
    ['p-twin', 0, 30, 'p'],
  ]);
  expect(drag.selection).toEqual({ keys: ['p', 'p-twin'], ghosts: ['p-twin'] });
  // Leaving the line brings the left and right copies back, next to the group.
  drag = advanceSelectionDrag(drag, { x: 9, y: -30 });
  expect(drag.sideX.locked).toBe(false);
  expect(drag.parts.map((p) => [p.key, p.x, p.y, p.rotation])).toEqual([
    ['p', 9, -30, 0],
    ['p-twin', 9, 30, 0],
    ['p-twin-1', -9, 30, 180],
    ['p-twin-2', -9, -30, 180],
  ]);
  expect(groupMode(drag.parts, 'p')).toBe('four-way');
  expect(drag.selection.keys).toEqual(['p', 'p-twin', 'p-twin-1', 'p-twin-2']);
  // And they move as mirror images from then on.
  drag = advanceSelectionDrag(drag, { x: 12, y: -33 });
  expect(drag.parts.map((p) => [p.x, p.y])).toEqual([
    [12, -33],
    [12, 33],
    [-12, 33],
    [-12, -33],
  ]);
});
test('a left-right drag onto x = 0 merges the pair, and leaving splits it with the mirrored turn', () => {
  const pair = placementParts(1001, 10, { x: 20, y: 5 }, 'left-right', 'p').map((p, i) => ({
    ...p,
    rotation: i ? 110 : 70,
  }));
  const keys = pair.map((p) => p.key);
  let drag = beginSelectionDrag(pair, { keys, ghosts: ['p-twin'] }, { x: 20, y: 5 }, 'left-right');
  drag = advanceSelectionDrag(drag, { x: 0, y: 5 });
  drag = advanceSelectionDrag(drag, { x: 0, y: 5 });
  expect(drag.parts.map((p) => [p.key, p.x, p.rotation, p.twin])).toEqual([['p', 0, 70, '']]);
  drag = advanceSelectionDrag(drag, { x: 7, y: 5 });
  expect(drag.parts.map((p) => [p.key, p.x, p.y, p.rotation, p.twin])).toEqual([
    ['p', 7, 5, 70, 'p-twin-1'],
    ['p-twin-1', -7, 5, 110, 'p'],
  ]);
});
test('leaving a line splits even when the move is not a whole count', () => {
  const pair = placementParts(1001, 10, { x: 20, y: 5 }, 'left-right', 'p');
  const keys = pair.map((p) => p.key);
  let drag = beginSelectionDrag(pair, { keys, ghosts: ['p-twin'] }, { x: 20, y: 5 }, 'left-right');
  drag = advanceSelectionDrag(drag, { x: 0, y: 5 });
  drag = advanceSelectionDrag(drag, { x: 0, y: 5 });
  expect(drag.parts).toHaveLength(1);
  drag = advanceSelectionDrag(drag, { x: 7.123, y: 5 });
  expect(drag.parts.map((p) => [p.x, p.y])).toEqual([
    [7.12, 5],
    [-7.12, 5],
  ]);
});
test('merging a rotated four-way group keeps the turns of the survivors mirrored', () => {
  const ring = four().map((p) => ({ ...p, rotation: 0 }));
  const turned = setGroupMode([{ ...ring[0], twin: '', rotation: 70 }], ['p'], 'four-way');
  const keys = ['p-twin-3', 'p', 'p-twin', 'p-twin-2'];
  // The left member (rotation 110) is the one that was clicked.
  let drag = beginSelectionDrag(
    turned,
    { keys, ghosts: keys.slice(1) },
    { x: -40, y: -30 },
    'four-way',
  );
  drag = advanceSelectionDrag(drag, { x: 0, y: -30 });
  drag = advanceSelectionDrag(drag, { x: 0, y: -30 });
  expect(drag.parts.map((p) => [p.key, p.x, p.y, p.rotation])).toEqual([
    ['p-twin', 0, 30, -110],
    ['p-twin-3', 0, -30, 110],
  ]);
});
test('the old flag still merges linked parts that are on the line but not exactly above each other', () => {
  const linked = [part('a', 20, 10, 'b'), part('b', 21, -10, 'a')];
  let drag = beginSelectionDrag(
    linked,
    { keys: ['a', 'b'], ghosts: ['b'] },
    { x: 20, y: 10 },
    true,
  );
  drag = advanceSelectionDrag(drag, { x: 20, y: 0 });
  drag = advanceSelectionDrag(drag, { x: 20, y: 0 });
  expect(drag.parts.map((p) => p.key)).toEqual(['a']);
});
test('placementGroup names its own copies when it is given no key maker', () => {
  const group = placementGroup(
    { key: 'p', type: 1001, radius: 5, x: 4, y: 3, rotation: 0, scale: 1, twin: '' },
    'four-way',
  );
  expect(group.map((p) => p.key)).toEqual(['p', 'p-twin', 'p-twin-2', 'p-twin-3']);
  expect(group.map((p) => p.twin)).toEqual(['p-twin', 'p-twin-2', 'p-twin-3', 'p']);
});
