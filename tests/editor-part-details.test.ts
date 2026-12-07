import { expect, test } from 'bun:test';
import { partDetails } from '../src/game/core/editor-part-details';
import { PARTS, partById } from '../src/game/data/catalog';

// Decision 158: the right dock tells a part's damage, description and complexity, in the game
// data's own words (the texts the old creator showed on a hover).
test('the details of a part are the game data texts and its complexity', () => {
  expect(partDetails(partById(2001)!)).toEqual({
    damage: { label: 'Damage', value: '1' },
    summary: 'Your standard weapon.',
    flavor: expect.stringContaining('The Basic Cannon is unwavering'),
    complexity: 'Adds 1 BP',
  });
});

test('the damage line is split at its colon, so a special reads as a special', () => {
  const of = (damageText: string) =>
    partDetails({ damageText, summary: 's', flavor: 'f', bp: 1 }).damage;
  expect(of('Damage: 3 per bullet')).toEqual({ label: 'Damage', value: '3 per bullet' });
  expect(of('Special: Pushes enemies away')).toEqual({
    label: 'Special',
    value: 'Pushes enemies away',
  });
  expect(of('Area Damage: 25')).toEqual({ label: 'Area Damage', value: '25' });
  expect(of('Constant')).toEqual({ label: 'Damage', value: 'Constant' });
  // Every damage line of the catalog gives a label and a value.
  for (const part of PARTS.filter((p) => p.damageText.trim())) {
    const line = of(part.damageText)!;
    expect(line.label.length).toBeGreaterThan(0);
    expect(line.value.length).toBeGreaterThan(0);
  }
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
    expect(details.complexity).toMatch(/^Adds (\d+ BP|nothing)$/);
    expect(details.summary ?? details.flavor).not.toBeNull();
  }
  // The words are pinned in the tests above (the Basic Cannon adds 1 BP; a bp of 0 adds nothing).
});
