import { expect, test } from 'bun:test';
import { canonicalBuild, partRadius } from '../src/game/core/tank-build';
import type { TankPart } from '../src/game/core/types';
import type { MirrorMode } from '../src/game/simulation/editor-mirror';
import {
  acceptedEditorParts,
  appendEditorSnapshot,
  initialEditorSnapshots,
  undoEditorSnapshot,
} from '../src/game/simulation/editor-history';
import { placementParts } from '../src/game/simulation/editor-placement';
import {
  type PartSelection,
  addSelection,
  emptySelection,
} from '../src/game/simulation/editor-selection';
import {
  clampPercent,
  fromCounts,
  invalidParts,
  moveSelectionTo,
  nextNudgeStep,
  nudgeParts,
  nudgeStep,
  selectionCentre,
  setHit,
  setRotation,
  setScale,
  toCounts,
  transformReadout,
} from '../src/game/simulation/editor-transform';
import { PAST_EDGE_MESSAGE, editorSaveCheck } from '../src/game/simulation/editor-validation';
import { tankStats } from '../src/game/simulation/tank-stats';

const part = (key: string, x: number, y: number, extra: Partial<TankPart> = {}): TankPart => ({
  key,
  type: 1001,
  x,
  y,
  twin: '',
  radius: 10,
  scale: 1,
  rotation: 0,
  ...extra,
});
const select = (parts: TankPart[], ...keys: string[]): PartSelection =>
  keys.reduce((s, key) => addSelection(parts, s, key, 'four-way'), emptySelection());
const placed = (mode: MirrorMode, x: number, y: number) =>
  placementParts(1001, 10, { x, y }, mode, 'p');
const at = (parts: TankPart[]) => parts.map((p) => [p.key, p.x, p.y]);

test('counts are hundredths, rounded', () => {
  expect(toCounts(12.35)).toBe(1235);
  expect(toCounts(-12.35)).toBe(-1235);
  expect(toCounts(0.005)).toBe(1);
  expect(toCounts(-0.001)).toBe(0);
  expect(Object.is(toCounts(-0.001), 0)).toBe(true);
  expect(fromCounts(1236)).toBe(12.36);
  expect(Object.is(fromCounts(-0), 0)).toBe(true);
});

test('a count rounds half away from zero, as the tank code does (-9.875 shows -988, not -987)', () => {
  expect(toCounts(-9.875)).toBe(-988);
  expect(toCounts(9.875)).toBe(988);
  expect(toCounts(-0.005)).toBe(-1);
  // A decimal whose product lands a hair under a half: the decimal the author meant decides.
  expect(toCounts(0.285)).toBe(29);
  expect(toCounts(-0.285)).toBe(-29);
  // Every tie and near-tie reads the same as the tank code holds it, on both signs.
  for (const sign of [1, -1])
    for (let hundredths = 0; hundredths < 400; hundredths++)
      for (const half of [0, 0.5, 0.25, 0.75]) {
        const value = (sign * (hundredths + half)) / 100,
          shown = part('c', value, -value);
        const [held] = canonicalBuild([shown], { enemy: true, player: false }).parts;
        expect(toCounts(value)).toBe(held.x);
        expect(toCounts(-value)).toBe(held.y);
      }
});

test('a mirror partner is rounded the same way, so a pair stays an exact mirror image', () => {
  // A driver at 9.875 and its partner at -9.875 hold 988 and -988 in the tank code.
  for (const mode of ['top-bottom', 'left-right', 'four-way'] as const) {
    const parts = placementParts(1001, 10, { x: 9.875, y: 0.285 }, mode, 'p');
    for (const p of parts) {
      expect(Math.abs(p.x)).toBe(9.88);
      expect(Math.abs(p.y)).toBeOneOf([0.29, 0]);
    }
  }
  expect(toCounts(Number.NaN)).toBe(0);
});

