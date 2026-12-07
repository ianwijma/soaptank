import { describe, expect, test } from 'bun:test';
import type { TankPart } from '../src/game/core/types';
import { partById } from '../src/game/data/catalog';
import { placementGroup, setGroupMode } from '../src/game/simulation/editor-mirror';
import type { PartSelection } from '../src/game/simulation/editor-selection';
import {
  liveSelection,
  selectionLeaders,
  selectionMirrorMode,
  selectionSummary,
  wholeGroups,
} from '../src/game/simulation/editor-selection-summary';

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
const four = placementGroup(part('a', { x: 10, y: 20 }), 'four-way');
const pair = placementGroup(part('p', { x: 40, y: 30 }), 'top-bottom');
const single = part('s', { type: 4001, x: -50, y: 5 });
const parts = [...four, ...pair, single];
const select = (keys: string[], ghosts: string[] = []): PartSelection => ({ keys, ghosts });
const none = new Set<string>();

describe('the leaders and whole groups of a selection', () => {
  test('a group is led by its first selected part that is not a faded copy', () => {
    const keys = four.map((p) => p.key);
    expect(selectionLeaders(parts, select(keys, keys.slice(1)))).toEqual(['a']);
    expect(
      selectionLeaders(parts, select([keys[2], keys[0], keys[1]], [keys[0], keys[1]])),
    ).toEqual([keys[2]]);
    // Two groups and a single part, each once, in selection order.
    expect(
      selectionLeaders(parts, select([single.key, 'p', pair[1].key, 'a'], [pair[1].key])),
    ).toEqual(['s', 'p', 'a']);
  });

  test('ignores keys that are not parts', () => {
    expect(selectionLeaders(parts, select(['gone']))).toEqual([]);
    expect(selectionLeaders(parts, select([]))).toEqual([]);
  });

  test('wholeGroups lists each leader and then the rest of its group as copies', () => {
    const whole = wholeGroups(parts, ['a', 's']);
    expect(whole.keys).toEqual(['a', ...four.slice(1).map((p) => p.key), 's']);
    expect(whole.ghosts).toEqual(four.slice(1).map((p) => p.key));
    expect(wholeGroups(parts, ['gone'])).toEqual({ keys: [], ghosts: [] });
  });

  test('liveSelection drops keys of parts that are gone and keeps the same object otherwise', () => {
    const live = wholeGroups(parts, ['a', 's']);
    expect(liveSelection(parts, live)).toBe(live);
    expect(liveSelection(parts, select(['a', 'gone'], ['gone']))).toEqual({
      keys: ['a', ...four.slice(1).map((p) => p.key)],
      ghosts: four.slice(1).map((p) => p.key),
    });
  });

  test('liveSelection makes every group whole: a copy that an undo brought back is selected', () => {
    // Only the leader is selected, as after "no mirror" and an undo; its copy exists again.
    const whole = liveSelection(parts, select(['p']));
    expect(whole.keys).toEqual(['p', pair[1].key]);
    expect(whole.ghosts).toEqual([pair[1].key]);
    expect(liveSelection(parts, whole)).toBe(whole);
    // The leader stays the leader, whichever member it is.
    const copy = pair[1].key;
    expect(liveSelection(parts, select([copy])).keys).toEqual([copy, 'p']);
  });
});

describe('the mirror mode of a selection', () => {
  test('one mode when all groups have it, mixed when they differ, none for nothing', () => {
    expect(selectionMirrorMode(parts, select([]))).toBeUndefined();
    expect(selectionMirrorMode(parts, wholeGroups(parts, ['a']))).toBe('four-way');
    expect(selectionMirrorMode(parts, wholeGroups(parts, ['p']))).toBe('top-bottom');
    expect(selectionMirrorMode(parts, wholeGroups(parts, ['s']))).toBe('off');
    expect(selectionMirrorMode(parts, wholeGroups(parts, ['a', 'p']))).toBe('mixed');
  });

  test('setGroupMode on the leaders gives the whole selection one mode again', () => {
    const selection = wholeGroups(parts, ['a', 'p', 's']);
    const changed = setGroupMode(parts, selectionLeaders(parts, selection), 'left-right');
    const after = wholeGroups(changed, selectionLeaders(changed, selection));
    expect(selectionMirrorMode(changed, after)).toBe('left-right');
    expect(after.keys.length).toBe(6);
  });
});

describe('what the right dock shows', () => {
  test('nothing selected shows nothing', () => {
    expect(selectionSummary(parts, select([]), none)).toBeUndefined();
  });

  test('one single part: its name, tier and cost, no copies', () => {
    const summary = selectionSummary(parts, select(['s']), none)!;
    const definition = partById(4001)!;
    expect(summary.groups).toBe(1);
    expect(summary.parts).toBe(1);
    expect(summary.one).toEqual({
      type: 4001,
      name: definition.name,
      tier: definition.classCost,
      copies: 0,
    });
    expect(summary.gp).toBe(definition.gp);
    expect(summary.bp).toBe(definition.bp);
    expect(summary.readout.x).toBe(-5000);
    expect(summary.readout.y).toBe(500);
    expect(summary.invalid).toBe(false);
  });

  test('one group with copies: counts every part for the cost and names the copies', () => {
    const summary = selectionSummary(parts, wholeGroups(parts, ['a']), none)!;
    expect(summary.groups).toBe(1);
    expect(summary.parts).toBe(4);
    expect(summary.one?.copies).toBe(3);
    expect(summary.gp).toBe(4 * partById(1001)!.gp);
    expect(summary.bp).toBe(4 * partById(1001)!.bp);
  });

  test('several groups: a count and the cost together, no single part', () => {
    const summary = selectionSummary(parts, wholeGroups(parts, ['a', 'p', 's']), none)!;
    expect(summary.groups).toBe(3);
    expect(summary.parts).toBe(7);
    expect(summary.one).toBeUndefined();
    expect(summary.gp).toBe(6 * partById(1001)!.gp + partById(4001)!.gp);
    expect(summary.bp).toBe(6 * partById(1001)!.bp + partById(4001)!.bp);
    // Positions differ, so they are not shown; the rotation and scale are shared here.
    expect(summary.readout.x).toBeUndefined();
    expect(summary.readout.y).toBeUndefined();
    expect(summary.readout.rotation).toBe(0);
    expect(summary.readout.scale).toBe(100);
  });

  test('rotation and scale are mixed when the groups differ', () => {
    const turned = parts.map((p) => (p.key === 's' ? { ...p, rotation: 90, scale: 1.5 } : p));
    const summary = selectionSummary(turned, wholeGroups(turned, ['p', 's']), none)!;
    expect(summary.readout.rotation).toBeUndefined();
    expect(summary.readout.scale).toBeUndefined();
  });

  test('invalid is set when any selected part, a copy too, is past the edge', () => {
    expect(
      selectionSummary(parts, wholeGroups(parts, ['p']), new Set([pair[1].key]))!.invalid,
    ).toBe(true);
    expect(selectionSummary(parts, wholeGroups(parts, ['p']), new Set(['s']))!.invalid).toBe(false);
  });
});
