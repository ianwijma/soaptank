import { expect, test } from 'bun:test';
import { cardKey, PictureCache } from '../src/components/tank-card-renderer';
import { lookIdentity } from '../src/game/core/tank-build';
import { STARTER, AVATARS } from '../src/game/data/catalog';
import type { TankDesign } from '../src/game/core/types';
import { CARD_PICTURE_MAX_SCALE, cardPictureScale } from '../src/game/render/sharpness';

// Tank pictures are kept by the key of a design and a size. The pictures themselves are checked in
// the browser (`e2e/tank-cards.spec.ts`).

test('the key of a picture follows what the picture shows and the size', () => {
  const key = cardKey(STARTER, 110);
  expect(cardKey(STARTER, 110)).toBe(key);
  expect(cardKey({ parts: STARTER.parts.map((p) => ({ ...p })) }, 110)).toBe(key);
  // Not part of the picture: name, id, role, stats, part keys.
  const renamed: TankDesign = {
    ...STARTER,
    id: 'other',
    name: 'Renamed',
    avatar: false,
    life: 1,
    parts: STARTER.parts.map((p, i) => ({ ...p, key: `k${i}`, twin: '' })),
  };
  expect(cardKey(renamed, 110)).toBe(key);
  // The size is part of it.
  expect(cardKey(STARTER, 130)).not.toBe(key);
});

test('every change a card can show changes the key', () => {
  const base = cardKey(STARTER, 110),
    change = (edit: (p: TankDesign['parts'][number]) => Partial<TankDesign['parts'][number]>) =>
      cardKey(
        {
          parts: STARTER.parts.map((p, i) =>
            i === STARTER.parts.length - 1 ? { ...p, ...edit(p) } : p,
          ),
        },
        110,
      );
  const seen = new Set([
    base,
    change((p) => ({ type: p.type + 1 })),
    change((p) => ({ x: p.x + 1 })),
    change((p) => ({ y: p.y + 1 })),
    change((p) => ({ rotation: p.rotation + 1 })),
    change((p) => ({ scale: p.scale + 0.1 })),
    // A radius that moves the framing of the card.
    change((p) => ({ radius: p.radius + 500 })),
    cardKey({ parts: STARTER.parts.slice(1) }, 110),
    cardKey({ parts: [...STARTER.parts].reverse() }, 110),
  ]);
  expect(seen.size).toBe(9);
});

test('a radius that leaves the framing alone leaves the picture, and so the key, alone', () => {
  const part = { ...STARTER.parts[0], x: 0, y: 0, scale: 1 },
    withRadius = (radius: number) => cardKey({ parts: [{ ...part, radius }] }, 110);
  // Both sit inside the smallest extent a card frames (24 units).
  expect(withRadius(5)).toBe(withRadius(6));
  expect(withRadius(5)).not.toBe(withRadius(60));
});

test('the key is made from the look identity of the build, the framing scale and the size', () => {
  expect(cardKey(STARTER, 110)).toStartWith(`${lookIdentity(STARTER.parts)}/`);
  expect(cardKey(STARTER, 110)).toEndWith('@110');
  // A design the library would refuse (far away, no scale) still gets a key and a picture.
  const odd = { parts: [{ ...STARTER.parts[0], x: 9000, scale: 0 }] };
  expect(cardKey(odd, 110)).toBe(cardKey(odd, 110));
});

test('the built-in avatars have a key each', () => {
  const keys = new Set(AVATARS.map((tank) => cardKey(tank, 110)));
  expect(keys.size).toBe(AVATARS.length);
});

test('the cache forgets the picture asked for longest ago', () => {
  const cache = new PictureCache<string>(2);
  cache.set('a', 'A');
  cache.set('b', 'B');
  // Asking for `a` makes `b` the oldest.
  expect(cache.get('a')).toBe('A');
  cache.set('c', 'C');
  expect(cache.has('b')).toBe(false);
  expect(cache.get('a')).toBe('A');
  expect(cache.get('c')).toBe('C');
  expect(cache.size).toBe(2);
  // Setting a key again does not grow it.
  cache.set('c', 'C2');
  expect(cache.size).toBe(2);
  expect(cache.get('c')).toBe('C2');
});

// The picture is at least as large as the screen shows it (replaces the retired "the upgrade
// menu's tank pictures follow the shown size", which only looked at 1x and 2x).
test('a picture follows the screen: never below 2 pixels per pixel, 3 on a 3x screen', () => {
  const realWindow = (globalThis as { window?: unknown }).window;
  try {
    const scaleAt = (devicePixelRatio: number | undefined, layoutScale?: number) => {
      (globalThis as { window?: unknown }).window = { devicePixelRatio };
      return cardPictureScale(layoutScale);
    };
    expect(scaleAt(1)).toBe(2);
    expect(scaleAt(2)).toBe(2);
    expect(scaleAt(3)).toBe(3);
    // A screen denser than 3x is held to 3 (the cap of `canvasPixelRatio`); a broken value to 2.
    expect(scaleAt(4)).toBe(3);
    expect(scaleAt(NaN)).toBe(2);
    expect(scaleAt(undefined)).toBe(2);
    // A fractional ratio is stepped up to a quarter, never down.
    expect(scaleAt(2.625)).toBe(2.75);
    // The stage is shown larger than its pixels (the draw size): the card follows it.
    expect(scaleAt(1, 1.5)).toBe(2);
    expect(scaleAt(1, 2.5)).toBe(2.5);
    expect(scaleAt(2, 2)).toBe(4);
    expect(scaleAt(3, 2)).toBe(6);
    // Shrunk (a scaled-down panel): still the base. A huge screen is held to the most.
    expect(scaleAt(2, 0.7)).toBe(2);
    expect(scaleAt(3, 5)).toBe(CARD_PICTURE_MAX_SCALE);
    expect(scaleAt(1, 0)).toBe(2);
    // Without a layout scale the picture is drawn for the screen's own ratio.
    expect(scaleAt(3)).toBe(3);
  } finally {
    (globalThis as { window?: unknown }).window = realWindow;
  }
});