test('the centre of several selected groups rounds the same way', () => {
  const left = [part('l', -0.01, 0), part('r', 0, 0)],
    right = [part('l', 0.01, 0), part('r', 0, 0)];
  // The mean of -1 and 0 counts is -0.5: half away from zero is -1 (it was 0 before).
  expect(selectionCentre(left, select(left, 'l', 'r'))).toEqual({ x: -1, y: 0 });
  expect(selectionCentre(right, select(right, 'l', 'r'))).toEqual({ x: 1, y: 0 });
});

test('the step follows the modifier keys, and the phone button cycles it', () => {
  expect(nudgeStep()).toBe(1);
  expect(nudgeStep({ ctrl: true })).toBe(10);
  expect(nudgeStep({ shift: true })).toBe(50);
  expect(nudgeStep({ ctrl: true, shift: true })).toBe(100);
  expect([1, 10, 50, 100, 1].map(nextNudgeStep)).toEqual([10, 50, 100, 1, 10]);
  expect(nextNudgeStep(7)).toBe(1);
});

test('a nudge of one count from 12.35 gives 12.36, not 12.35 (no truncating snap)', () => {
  const parts = [part('a', 12.35, -12.35)];
  const sel = select(parts, 'a');
  expect(at(nudgeParts(parts, sel, 1, 0))).toEqual([['a', 12.36, -12.35]]);
  expect(at(nudgeParts(parts, sel, 0, -1))).toEqual([['a', 12.35, -12.36]]);
  expect(at(nudgeParts(parts, sel, -1, 1))).toEqual([['a', 12.34, -12.34]]);
});

test('x and y nudge by the step in counts, once per call', () => {
  const parts = [part('a', 0, 0)];
  const sel = select(parts, 'a');
  for (const [step, value] of [
    [nudgeStep(), 0.01],
    [nudgeStep({ ctrl: true }), 0.1],
    [nudgeStep({ shift: true }), 0.5],
    [nudgeStep({ ctrl: true, shift: true }), 1],
  ] as const) {
    const moved = nudgeParts(parts, sel, step, -step)[0];
    expect([moved.x, moved.y]).toEqual([value, -value]);
  }
});

test('nothing selected, or a zero nudge, gives the same parts back', () => {
  const parts = [part('a', 1, 1)];
  expect(nudgeParts(parts, emptySelection(), 5, 5)).toBe(parts);
  expect(nudgeParts(parts, select(parts, 'a'), 0, 0)).toBe(parts);
  expect(nudgeParts(parts, select(parts, 'nope'), 5, 5)).toBe(parts);
});

test('only the selected parts move, the others are the same objects', () => {
  const parts = [part('a', 1, 1), part('b', 2, 2)];
  const moved = nudgeParts(parts, select(parts, 'a'), 100, 0);
  expect(moved[0].x).toBe(2);
  expect(moved[1]).toBe(parts[1]);
});

test('a nudge of a group keeps the mirror, in every mode', () => {
  const top = placed('top-bottom', 40, -30);
  expect(at(nudgeParts(top, select(top, 'p'), 150, 200))).toEqual([
    ['p', 41.5, -28],
    ['p-twin', 41.5, 28],
  ]);
  const side = placed('left-right', 40, -30);
  expect(at(nudgeParts(side, select(side, 'p'), 150, 200))).toEqual([
    ['p', 41.5, -28],
    ['p-twin', -41.5, -28],
  ]);
  const four = placed('four-way', 40, -30);
  expect(at(nudgeParts(four, select(four, 'p'), 150, 200))).toEqual([
    ['p', 41.5, -28],
    ['p-twin', 41.5, 28],
    ['p-twin-2', -41.5, 28],
    ['p-twin-3', -41.5, -28],
  ]);
});

test('selecting a copy leads the group the same way: the whole group follows', () => {
  const four = placed('four-way', 40, -30);
  // Click the copy across x; the original and the others follow it as mirror images.
  const moved = nudgeParts(four, select(four, 'p-twin-3'), -100, 100);
  expect(at(moved)).toEqual([
    ['p', 41, -29],
    ['p-twin', 41, 29],
    ['p-twin-2', -41, 29],
    ['p-twin-3', -41, -29],
  ]);
});

