import { describe, expect, test } from 'bun:test';
import {
  EDITOR_DRAFTS_VERSION,
  PERSISTED_HISTORY,
  decodeEditorDrafts,
  editorDraftKey,
  encodeEditorDrafts,
  newEditorDraft,
  type EditorDraft,
  type EditorDrafts,
} from '../src/game/core/editor-session';
import { defaultProfile } from '../src/game/core/profile-validation';
import type { TankDesign, TankPart } from '../src/game/core/types';
import { STARTER } from '../src/game/data/catalog';
import { appendEditorSnapshot } from '../src/game/simulation/editor-history';
import {
  readEditorDrafts,
  removeEditorDrafts,
  writeEditorDrafts,
} from '../src/game/services/editor-drafts';
import {
  deleteSlot,
  endSession,
  saveSlot,
  slotExpectation,
} from '../src/game/services/profile-slots';

const bubble = (x: number): TankPart => ({
  key: `added${x}`,
  type: 1001,
  x,
  y: 0,
  radius: 7,
  rotation: 0,
  scale: 1,
  twin: '',
});
const blank: TankDesign = { ...STARTER, id: 'new', name: 'New', avatar: false, parts: [] };
const library: TankDesign = { ...STARTER, id: 'L10000001', name: 'Minnow' };

/** A draft of `tank` with `edits` bubbles placed after it, one history snapshot each. */
function edited(tank: TankDesign, edits: number): EditorDraft {
  let draft = newEditorDraft(tank, tank.name);
  for (let i = 1; i <= edits; i += 1) {
    const parts = [...draft.design.parts, bubble(i)];
    draft = {
      ...draft,
      design: { ...draft.design, parts },
      history: appendEditorSnapshot(draft.history, parts),
    };
  }
  return draft;
}
const drafts = (...tanks: [TankDesign, number][]): EditorDrafts =>
  Object.fromEntries(tanks.map(([tank, edits]) => [editorDraftKey(tank), edited(tank, edits)]));

describe('drafts as text', () => {
  test('a build and its history come back as they were', () => {
    const kept = drafts([blank, 3], [library, 2]);
    expect(decodeEditorDrafts(encodeEditorDrafts('p1', kept), 'p1')).toEqual(kept);
  });

  test('a draft with no parts yet comes back', () => {
    const kept = drafts([blank, 0]);
    expect(kept[editorDraftKey(blank)].design.parts).toEqual([]);
    expect(decodeEditorDrafts(encodeEditorDrafts('p1', kept), 'p1')).toEqual(kept);
  });

  test('only the newest history is stored, and the build is whole', () => {
    const kept = drafts([blank, PERSISTED_HISTORY + 20]),
      key = editorDraftKey(blank),
      back = decodeEditorDrafts(encodeEditorDrafts('p1', kept), 'p1')[key];
    expect(back.history).toHaveLength(PERSISTED_HISTORY);
    expect(back.history.at(-1)).toEqual(kept[key].history.at(-1));
    expect(back.design).toEqual(kept[key].design);
  });

  test('text of another profile, another version or no text gives no drafts', () => {
    const text = encodeEditorDrafts('p1', drafts([blank, 1]));
    expect(decodeEditorDrafts(text, 'p2')).toEqual({});
    expect(decodeEditorDrafts(null, 'p1')).toEqual({});
    expect(decodeEditorDrafts('', 'p1')).toEqual({});
    const newer = JSON.stringify({ ...JSON.parse(text), version: EDITOR_DRAFTS_VERSION + 1 });
    expect(decodeEditorDrafts(newer, 'p1')).toEqual({});
  });

  test('damaged text gives no drafts and throws nothing', () => {
    for (const text of ['{', 'null', '[]', '3', '{"version":1,"profileId":"p1"}'])
      expect(decodeEditorDrafts(text, 'p1')).toEqual({});
  });

  test('a draft that is not valid is left out and the others stay', () => {
    const kept = drafts([blank, 1], [library, 1]),
      parsed = JSON.parse(encodeEditorDrafts('p1', kept));
    const bad = editorDraftKey(library);
    const damage: ((draft: Record<string, unknown>) => void)[] = [
      (d) => (d.history = []),
      (d) => (d.history = 'no'),
      (d) => (d.saveName = 7),
      (d) => (d.base = { ...STARTER, parts: [{ key: 'x', type: -1 }] }),
      (d) => ((d.design as TankDesign).life = -5),
      // The history and the build disagree about what is placed.
      (d) => ((d.design as TankDesign).parts = []),
    ];
    for (const change of damage) {
      const record = structuredClone(parsed);
      change(record.drafts[bad]);
      expect(Object.keys(decodeEditorDrafts(JSON.stringify(record), 'p1'))).toEqual([
        editorDraftKey(blank),
      ]);
    }
  });
});

