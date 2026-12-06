import { describe, expect, test } from 'bun:test';
import {
  dropEditorDraft,
  editorDraftKey,
  keepEditorDraft,
  newEditorDraft,
  openEditorDraft,
  type EditorDrafts,
} from '../src/game/core/editor-session';
import type { TankDesign, TankPart } from '../src/game/core/types';
import { STARTER } from '../src/game/data/catalog';
import {
  acceptedEditorParts,
  appendEditorSnapshot,
  canRedoEditor,
  canUndoEditor,
  initialEditorSnapshots,
  recordEditorEdit,
  redoEditorStep,
  undoEditorSnapshot,
  undoEditorStep,
  type EditorTimeline,
} from '../src/game/simulation/editor-history';

const bubble: TankPart = {
  key: 'added',
  type: 1001,
  x: 20,
  y: 0,
  radius: 7,
  rotation: 0,
  scale: 1,
  twin: '',
};
const blank: TankDesign = { ...STARTER, id: 'new', name: 'New', avatar: false, parts: [] };
const library: TankDesign = { ...STARTER, id: 'L10000001', name: 'Minnow' };

/** The editor places one part on the draft of this tank. */
function edit(drafts: EditorDrafts, tank: TankDesign) {
  const draft = openEditorDraft(drafts, tank, tank.name),
    parts = [...draft.design.parts, bubble],
    history = appendEditorSnapshot(draft.history, parts);
  return keepEditorDraft(drafts, editorDraftKey(tank), {
    ...draft,
    design: { ...draft.design, parts },
    history,
  });
}

describe('editor session', () => {
  test('a tank with nothing kept starts as it always did', () => {
    const empty = openEditorDraft({}, blank, '');
    expect(empty.history).toEqual([[]]);
    const loaded = openEditorDraft({}, library, 'Minnow');
    expect(loaded.history).toEqual([[], library.parts]);
    expect(loaded.design).toEqual(library);
    expect(loaded.design).not.toBe(library);
    expect(loaded.saveName).toBe('Minnow');
  });

  test('opening the tank again gives the build and its undo history back', () => {
    const drafts = edit(edit({}, blank), blank),
      again = openEditorDraft(drafts, { ...blank }, '');
    expect(again.design.parts).toHaveLength(2);
    expect(again.history).toHaveLength(3);
    expect(acceptedEditorParts(undoEditorSnapshot(again.history))).toEqual([bubble]);
    // The tank it was opened on stays as it was.
    expect(again.base).toEqual(blank);
  });

  test('each tank has its own draft', () => {
    const drafts = edit(edit({}, blank), library);
    expect(openEditorDraft(drafts, blank, '').design.parts).toEqual([bubble]);
    expect(openEditorDraft(drafts, library, 'Minnow').design.parts).toHaveLength(
      library.parts.length + 1,
    );
  });

  test('two tanks that share an id keep a draft each', () => {
    const other = { ...library, name: 'Pike', parts: library.parts.slice(1) },
      drafts = edit(edit({}, library), other);
    expect(openEditorDraft(drafts, library, '').design.parts).toHaveLength(
      library.parts.length + 1,
    );
    expect(openEditorDraft(drafts, other, '').design.parts).toHaveLength(other.parts.length + 1);
  });

  test('a draft of another build under the same id is not taken up', () => {
    const drafts = edit({}, library),
      changed = { ...library, parts: library.parts.slice(1) };
    expect(openEditorDraft(drafts, changed, 'Minnow')).toEqual(newEditorDraft(changed, 'Minnow'));
  });

  test('a tank with nothing kept has nothing to redo', () => {
    expect(openEditorDraft({}, blank, '').redo).toEqual([]);
    expect(openEditorDraft({}, library, 'Minnow').redo).toEqual([]);
  });

  test('opening the tank again gives the redo list back too', () => {
    const draft = openEditorDraft(edit(edit({}, blank), blank), blank, ''),
      undone = undoEditorStep(draft),
      drafts = keepEditorDraft({}, editorDraftKey(blank), { ...draft, ...undone }),
      again = openEditorDraft(drafts, { ...blank }, '');
    expect(again.history).toHaveLength(2);
    expect(again.redo).toHaveLength(1);
    expect(acceptedEditorParts(redoEditorStep(again).history)).toHaveLength(2);
  });

  test('a dropped draft is gone and the others stay', () => {
    const drafts = dropEditorDraft(edit(edit({}, blank), library), editorDraftKey(blank));
    expect(Object.keys(drafts)).toEqual([editorDraftKey(library)]);
    expect(openEditorDraft(drafts, blank, '').history).toEqual([[]]);
  });
});