test('an old pair whose members are not exact mirrors keeps its offset', () => {
  const pair = [part('a', 20, 5, { twin: 'b' }), part('b', 21, -5, { twin: 'a' })];
  expect(at(nudgeParts(pair, select(pair, 'a'), 100, 100))).toEqual([
    ['a', 21, 6],
    ['b', 22, -6],
  ]);
});

test('typed X moves one part onto the number, its copies follow', () => {
  const top = placed('top-bottom', 40, -30);
  expect(at(moveSelectionTo(top, select(top, 'p'), { x: 1235 }))).toEqual([
    ['p', 12.35, -30],
    ['p-twin', 12.35, 30],
  ]);
  expect(at(moveSelectionTo(top, select(top, 'p'), { y: -1235 }))).toEqual([
    ['p', 40, -12.35],
    ['p-twin', 40, 12.35],
  ]);
  const four = placed('four-way', 40, -30);
  expect(at(moveSelectionTo(four, select(four, 'p'), { x: 1235 }))).toEqual([
    ['p', 12.35, -30],
    ['p-twin', 12.35, 30],
    ['p-twin-2', -12.35, 30],
    ['p-twin-3', -12.35, -30],
  ]);
});

test('typed X on three parts puts their centre on the number and keeps their distances', () => {
  const parts = [part('a', 10, 0), part('b', 20, 10), part('c', 30, -10)];
  const sel = select(parts, 'a', 'b', 'c');
  expect(selectionCentre(parts, sel)).toEqual({ x: 2000, y: 0 });
  const moved = moveSelectionTo(parts, sel, { x: 5000 });
  expect(moved.map((p) => p.x)).toEqual([40, 50, 60]);
  expect(moved.map((p) => p.y)).toEqual([0, 10, -10]);
  expect(selectionCentre(moved, sel)).toEqual({ x: 5000, y: 0 });
  // Y left out does not move.
  const both = moveSelectionTo(parts, sel, { x: 2000, y: 100 });
  expect(both.map((p) => [p.x, p.y])).toEqual([
    [10, 1],
    [20, 11],
    [30, -9],
  ]);
});

test('X and Y are shared only when the groups agree, rotation and scale likewise', () => {
  const parts = [
    part('a', 10, 5, { rotation: 30, scale: 1.5 }),
    part('b', 10, -5, { rotation: 30, scale: 2 }),
    part('c', 10, 5, { rotation: 45, scale: 1.5 }),
  ];
  expect(transformReadout(parts, emptySelection())).toBeUndefined();
  expect(transformReadout(parts, select(parts, 'a'))).toEqual({
    groups: 1,
    parts: 1,
    x: 1000,
    y: 500,
    rotation: 30,
    scale: 150,
    hit: 100,
    centre: { x: 1000, y: 500 },
  });
  const mixed = transformReadout(parts, select(parts, 'a', 'b', 'c'));
  expect(mixed).toMatchObject({ groups: 3, parts: 3, x: 1000, y: undefined, rotation: undefined });
  expect(mixed?.scale).toBeUndefined();
  expect(transformReadout(parts, select(parts, 'a', 'b'))).toMatchObject({
    x: 1000,
    y: undefined,
    rotation: 30,
    scale: undefined,
  });
  expect(transformReadout(parts, select(parts, 'a', 'c'))).toMatchObject({
    y: 500,
    rotation: undefined,
    scale: 150,
  });
});

test('a mirror group counts as one group in the readout, copies included in the parts', () => {
  const four = placed('four-way', 40, -30);
  expect(transformReadout(four, select(four, 'p'))).toMatchObject({
    groups: 1,
    parts: 4,
    x: 4000,
    y: -3000,
  });
});

