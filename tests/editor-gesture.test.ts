import { describe, expect, test } from 'bun:test';
import type { TankPart } from '../src/game/core/types';
import { dragPress, pressAt, releasePress } from '../src/game/simulation/editor-gesture';
import { groupKeys, placementGroup } from '../src/game/simulation/editor-mirror';
import { emptySelection, type PartSelection } from '../src/game/simulation/editor-selection';

const part = (key: string, over: Partial<TankPart> = {}): TankPart => ({
  key,
  type: 1001,
  twin: '',
  x: 0,
  y: 0,
  rotation: 0,
  scale: 1,
  radius: 7,
  ...over,
});
const pair = placementGroup(part('p', { x: 40, y: 30 }), 'top-bottom');
const four = placementGroup(part('a', { x: -60, y: 20 }), 'four-way');
const single = part('s', { x: 80, y: 60 });
const parts = [...pair, ...four, single];
const at = (x: number, y: number) => ({ x, y });
const keysOf = (selection: PartSelection) => [...selection.keys].sort();
const groupOf = (key: string) => [...groupKeys(parts, key)].sort();
// A part is hit within 6 units of its centre.
const hitNear = (part: TankPart, x: number, y: number) => Math.hypot(part.x - x, part.y - y) <= 6;

describe('pressing on a part', () => {
  test('selects its whole group, the clicked part leading, the copies faded', () => {
    const { press, selection } = pressAt(parts, emptySelection(), 'a', false, at(-60, 20));
    expect(press.kind).toBe('part');
    expect(keysOf(selection)).toEqual(groupOf('a'));
    expect(selection.keys[0]).toBe('a');
    expect(selection.ghosts.sort()).toEqual(groupOf('a').filter((k) => k !== 'a'));
  });

  test('a press on a copy makes that copy the leader', () => {
    const copy = pair[1].key;
    const { selection } = pressAt(parts, emptySelection(), copy, false, at(0, 0));
    expect(selection.keys[0]).toBe(copy);
    expect(selection.ghosts).toEqual(['p']);
  });

  test('a press on another group replaces the selection', () => {
    const first = pressAt(parts, emptySelection(), 'p', false, at(0, 0));
    const next = pressAt(parts, first.selection, 's', false, at(80, 60));
    expect(keysOf(next.selection)).toEqual(['s']);
  });

  test('a press on a selected group keeps the selection; on one of several, a click narrows it', () => {
    const both = pressAt(
      parts,
      pressAt(parts, emptySelection(), 'p', false, at(0, 0)).selection,
      's',
      true,
      at(0, 0),
    );
    expect(keysOf(both.selection)).toEqual([...groupOf('p'), 's'].sort());
    const again = pressAt(parts, both.selection, 's', false, at(80, 60));
    expect(again.selection).toBe(both.selection);
    expect(again.press).toMatchObject({ kind: 'part', collapse: true });
    // Let go without moving: only that group stays.
    const released = releasePress(again.press, parts, again.selection, at(80, 60), false, hitNear);
    expect(keysOf(released.selection)).toEqual(['s']);
    expect(released.commit).toBe(false);
    // One group selected: a click on it changes nothing.
    const one = pressAt(
      parts,
      pressAt(parts, emptySelection(), 's', false, at(0, 0)).selection,
      's',
      false,
      at(0, 0),
    );
    expect(one.press).toMatchObject({ collapse: false });
  });

  test('a click on a faded copy of the selected group makes that copy the leader', () => {
    const copy = pair[1].key;
    const first = pressAt(parts, emptySelection(), 'p', false, at(0, 0));
    const again = pressAt(parts, first.selection, copy, false, at(40, -30));
    // The press already makes it the leader, so a drag follows the part held.
    expect(again.selection.keys).toEqual([copy, 'p']);
    expect(again.selection.ghosts).toEqual(['p']);
    expect(again.press).toMatchObject({ kind: 'part', collapse: true });
    const released = releasePress(again.press, parts, again.selection, at(40, -30), false, hitNear);
    expect(released.selection.keys[0]).toBe(copy);
    expect(released.selection.ghosts).toEqual(['p']);
    // Dragging from the copy keeps the selection as it is.
    const dragged = dragPress(again.press, parts, again.selection, at(45, -30))!;
    expect(dragged.selection.keys.length).toBe(2);
  });

  test('with groups of different modes selected, the copy that is grabbed follows the pointer', () => {
    const solo = pressAt(parts, emptySelection(), 's', false, at(80, 60));
    const both = pressAt(parts, solo.selection, 'p', true, at(40, 30));
    // Grab the pair's copy (below the line) and drag it 10 down.
    const grabbed = pressAt(parts, both.selection, pair[1].key, false, at(40, -30));
    const moved = dragPress(grabbed.press, parts, grabbed.selection, at(40, -20))!;
    const next = (key: string) => moved.parts.find((p) => p.key === key)!;
    expect(next(pair[1].key).y).toBeCloseTo(-20, 2);
    expect(next('p').y).toBeCloseTo(20, 2);
    expect(next('s').y).toBeCloseTo(70, 2);
  });

  test('Ctrl, Shift or Meta adds an unselected group and removes a selected one, whole', () => {
    const one = pressAt(parts, emptySelection(), 's', false, at(0, 0));
    const added = pressAt(parts, one.selection, 'p', true, at(0, 0));
    expect(keysOf(added.selection)).toEqual([...groupOf('p'), 's'].sort());
    expect(added.press.kind).toBe('part');
    const removed = pressAt(parts, added.selection, pair[1].key, true, at(0, 0));
    expect(keysOf(removed.selection)).toEqual(['s']);
    expect(removed.selection.ghosts).toEqual([]);
    expect(removed.press.kind).toBe('none');
  });
});

