import { expect, test } from 'bun:test';
import { creatorSavePrerequisite, CREATOR_AUTHOR } from '../src/game/core/creator-save';
import { STARTER } from '../src/game/data/catalog';

// Moved from the old creator's `creator-alert` test (step 9, row E22): the save rule the editor's
// `editorSaveCheck` still calls.
test('Save validation checks avatar weapon before body using all non-body catalog categories', () => {
  const body = STARTER.parts.find((p) => Math.floor(p.type / 1000) === 1)!,
    design = { ...STARTER, parts: [] };
  expect(creatorSavePrerequisite(design)).toBe(
    'You must have at least 1 weapon to save an Avatar tank',
  );
  expect(creatorSavePrerequisite({ ...design, avatar: false })).toBe(
    'You must have at least 1 bubble to save a tank',
  );
  expect(creatorSavePrerequisite({ ...design, parts: [body] })).toContain('weapon');
  for (const type of [2001, 3001, 4001, 5001, 6001, 7001]) {
    const attachment = { ...body, type };
    expect(creatorSavePrerequisite({ ...design, parts: [attachment] })).toContain('bubble');
    expect(creatorSavePrerequisite({ ...design, parts: [body, attachment] })).toBeNull();
  }
  expect(CREATOR_AUTHOR).toBe('Soap Tank');
});