test('rotation is whole degrees; copies turn as mirror images', () => {
  const four = placed('four-way', 40, -30);
  const turned = setRotation(four, select(four, 'p'), 20.4);
  expect(turned.map((p) => [p.key, p.rotation])).toEqual([
    ['p', 20],
    ['p-twin', -20],
    ['p-twin-2', -160],
    ['p-twin-3', 160],
  ]);
  // Typed from any copy: that copy leads and takes the number.
  const fromCopy = setRotation(four, select(four, 'p-twin'), 90);
  expect(fromCopy.map((p) => [p.key, p.rotation])).toEqual([
    ['p', -90],
    ['p-twin', 90],
    ['p-twin-2', 90],
    ['p-twin-3', -90],
  ]);
  // Folded to the range the editor shows.
  expect(setRotation([part('a', 0, 0)], select([part('a', 0, 0)], 'a'), 270)[0].rotation).toBe(-90);
  expect(setRotation([part('a', 0, 0)], select([part('a', 0, 0)], 'a'), -180)[0].rotation).toBe(
    -180,
  );
});

test('rotation on several parts sets them all, and a mirror pair stays a mirror', () => {
  const parts = [part('a', 5, 5), part('b', -5, 5, { rotation: 100 })];
  const turned = setRotation(parts, select(parts, 'a', 'b'), 33);
  expect(turned.map((p) => p.rotation)).toEqual([33, 33]);
  const pair = placed('top-bottom', 20, -20);
  expect(setRotation(pair, select(pair, 'p'), 45).map((p) => p.rotation)).toEqual([45, -45]);
  const same = setRotation(pair, select(pair, 'p'), 0);
  expect(same).toBe(pair);
});

test('scale is whole percent within the limits, copies get the same', () => {
  const pair = placed('top-bottom', 20, -20);
  const big = setScale(pair, select(pair, 'p'), 150.4);
  expect(big.map((p) => p.scale)).toEqual([1.5, 1.5]);
  expect(setScale(pair, select(pair, 'p'), 1000).map((p) => p.scale)).toEqual([3, 3]);
  expect(setScale(pair, select(pair, 'p'), 3).map((p) => p.scale)).toEqual([0.25, 0.25]);
  expect(setScale(pair, select(pair, 'p'), -50).map((p) => p.scale)).toEqual([0.25, 0.25]);
  expect([clampPercent(24.6), clampPercent(25), clampPercent(300), clampPercent(300.4)]).toEqual([
    25, 25, 300, 300,
  ]);
  expect(setScale(pair, select(pair, 'p'), Number.NaN)).toBe(pair);
  expect(setScale(pair, select(pair, 'p'), 100)).toBe(pair);
});

test('hit size is whole percent of the art, 100 to 500, copies get the same, and the radius follows it', () => {
  const pair = placementParts(1101, partRadius(1101), { x: 20, y: -20 }, 'top-bottom', 'p');
  const big = setHit(pair, select(pair, 'p'), 150.4);
  expect(big.map((p) => p.hit)).toEqual([1.5, 1.5]);
  // 7 x 1.5: the hit circle at scale 1, the number every reader of a part's radius takes.
  expect(big.map((p) => p.radius)).toEqual([10.5, 10.5]);
  expect(setHit(pair, select(pair, 'p'), 1000).map((p) => p.hit)).toEqual([5, 5]);
  expect(setHit(pair, select(pair, 'p'), 1000).map((p) => p.radius)).toEqual([35, 35]);
  // Never below the art: 100 is the least, and it means no hit size at all.
  expect(setHit(big, select(big, 'p'), 3).map((p) => p.hit)).toEqual([undefined, undefined]);
  expect(setHit(big, select(big, 'p'), -50)).toEqual(pair);
  const back = setHit(big, select(big, 'p'), 100);
  expect(back).toEqual(pair);
  expect(back.every((p) => !('hit' in p))).toBe(true);
  expect(setHit(pair, select(pair, 'p'), Number.NaN)).toBe(pair);
  expect(setHit(pair, select(pair, 'p'), 100)).toBe(pair);
  expect(setHit(big, select(big, 'p'), 150)).toBe(big);
  // The build the code holds is the one the editor shows.
  expect(canonicalBuild(big, { enemy: true, player: false }).parts.map((p) => p.hit)).toEqual([
    1500000, 1500000,
  ]);
});