describe('pressing on empty space', () => {
  test('a plain press pans; let go without moving it clears the selection', () => {
    const selected = pressAt(parts, emptySelection(), 's', false, at(0, 0)).selection;
    const { press, selection } = pressAt(parts, selected, undefined, false, at(0, 0));
    expect(press.kind).toBe('pan');
    expect(selection).toBe(selected);
    expect(releasePress(press, parts, selected, at(0, 0), false, hitNear).selection.keys).toEqual(
      [],
    );
  });

  test('a pan keeps the selection and an empty selection stays the same object', () => {
    const selected = pressAt(parts, emptySelection(), 's', false, at(0, 0)).selection;
    expect(releasePress({ kind: 'pan' }, parts, selected, at(5, 5), true, hitNear).selection).toBe(
      selected,
    );
    const empty = emptySelection();
    expect(releasePress({ kind: 'pan' }, parts, empty, at(0, 0), false, hitNear).selection).toBe(
      empty,
    );
  });

  test('with a modifier it is a marquee that adds whole groups', () => {
    const selected = pressAt(parts, emptySelection(), 's', false, at(0, 0)).selection;
    const { press } = pressAt(parts, selected, undefined, true, at(20, 0));
    expect(press).toEqual({ kind: 'marquee', from: at(20, 0) });
    // The rectangle covers 'p' (x 40, y 30) and with it its copy at y -30, but not the four-way
    // group at x -60 and 60.
    const result = releasePress(press, parts, selected, at(48, 45), true, hitNear);
    expect(keysOf(result.selection)).toEqual([...groupOf('p'), 's'].sort());
    expect(result.commit).toBe(false);
  });

  test('a marquee over nothing, or one that did not move, keeps the selection', () => {
    const selected = pressAt(parts, emptySelection(), 's', false, at(0, 0)).selection;
    const press = { kind: 'marquee', from: at(200, 200) } as const;
    expect(releasePress(press, parts, selected, at(230, 230), true, hitNear).selection).toBe(
      selected,
    );
    expect(releasePress(press, parts, selected, at(200, 200), false, hitNear).selection).toBe(
      selected,
    );
  });
});

describe('dragging a selection', () => {
  test('moves it with the cursor and a mirrored copy the other way across the line', () => {
    const start = pressAt(parts, emptySelection(), 'p', false, at(40, 30));
    const moved = dragPress(start.press, parts, start.selection, at(50, 40))!;
    const next = (key: string) => moved.parts.find((p) => p.key === key)!;
    expect(next('p').x).toBeCloseTo(50, 1);
    expect(next('p').y).toBeCloseTo(40, 1);
    expect(next(pair[1].key).x).toBeCloseTo(50, 1);
    expect(next(pair[1].key).y).toBeCloseTo(-40, 1);
    // Parts not selected stay.
    expect(next('s')).toEqual(single);
    // Let go after a drag: one undo step to record.
    const done = releasePress(moved.press, moved.parts, moved.selection, at(50, 40), true, hitNear);
    expect(done.commit).toBe(true);
  });

  test('keeps going from where the last move was', () => {
    const start = pressAt(parts, emptySelection(), 's', false, at(80, 60));
    const first = dragPress(start.press, parts, start.selection, at(90, 60))!;
    const second = dragPress(first.press, first.parts, first.selection, at(100, 70))!;
    const moved = second.parts.find((p) => p.key === 's')!;
    expect(moved.x).toBeCloseTo(100, 1);
    expect(moved.y).toBeCloseTo(70, 1);
  });

  test('groups of different mirror modes move together by the same distance', () => {
    const first = pressAt(parts, emptySelection(), 's', false, at(80, 60));
    const both = pressAt(parts, first.selection, 'p', true, at(40, 30));
    const moved = dragPress(both.press, parts, both.selection, at(50, 20))!;
    const next = (key: string) => moved.parts.find((p) => p.key === key)!;
    expect(next('s').x).toBeCloseTo(90, 2);
    expect(next('s').y).toBeCloseTo(50, 2);
    expect(next('p').x).toBeCloseTo(50, 2);
    expect(next('p').y).toBeCloseTo(20, 2);
    // The pair's copy still mirrors across y.
    expect(next(pair[1].key).y).toBeCloseTo(-20, 2);
    const done = releasePress(moved.press, moved.parts, moved.selection, at(50, 20), true, hitNear);
    expect(done.commit).toBe(true);
    // The mixed move starts from where it began each time: back to the start is no move.
    const back = dragPress(moved.press, moved.parts, moved.selection, at(40, 30))!;
    expect(back.parts.find((p) => p.key === 's')!.x).toBeCloseTo(80, 2);
  });

  test('only a press on a part drags', () => {
    expect(dragPress({ kind: 'pan' }, parts, emptySelection(), at(1, 1))).toBeUndefined();
    expect(dragPress({ kind: 'none' }, parts, emptySelection(), at(1, 1))).toBeUndefined();
    expect(
      dragPress(
        { kind: 'part', key: 's', collapse: false, at: at(0, 0) },
        parts,
        emptySelection(),
        at(1, 1),
      ),
    ).toBeUndefined();
  });
});