/** A `localStorage` of the test: `limit` is how many characters one value may hold. */
function withStorage(run: (items: Map<string, string>) => void, limit = Infinity) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const items = new Map<string, string>();
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key: string) => items.get(key) ?? null,
      setItem: (key: string, value: string) => {
        if (value.length > limit) throw new Error('quota');
        items.set(key, value);
      },
      removeItem: (key: string) => void items.delete(key),
    },
  });
  endSession();
  try {
    run(items);
  } finally {
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous);
    else Reflect.deleteProperty(globalThis, 'localStorage');
  }
}

describe('drafts on the device', () => {
  test('each slot keeps its own, and a profile that replaced the slot reads none', () => {
    withStorage(() => {
      const one = drafts([blank, 2]),
        two = drafts([library, 1]);
      expect(writeEditorDrafts(1, 'p1', one)).toBe(true);
      expect(writeEditorDrafts(2, 'p2', two)).toBe(true);
      expect(readEditorDrafts(1, 'p1')).toEqual(one);
      expect(readEditorDrafts(2, 'p2')).toEqual(two);
      expect(readEditorDrafts(1, 'p2')).toEqual({});
    });
  });

  test('no drafts left removes the text', () => {
    withStorage((items) => {
      writeEditorDrafts(1, 'p1', drafts([blank, 1]));
      expect(items.size).toBe(1);
      expect(writeEditorDrafts(1, 'p1', {})).toBe(true);
      expect(items.size).toBe(0);
      expect(removeEditorDrafts(1)).toBe(true);
    });
  });

  test('a device too small for the history stores the builds alone', () => {
    const kept = drafts([blank, 30]),
      key = editorDraftKey(blank),
      full = encodeEditorDrafts('p1', kept).length,
      small = encodeEditorDrafts('p1', kept, 1).length;
    expect(small).toBeLessThan(full);
    withStorage(() => {
      expect(writeEditorDrafts(1, 'p1', kept)).toBe(true);
      const back = readEditorDrafts(1, 'p1')[key];
      expect(back.design).toEqual(kept[key].design);
      expect(back.history).toHaveLength(1);
    }, small);
  });

  test('a device that holds nothing fails the write and throws nothing', () => {
    withStorage(() => {
      expect(writeEditorDrafts(1, 'p1', drafts([blank, 1]))).toBe(false);
    }, 10);
    const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    Reflect.deleteProperty(globalThis, 'localStorage');
    try {
      expect(readEditorDrafts(1, 'p1')).toEqual({});
      expect(writeEditorDrafts(1, 'p1', drafts([blank, 1]))).toBe(false);
      expect(removeEditorDrafts(1)).toBe(false);
    } finally {
      if (previous) Object.defineProperty(globalThis, 'localStorage', previous);
    }
  });

  test('deleting a profile deletes its drafts', () => {
    withStorage((items) => {
      const profile = { ...defaultProfile(), id: 'p1' };
      expect(saveSlot(1, profile)).toBe(true);
      writeEditorDrafts(1, 'p1', drafts([blank, 1]));
      writeEditorDrafts(2, 'p2', drafts([blank, 1]));
      const expected = slotExpectation(1) ?? { state: 'empty' as const };
      expect(deleteSlot(1, expected)).toEqual({ ok: true });
      expect(readEditorDrafts(1, 'p1')).toEqual({});
      expect(readEditorDrafts(2, 'p2')).not.toEqual({});
      expect([...items.keys()].some((key) => key.includes('editor-drafts.v1.1'))).toBe(false);
    });
  });
});