test('hit size on several parts: mixed when they differ, one value sets them all, scale is untouched', () => {
  const parts = [
    part('a', 1, 1, { type: 1003, radius: 22.5, hit: 2, scale: 0.5 }),
    part('b', 2, 2, { type: 1003, radius: 22.5, scale: 2.5 }),
  ];
  expect(transformReadout(parts, select(parts, 'a'))?.hit).toBe(200);
  expect(transformReadout(parts, select(parts, 'b'))?.hit).toBe(100);
  expect(transformReadout(parts, select(parts, 'a', 'b'))?.hit).toBeUndefined();
  const same = setHit(parts, select(parts, 'a', 'b'), 120);
  expect(same.map((p) => [p.hit, p.radius, p.scale])).toEqual([
    [1.2, 27, 0.5],
    [1.2, 27, 2.5],
  ]);
  expect(transformReadout(same, select(same, 'a', 'b'))?.hit).toBe(120);
  // A loaded 131.79 % reads 132: setting 132 leaves it alone instead of rounding it.
  const loaded = [part('c', 1, 1, { type: 1101, radius: 9.225, hit: 1.317857 })];
  expect(transformReadout(loaded, select(loaded, 'c'))?.hit).toBe(132);
  expect(setHit(loaded, select(loaded, 'c'), 132)).toBe(loaded);
  expect(setHit(loaded, select(loaded, 'c'), 133)[0].hit).toBe(1.33);
  // A larger hit circle can put a part past its tier's ring: it stays, and is listed invalid.
  const edge = [part('e', 0, 0, { type: 1003, radius: 22.5, scale: 1 })];
  expect(invalidParts(edge, 1, 1)).toEqual([]);
  expect(invalidParts(setHit(edge, select(edge, 'e'), 300), 1, 1).map((p) => p.key)).toEqual(['e']);
});

test('scale on several parts with different sizes sets them all', () => {
  const parts = [part('a', 1, 1, { scale: 0.5 }), part('b', 2, 2, { scale: 2.5 })];
  expect(transformReadout(parts, select(parts, 'a', 'b'))?.scale).toBeUndefined();
  const same = setScale(parts, select(parts, 'a', 'b'), 120);
  expect(same.map((p) => p.scale)).toEqual([1.2, 1.2]);
  expect(transformReadout(same, select(same, 'a', 'b'))?.scale).toBe(120);
});

// Replaces the old creator's "resize rejection" test: a resize is never refused or reverted (row
// 50); a body that grows past the tier the level allows keeps its new size, Save says so, and
// shrinking it back takes the message away.
test('growing a body past the tier a level allows keeps the resize and Save says so', () => {
  const tierOf = (list: TankPart[]) => tankStats({ parts: list, role: 'enemy' }).tier;
  const parts = [part('body', 0, 0, { type: 1004, scale: 1, radius: 28.75 })];
  expect(tierOf(parts)).toBe(1);
  expect(editorSaveCheck(parts, 1, 1, 99).blocked).toBe(false);
  const grown = setScale(parts, select(parts, 'body'), 200);
  expect(grown[0].scale).toBe(2);
  expect(tierOf(grown)).toBe(3);
  const check = editorSaveCheck(grown, tierOf(grown), 1, 99);
  expect(check.blocked).toBe(true);
  expect(check.message).toBe('Exceeds maximum tank size');
  const back = setScale(grown, select(grown, 'body'), 100);
  expect(editorSaveCheck(back, tierOf(back), 1, 99).blocked).toBe(false);
});

