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
  undoEditorSnapshot,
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

  test('a dropped draft is gone and the others stay', () => {
    const drafts = dropEditorDraft(edit(edit({}, blank), library), editorDraftKey(blank));
    expect(Object.keys(drafts)).toEqual([editorDraftKey(library)]);
    expect(openEditorDraft(drafts, blank, '').history).toEqual([[]]);
  });
});