const at = (x: number): TankPart[] => [{ ...bubble, key: `p${x}`, x }];
/** A timeline after edits at x = 1 ... `edits`, from an empty build. */
function worked(edits: number): EditorTimeline {
  let timeline: EditorTimeline = { history: initialEditorSnapshots([]), redo: [] };
  for (let x = 1; x <= edits; x += 1) timeline = recordEditorEdit(timeline, at(x));
  return timeline;
}

describe('redo', () => {
  test('undo keeps what it took away, and redo puts it back in order', () => {
    const start = worked(3);
    expect(canUndoEditor(start)).toBe(true);
    expect(canRedoEditor(start)).toBe(false);
    const one = undoEditorStep(start),
      two = undoEditorStep(one);
    expect(acceptedEditorParts(one.history)).toEqual(at(2));
    expect(acceptedEditorParts(two.history)).toEqual(at(1));
    expect(two.redo).toEqual([at(3), at(2)]);
    const back = redoEditorStep(two);
    expect(acceptedEditorParts(back.history)).toEqual(at(2));
    expect(back.redo).toEqual([at(3)]);
    const all = redoEditorStep(back);
    expect(all).toEqual(start);
    expect(canRedoEditor(all)).toBe(false);
  });

  test('undo at the start and redo at the end change nothing', () => {
    const empty = worked(0);
    expect(canUndoEditor(empty)).toBe(false);
    expect(undoEditorStep(empty)).toBe(empty);
    expect(empty.redo).toEqual([]);
    const end = worked(2);
    expect(redoEditorStep(end)).toBe(end);
    // Undo all the way, redo all the way: the same history.
    let walked = end;
    while (canUndoEditor(walked)) walked = undoEditorStep(walked);
    expect(walked.history).toEqual(initialEditorSnapshots([]));
    expect(walked.redo).toHaveLength(2);
    while (canRedoEditor(walked)) walked = redoEditorStep(walked);
    expect(walked).toEqual(end);
  });

  test('any new edit clears the redo list, a no-op one too', () => {
    const undone = undoEditorStep(undoEditorStep(worked(3)));
    expect(undone.redo).toHaveLength(2);
    const edited = recordEditorEdit(undone, at(9));
    expect(edited.redo).toEqual([]);
    expect(acceptedEditorParts(edited.history)).toEqual(at(9));
    expect(edited.history).toHaveLength(undone.history.length + 1);
    const same = recordEditorEdit(undone, acceptedEditorParts(undone.history));
    expect(same.redo).toEqual([]);
    expect(canRedoEditor(same)).toBe(false);
  });

  test('the snapshots are not shared with the parts handed in', () => {
    const parts = at(1),
      timeline = recordEditorEdit(worked(0), parts);
    parts[0].x = 99;
    expect(acceptedEditorParts(timeline.history)).toEqual(at(1));
    const undone = undoEditorStep(timeline);
    expect(acceptedEditorParts(redoEditorStep(undone).history)).toEqual(at(1));
  });

  test('undo as the old editor does it still leaves no redo behind', () => {
    const history = appendEditorSnapshot(initialEditorSnapshots([]), at(1));
    expect(acceptedEditorParts(undoEditorSnapshot(history))).toEqual([]);
  });
});
