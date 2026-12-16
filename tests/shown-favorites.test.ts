import { describe, expect, test } from 'bun:test';
import { AVATARS } from '../src/game/data/catalog';
import { shownFavorites, withoutSameTank } from '../src/game/core/tank-identity';
import type { TankDesign } from '../src/game/core/types';

// Decision 179: a favourite on a hidden copy counts for the copy that is shown.

const builtIn = AVATARS.find((t) => t.id === 'A10000060')!;
const other = AVATARS.find((t) => t.id === 'A10000068')!;
const copy = (id: string): TankDesign => ({
  ...builtIn,
  id,
  name: 'My copy',
  sourceCode: undefined,
});

describe('shownFavorites', () => {
  test('a favourite on a hidden subscription maps to the kept own copy', () => {
    const own = copy('L10000001'),
      hidden = copy('workshop:abc');
    expect(shownFavorites(['workshop:abc'], [own, hidden], [own])).toEqual(['L10000001']);
  });

  test('a favourite on a built-in maps to an identical library copy', () => {
    const own = copy('L10000001');
    expect(shownFavorites([builtIn.id], [builtIn, own], [own])).toEqual(['L10000001']);
  });

  test('a shown favourite stays, an unknown one is dropped, order kept, no doubles', () => {
    const own = copy('L10000001'),
      hidden = copy('L10000002');
    expect(
      shownFavorites(
        ['gone', other.id, 'L10000002', 'L10000001', other.id],
        [own, hidden, other],
        [own, other],
      ),
    ).toEqual([other.id, 'L10000001']);
  });
});

describe('withoutSameTank', () => {
  test('un-favouriting the kept copy removes the hidden one too', () => {
    const own = copy('L10000001'),
      hidden = copy('workshop:abc');
    expect(
      withoutSameTank(['workshop:abc', other.id, 'L10000001'], own, [own, hidden, other]),
    ).toEqual([other.id]);
  });
});
