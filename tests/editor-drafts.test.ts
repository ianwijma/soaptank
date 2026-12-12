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
import { builtInRemixDraft } from '../src/game/core/remix-mark';
import { ENEMIES, STARTER } from '../src/game/data/catalog';
import { appendEditorSnapshot, undoEditorStep } from '../src/game/simulation/editor-history';
import {
  changeStoredDraft,
  readEditorDrafts,
  removeEditorDrafts,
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
/** `draft` with its last `undone` edits undone: they wait in the redo list, the build follows. */
function undone(draft: EditorDraft, count: number): EditorDraft {
  let timeline = { history: draft.history, redo: draft.redo };
  for (let i = 0; i < count; i += 1) timeline = undoEditorStep(timeline);
  const parts = timeline.history.at(-1) ?? [];
  return { ...draft, ...timeline, design: { ...draft.design, parts: structuredClone([...parts]) } };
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

  test('what undo took away comes back as it was', () => {
    const key = editorDraftKey(blank),
      kept = { [key]: undone(edited(blank, 4), 2) };
    expect(kept[key].redo).toHaveLength(2);
    const back = decodeEditorDrafts(encodeEditorDrafts('p1', kept), 'p1');
    expect(back).toEqual(kept);
    expect(back[key].redo).toHaveLength(2);
  });

  test('only the redo snapshots nearest to the build are stored', () => {
    const key = editorDraftKey(blank),
      kept = { [key]: undone(edited(blank, PERSISTED_HISTORY + 20), PERSISTED_HISTORY + 10) },
      back = decodeEditorDrafts(encodeEditorDrafts('p1', kept), 'p1')[key];
    expect(kept[key].redo).toHaveLength(PERSISTED_HISTORY + 10);
    expect(back.redo).toHaveLength(PERSISTED_HISTORY);
    // The newest ones are kept in order: the next redo is the last one.
    expect(back.redo).toEqual(kept[key].redo.slice(-PERSISTED_HISTORY));
    expect(back.design).toEqual(kept[key].design);
  });

  test('text of version 1 reads with an empty redo list', () => {
    const key = editorDraftKey(library),
      kept = drafts([blank, 2], [library, 1]),
      parsed = JSON.parse(encodeEditorDrafts('p1', kept)),
      old = { ...parsed, version: 1 };
    for (const draft of Object.values<Record<string, unknown>>(old.drafts)) delete draft.redo;
    const back = decodeEditorDrafts(JSON.stringify(old), 'p1');
    expect(back).toEqual(kept);
    expect(back[key].redo).toEqual([]);
    expect(EDITOR_DRAFTS_VERSION).toBe(2);
  });

  test('a draft of this version without its redo list is left out', () => {
    const kept = drafts([blank, 1], [library, 1]),
      parsed = JSON.parse(encodeEditorDrafts('p1', kept));
    delete parsed.drafts[editorDraftKey(library)].redo;
    expect(Object.keys(decodeEditorDrafts(JSON.stringify(parsed), 'p1'))).toEqual([
      editorDraftKey(blank),
    ]);
  });

  test('a part the editor reached but the library would refuse is kept', () => {
    // A held nudge goes on past the library's limit of 2000; the history may end apart from the build
    // (a click on a nudge button changes the build alone).
    const far = { ...bubble(1), x: 2001 },
      draft = edited(blank, 1),
      kept = {
        [editorDraftKey(blank)]: {
          ...draft,
          design: { ...draft.design, parts: [far] },
          history: appendEditorSnapshot(draft.history, [far, bubble(2)]),
        },
      };
    expect(decodeEditorDrafts(encodeEditorDrafts('p1', kept), 'p1')).toEqual(kept);
  });

  test('tanks that differ only in their author have a draft each', () => {
    expect(editorDraftKey({ ...library, author: 'a' })).not.toBe(
      editorDraftKey({ ...library, author: 'b' }),
    );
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
      // Two parts of one key would be drawn as one.
      (d) => {
        const parts = (d.design as TankDesign).parts;
        (d.design as TankDesign).parts = [...parts, { ...parts[0] }];
      },
      (d) => ((d.history as TankPart[][])[0] = [{ ...bubble(1), scale: 0 }]),
      (d) => (d.redo = 'no'),
      (d) => (d.redo = [[{ ...bubble(1), scale: 0 }]]),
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

/** Keeps each of `kept` among the stored drafts of the profile, one change at a time. */
const keepStored = (slot: number, profileId: string, kept: EditorDrafts) =>
  Object.entries(kept).every(([key, draft]) => changeStoredDraft(slot, profileId, key, draft));

describe('the draft of a built-in remix', () => {
  const remix = builtInRemixDraft(ENEMIES[0]);

  test('is found again by its remix key and comes back from text with its mark', () => {
    const kept = drafts([remix, 2]);
    expect(Object.keys(kept)).toEqual([`remix:${ENEMIES[0].id}`]);
    const back = decodeEditorDrafts(encodeEditorDrafts('p1', kept), 'p1');
    expect(back).toEqual(kept);
    expect(back[`remix:${ENEMIES[0].id}`].design.remixOf).toEqual({
      kind: 'builtin',
      id: ENEMIES[0].id,
    });
  });

  test('a stored draft with a bad mark keeps its work and loses the mark', () => {
    const kept = drafts([remix, 1]);
    const key = `remix:${ENEMIES[0].id}`;
    const record = JSON.parse(encodeEditorDrafts('p1', kept));
    record.drafts[key].design.remixOf = { kind: 'builtin', id: 'nope' };
    const back = decodeEditorDrafts(JSON.stringify(record), 'p1')[key];
    expect(back.design.remixOf).toBeUndefined();
    expect(back.design.parts).toEqual(kept[key].design.parts);
    expect(back.base.remixOf).toEqual(remix.remixOf);
  });
});

describe('drafts on the device', () => {
  test('each slot keeps its own, and a profile that replaced the slot reads none', () => {
    withStorage(() => {
      const one = drafts([blank, 2]),
        two = drafts([library, 1]);
      expect(keepStored(1, 'p1', one)).toBe(true);
      expect(keepStored(2, 'p2', two)).toBe(true);
      expect(readEditorDrafts(1, 'p1')).toEqual(one);
      expect(readEditorDrafts(2, 'p2')).toEqual(two);
      expect(readEditorDrafts(1, 'p2')).toEqual({});
    });
  });

  test('a change keeps the drafts another tab stored for other tanks', () => {
    withStorage(() => {
      const first = drafts([blank, 1]),
        second = drafts([library, 2]);
      // Two tabs of one profile, each with only the draft it made.
      expect(keepStored(1, 'p1', first)).toBe(true);
      expect(keepStored(1, 'p1', second)).toBe(true);
      expect(readEditorDrafts(1, 'p1')).toEqual({ ...first, ...second });
      expect(changeStoredDraft(1, 'p1', editorDraftKey(blank), null)).toBe(true);
      expect(readEditorDrafts(1, 'p1')).toEqual(second);
    });
  });

  test('forgetting the last draft removes the text', () => {
    withStorage((items) => {
      keepStored(1, 'p1', drafts([blank, 1]));
      expect(items.size).toBe(1);
      expect(changeStoredDraft(1, 'p1', editorDraftKey(blank), null)).toBe(true);
      expect(items.size).toBe(0);
      expect(removeEditorDrafts(1)).toBe(true);
    });
  });

  test('a device too small for the history stores the builds alone', () => {
    const key = editorDraftKey(blank),
      kept = { [key]: undone(edited(blank, 30), 5) },
      full = encodeEditorDrafts('p1', kept).length,
      small = encodeEditorDrafts('p1', kept, 1).length;
    expect(small).toBeLessThan(full);
    withStorage(() => {
      expect(keepStored(1, 'p1', kept)).toBe(true);
      const back = readEditorDrafts(1, 'p1')[key];
      expect(back.design).toEqual(kept[key].design);
      expect(back.history).toHaveLength(1);
      expect(back.redo).toEqual([]);
    }, small);
  });

  test('a device that holds nothing fails the write and throws nothing', () => {
    withStorage(() => {
      expect(keepStored(1, 'p1', drafts([blank, 1]))).toBe(false);
    }, 10);
    const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    Reflect.deleteProperty(globalThis, 'localStorage');
    try {
      expect(readEditorDrafts(1, 'p1')).toEqual({});
      expect(keepStored(1, 'p1', drafts([blank, 1]))).toBe(false);
      expect(removeEditorDrafts(1)).toBe(false);
    } finally {
      if (previous) Object.defineProperty(globalThis, 'localStorage', previous);
    }
  });

  test('deleting a profile deletes its drafts', () => {
    withStorage((items) => {
      const profile = { ...defaultProfile(), id: 'p1' };
      expect(saveSlot(1, profile)).toBe(true);
      keepStored(1, 'p1', drafts([blank, 1]));
      keepStored(2, 'p2', drafts([blank, 1]));
      const expected = slotExpectation(1) ?? { state: 'empty' as const };
      expect(deleteSlot(1, expected)).toEqual({ ok: true });
      expect(readEditorDrafts(1, 'p1')).toEqual({});
      expect(readEditorDrafts(2, 'p2')).not.toEqual({});
      expect([...items.keys()].some((key) => key.includes('editor-drafts.v1.1'))).toBe(false);
    });
  });
});