test('a part past the edge stays and is listed invalid; the others are not', () => {
  // The edge is the last tier's ring, 283.5; a nudge stops at 180 counts, so place the part by hand.
  const parts = [part('in', 170, 0), part('out', 100, 0)];
  const moved = nudgeParts(parts, select(parts, 'out'), 8000, 0);
  expect(moved.find((p) => p.key === 'out')?.x).toBe(180);
  expect(moved).toHaveLength(2);
  const past = [part('in', 170, 0), part('out', 290, 0)];
  expect(invalidParts(past, 5, 6).map((p) => p.key)).toEqual(['out']);
  expect(invalidParts(parts, 5, 6)).toEqual([]);
  // The edge itself is inside; a hair past it is not.
  expect(invalidParts([part('e', 283.5, -283.5)], 5, 6)).toEqual([]);
  expect(invalidParts([part('e', 283.51, 0)], 5, 6).map((p) => p.key)).toEqual(['e']);
  // Below tier 5 the ring of the largest tier sets the edge instead.
  expect(invalidParts([part('far', 170, 0)], 1, 1).map((p) => p.key)).toEqual(['far']);
});

test('the save check refuses a part past the edge and says which', () => {
  const ok = [part('a', 10, 10)];
  expect(editorSaveCheck(ok, 5, 6)).toEqual({ blocked: false, limit: 0, invalid: [], message: '' });
  const bad = [part('a', 10, 10), part('b', 290, 0)];
  const check = editorSaveCheck(bad, 5, 6);
  expect(check.blocked).toBe(true);
  expect(check.invalid.map((p) => p.key)).toEqual(['b']);
  expect(check.message).toBe(PAST_EDGE_MESSAGE);
  // Moving it back inside lifts the block.
  const fixed = nudgeParts(bad, select(bad, 'b'), -2000, 0);
  expect(editorSaveCheck(fixed, 5, 6).blocked).toBe(false);
});

test('the save check also reports the weapon-point limit when a budget is given', () => {
  const ok = [part('a', 10, 10)];
  expect(editorSaveCheck(ok, 5, 6, 0).blocked).toBe(false);
  const gun = [part('g', 10, 10, { type: 2001 })];
  const over = editorSaveCheck(gun, 5, 6, 0);
  expect(over.limit).toBe(2);
  expect(over.blocked).toBe(true);
  expect(over.message).toBe('Not enough Gun Points!');
  // Past the edge is named first.
  expect(editorSaveCheck([...gun, part('b', 290, 0)], 5, 6, 0).message).toBe(PAST_EDGE_MESSAGE);
});

test('a build over the tier its level allows says so, not that a part is past the edge', () => {
  // Tier 3 where a level allows 1: its parts are outside that ring too, but the size is the reason.
  const big = [part('far', 170, 0)];
  expect(invalidParts(big, 3, 1).map((p) => p.key)).toEqual(['far']);
  const check = editorSaveCheck(big, 3, 1, 99);
  expect(check.limit).toBe(1);
  expect(check.blocked).toBe(true);
  expect(check.message).toBe('Exceeds maximum tank size');
  // Without a budget (outside a run) the tier cap is checked all the same; a build within it names the edge.
  expect(editorSaveCheck(big, 3, 1).message).toBe('Exceeds maximum tank size');
  expect(editorSaveCheck(big, 1, 1).message).toBe(PAST_EDGE_MESSAGE);
});

