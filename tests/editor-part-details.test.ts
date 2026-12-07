import { expect, test } from 'bun:test';
import { partDetails } from '../src/game/core/editor-part-details';
import { PARTS, partById } from '../src/game/data/catalog';

// Decision 158: the right dock tells a part's damage, description and complexity, in the game
// data's own words (the texts the old creator showed on a hover).
test('the details of a part are the game data texts and its complexity', () => {
  expect(partDetails(partById(2001)!)).toEqual({
    damage: 'Damage: 1',
    summary: 'Your standard weapon.',
    flavor: expect.stringContaining('The Basic Cannon is unwavering'),
    complexity: 'Adds 1 BP',
  });
});

test('a part without a damage line or without a summary leaves it out; no BP adds nothing', () => {
  const none = partDetails({ damageText: '  ', summary: '', flavor: 'A story.', bp: 0 });
  expect(none).toEqual({
    damage: null,
    summary: null,
    flavor: 'A story.',
    complexity: 'Adds nothing',
  });
  // Several parts of the catalog have no damage line or no summary: the dock must cope.
  expect(PARTS.some((p) => !p.damageText)).toBe(true);
  expect(PARTS.some((p) => !p.summary)).toBe(true);
});

test('every part tells its complexity and has a description of some kind', () => {
  for (const part of PARTS) {
    const details = partDetails(part);
    expect(details.complexity).toBe(part.bp > 0 ? `Adds ${part.bp} BP` : 'Adds nothing');
    expect(details.summary ?? details.flavor).not.toBeNull();
  }
});
