import { expect, test } from 'bun:test';
import { withEditedTank } from '../src/game/core/editor-play';
import { STARTER } from '../src/game/data/catalog';
import type { TankDesign } from '../src/game/core/types';

// The tanks a quick-play run started from the editor holds (row F7): the tank being edited, saved
// or not, beside the library's.
const tank = (id: string, name: string): TankDesign => ({ ...STARTER, id, name });
const library = [tank('L1', 'One'), tank('L2', 'Two')];

test('with no edited tank the library is the same array', () => {
  expect(withEditedTank(library, null)).toBe(library);
});

test('an edited tank that is not saved comes first, and the library is whole', () => {
  const edited = tank('new', 'Fresh');
  const held = withEditedTank(library, edited);
  expect(held.map((held) => held.id)).toEqual(['new', 'L1', 'L2']);
  expect(held[0]).toBe(edited);
  // The profile's own list is left as it was.
  expect(library.map((held) => held.id)).toEqual(['L1', 'L2']);
});

test('an edited tank takes the place of its saved copy for the run, and only that', () => {
  const edited = tank('L2', 'Two, changed');
  const held = withEditedTank(library, edited);
  expect(held.map((held) => held.name)).toEqual(['Two, changed', 'One']);
  expect(library[1].name).toBe('Two');
});