test('a group on a mirror line keeps its direction: the rotation tells the copy from the part', () => {
  const side = placed('left-right', 40, -30);
  const onLine = moveSelectionTo(side, select(side, 'p'), { x: 0 });
  expect(at(onLine)).toEqual([
    ['p', 0, -30],
    ['p-twin', 0, -30],
  ]);
  // Nudge right: the part goes right, its left-right copy goes left.
  expect(at(nudgeParts(onLine, select(onLine, 'p'), 1, 0))).toEqual([
    ['p', 0.01, -30],
    ['p-twin', -0.01, -30],
  ]);
  expect(setRotation(onLine, select(onLine, 'p'), 20).map((p) => p.rotation)).toEqual([20, 160]);
  const turned = setRotation(onLine, select(onLine, 'p'), 20);
  expect(nudgeParts(turned, select(turned, 'p'), 1, 0).map((p) => p.x)).toEqual([0.01, -0.01]);
  // A top-bottom pair on the line x = 0 still moves together.
  const top = placed('top-bottom', 0, -30);
  expect(at(nudgeParts(top, select(top, 'p'), 1, 0))).toEqual([
    ['p', 0.01, -30],
    ['p-twin', 0.01, 30],
  ]);
});

test('the leader is the first selected part that is not faded, in selection order', () => {
  const four = placed('four-way', 40, -30);
  const selection: PartSelection = { keys: ['p', 'p-twin-3', 'p-twin'], ghosts: ['p'] };
  const moved = moveSelectionTo(four, selection, { x: 1235 });
  expect(moved.find((p) => p.key === 'p-twin-3')?.x).toBe(12.35);
});

test('editing X leaves a finer Y alone', () => {
  const parts = [part('a', 5, 2.003, { twin: '' })];
  const moved = moveSelectionTo(parts, select(parts, 'a'), { x: 600 });
  expect([moved[0].x, moved[0].y]).toEqual([6, 2.003]);
  expect(nudgeParts(parts, select(parts, 'a'), 0, 1)[0].y).toBe(2.01);
});

test('180 and -180 degrees are one rotation in the readout', () => {
  const parts = [part('a', 1, 1, { rotation: 180 }), part('b', 2, 2, { rotation: -180 })];
  expect(transformReadout(parts, select(parts, 'a', 'b'))?.rotation).toBe(180);
  expect(transformReadout(parts, select(parts, 'b'))?.rotation).toBe(180);
});

// Replaces the old creator's `creator-coordinate-state` browser spec: a saved tank may hold a finer
// number than the hundredths the editor shows, and keeps it until the editor moves that axis.
test('finer saved coordinates show as hundredths, keep their other axis through a nudge, and come back with undo', () => {
  // (Not a tie, so the shown number does not depend on how a half count rounds.)
  const parts = [part('a', 7.126, -9.876)];
  expect(transformReadout(parts, select(parts, 'a'))).toMatchObject({ x: 713, y: -988 });
  const nudged = nudgeParts(parts, select(parts, 'a'), 1, 0);
  // The nudged axis moves one count from the shown number; the other keeps its exact value.
  expect([nudged[0].x, nudged[0].y]).toEqual([7.14, -9.876]);
  expect(transformReadout(nudged, select(nudged, 'a'))).toMatchObject({ x: 714, y: -988 });
  // Each undo step restores the exact stored numbers, not the shown ones.
  let history = appendEditorSnapshot(initialEditorSnapshots(parts), nudged);
  expect(acceptedEditorParts(history)[0]).toMatchObject({ x: 7.14, y: -9.876 });
  history = undoEditorSnapshot(history);
  expect(acceptedEditorParts(history)[0]).toMatchObject({ x: 7.126, y: -9.876 });
});

test('a typed number far beyond the area stops at 2000 pixels and stays exact', () => {
  const parts = [part('a', 5, 0)];
  const far = moveSelectionTo(parts, select(parts, 'a'), { x: 1e20 });
  expect(far[0].x).toBe(2000);
  expect(moveSelectionTo(far, select(far, 'a'), { x: 1000 })[0].x).toBe(10);
  // At the limit a nudge outward changes nothing and gives the same array back.
  expect(nudgeParts(far, select(far, 'a'), 1, 0)).toBe(far);
  expect(nudgeParts(far, select(far, 'a'), -1, 0)[0].x).toBe(1999.99);
  expect(moveSelectionTo(parts, select(parts, 'a'), { x: -1e20 })[0].x).toBe(-2000);
});
