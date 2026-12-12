import { describe, expect, test } from 'bun:test';
import { editorDraftKey } from '../src/game/core/editor-session';
import {
  builtInRemixDraft,
  isRemixMark,
  remixDraftKey,
  remixLabel,
  stripBadRemixMark,
  withoutRemixMark,
  workshopRemixMark,
} from '../src/game/core/remix-mark';
import type { TankDesign } from '../src/game/core/types';
import { AVATARS, ENEMIES } from '../src/game/data/catalog';
import { EDITOR_NAME_MAX } from '../src/game/simulation/editor-save';

const enemy = ENEMIES[0];
const workshop = { kind: 'workshop', id: 'abc_DEF-1', version: 3, name: 'Soap Bomber' } as const;

describe('isRemixMark', () => {
  test('takes a built-in id and a Workshop id with a version and a name', () => {
    expect(isRemixMark({ kind: 'builtin', id: enemy.id })).toBe(true);
    expect(isRemixMark(workshop)).toBe(true);
  });
  test('refuses another shape, as the server does', () => {
    expect(isRemixMark(undefined)).toBe(false);
    expect(isRemixMark(null)).toBe(false);
    expect(isRemixMark([])).toBe(false);
    expect(isRemixMark('builtin')).toBe(false);
    expect(isRemixMark({ kind: 'builtin', id: 'nope' })).toBe(false);
    expect(isRemixMark({ kind: 'builtin', id: enemy.id, extra: 1 })).toBe(false);
    expect(isRemixMark({ kind: 'builtin', id: enemy.id, version: 1, name: 'x' })).toBe(false);
    expect(isRemixMark({ kind: 'other', id: enemy.id })).toBe(false);
    expect(isRemixMark({ ...workshop, version: 0 })).toBe(false);
    expect(isRemixMark({ ...workshop, version: 1.5 })).toBe(false);
    expect(isRemixMark({ ...workshop, version: '2' })).toBe(false);
    expect(isRemixMark({ ...workshop, name: '' })).toBe(false);
    expect(isRemixMark({ ...workshop, name: 'x'.repeat(101) })).toBe(false);
    expect(isRemixMark({ ...workshop, id: 'has space' })).toBe(false);
    expect(isRemixMark({ kind: 'workshop', id: 'abc', version: 1 })).toBe(false);
  });
});

describe('stripBadRemixMark', () => {
  test('drops a bad mark and keeps the tank', () => {
    const bad = { ...enemy, remixOf: { kind: 'builtin', id: 'nope' } };
    const fixed = stripBadRemixMark(bad);
    expect('remixOf' in fixed).toBe(false);
    expect(fixed.name).toBe(enemy.name);
  });
  test('leaves a good mark, no mark and a non-object as they are', () => {
    const good = { ...enemy, remixOf: workshop };
    expect(stripBadRemixMark(good)).toBe(good);
    expect(stripBadRemixMark(enemy)).toBe(enemy);
    expect(stripBadRemixMark(null)).toBeNull();
    expect(stripBadRemixMark('x')).toBe('x');
  });
});

describe('builtInRemixDraft', () => {
  test('is an unsaved copy named "<Name> Remix" with the mark', () => {
    const draft = builtInRemixDraft(enemy);
    expect(draft.id).toBe('new');
    expect(draft.sourceCode).toBeUndefined();
    expect(draft.name).toBe(`${enemy.name} Remix`.slice(0, EDITOR_NAME_MAX));
    expect(draft.remixOf).toEqual({ kind: 'builtin', id: enemy.id });
    expect(draft.classId).toBe(enemy.classId);
    expect(draft.avatar).toBe(enemy.avatar);
    expect(draft.parts).toEqual(enemy.parts);
    expect(draft.parts).not.toBe(enemy.parts);
  });
  test('has the player as author, or the built-in author with no name to give', () => {
    expect(builtInRemixDraft(enemy, '  Ann ').author).toBe('Ann');
    expect(builtInRemixDraft(enemy, '   ').author).toBe(enemy.author);
    expect(builtInRemixDraft(enemy).author).toBe(enemy.author);
  });
  test('keeps the Remix ending when the name is long, and the name within the limit', () => {
    const draft = builtInRemixDraft({ ...AVATARS[0], name: 'A'.repeat(EDITOR_NAME_MAX) });
    expect(draft.name.length).toBeLessThanOrEqual(EDITOR_NAME_MAX);
    expect(draft.name.endsWith(' Remix')).toBe(true);
  });
  test('does not change the built-in', () => {
    const before = structuredClone(enemy);
    builtInRemixDraft(enemy);
    expect(enemy).toEqual(before);
  });
});

describe('the marks', () => {
  test('workshopRemixMark names the exact version', () => {
    expect(workshopRemixMark('abc_DEF-1', 3, 'Soap Bomber')).toEqual(workshop);
  });
  test('remixLabel is the catalog name of a built-in and the stored name of a Workshop tank', () => {
    expect(remixLabel({ kind: 'builtin', id: enemy.id })).toBe(enemy.name);
    expect(remixLabel(workshop)).toBe('Soap Bomber');
  });
  test('withoutRemixMark strips the mark for an export', () => {
    const marked: TankDesign = { ...enemy, remixOf: workshop };
    expect('remixOf' in withoutRemixMark(marked)).toBe(false);
    expect(marked.remixOf).toBe(workshop);
    expect(withoutRemixMark(enemy)).toBe(enemy);
  });
});

describe('the remix draft key', () => {
  test('is remix:<built-in id> for a built-in remix, whatever its edits', () => {
    const draft = builtInRemixDraft(enemy);
    expect(remixDraftKey(draft)).toBe(`remix:${enemy.id}`);
    expect(editorDraftKey(draft)).toBe(`remix:${enemy.id}`);
    expect(editorDraftKey({ ...draft, name: 'Renamed' })).toBe(`remix:${enemy.id}`);
  });
  test('a saved remix and an ordinary tank keep their own key', () => {
    const saved: TankDesign = { ...builtInRemixDraft(enemy), id: 'L10000001' };
    expect(remixDraftKey(saved)).toBeNull();
    expect(editorDraftKey(saved)).not.toStartWith('remix:');
    expect(editorDraftKey(enemy)).not.toStartWith('remix:');
  });
});
