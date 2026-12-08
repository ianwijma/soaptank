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

// The editor's Play (quick play, row F7) holds a build to the same rule as its arena test.
test('Play names what is missing in its own words, and takes a finished build', () => {
  const body = STARTER.parts.find((p) => Math.floor(p.type / 1000) === 1)!,
    gun = STARTER.parts.find((p) => Math.floor(p.type / 1000) > 1)!,
    design = { ...STARTER, parts: [] };
  expect(creatorSavePrerequisite(design, 'play')).toBe(
    'You must have at least 1 weapon to play an Avatar tank',
  );
  expect(creatorSavePrerequisite({ ...design, avatar: false }, 'play')).toBe(
    'You must have at least 1 bubble to play a tank',
  );
  expect(creatorSavePrerequisite({ ...design, parts: [body] }, 'play')).toContain('weapon');
  expect(creatorSavePrerequisite({ ...design, parts: [body, gun] }, 'play')).toBeNull();
});
