import { afterEach, expect, test } from 'bun:test';
import {
  cardKey,
  PictureCache,
  paintShapes,
  TankCardRenderer,
} from '../src/components/tank-card-renderer';
import { lookIdentity } from '../src/game/core/tank-build';
import { STARTER, AVATARS } from '../src/game/data/catalog';
import type { TankDesign } from '../src/game/core/types';
import { CARD_PICTURE_MAX_SCALE, cardPictureScale } from '../src/game/render/sharpness';
import { tankShapes } from '../src/game/render/tank-shapes';

// The card renderer keeps its pictures by the key of a design and a size, and draws every card on
// one canvas. The pictures themselves are checked in the browser (`e2e/tank-cards.spec.ts`).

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

interface FakeCanvas {
  width: number;
  height: number;
  contexts: number;
  getContext: (kind: string) => unknown;
  toDataURL: () => string;
}
const real = (globalThis as { document?: unknown }).document;
const made: FakeCanvas[] = [];
const calls: string[] = [];
function installDocument() {
  made.length = 0;
  calls.length = 0;
  const context = new Proxy(
    {},
    {
      get:
        (_, name: string) =>
        (...args: unknown[]) => {
          calls.push(name === 'ellipse' ? `ellipse ${args.slice(0, 4).join(' ')}` : name);
        },
      set: () => true,
    },
  );
  (globalThis as { document?: unknown }).document = {
    createElement: (tag: string) => {
      expect(tag).toBe('canvas');
      const canvas: FakeCanvas = {
        width: 0,
        height: 0,
        contexts: 0,
        getContext: () => {
          canvas.contexts++;
          return context;
        },
        toDataURL: () => `data:image/png;n=${calls.length}`,
      };
      made.push(canvas);
      return canvas;
    },
  };
}
afterEach(() => {
  (globalThis as { document?: unknown }).document = real;
});

test('every card is drawn on the one canvas, and a picture asked for twice is drawn once', () => {
  installDocument();
  const renderer = new TankCardRenderer();
  expect(made).toHaveLength(0);
  const first = renderer.picture(STARTER, 110);
  expect(made).toHaveLength(1);
  expect(made[0].width).toBe(220);
  expect(renderer.picture(STARTER, 110)).toBe(first);
  expect(renderer.drawn).toBe(1);
  // The first avatars may look like the starter: those come from the cache.
  const others = new Set(AVATARS.slice(0, 5).map((tank) => cardKey(tank, 110)));
  others.delete(cardKey(STARTER, 110));
  for (const tank of AVATARS.slice(0, 5)) renderer.picture(tank, 110);
  expect(renderer.drawn).toBe(1 + others.size);
  renderer.picture(STARTER, 130);
  expect(renderer.drawn).toBe(2 + others.size);
  // Still the one canvas, and the size of the last draw.
  expect(made).toHaveLength(1);
  expect(made[0].width).toBe(260);
});

// The picture is at least as large as the screen shows it (replaces the retired "the upgrade
// menu's tank pictures follow the shown size", which only looked at 1x and 2x).
test('a picture follows the screen: never below 2 pixels per pixel, 3 on a 3x screen', () => {
  const realWindow = (globalThis as { window?: unknown }).window;
  try {
    installDocument();
    const renderer = new TankCardRenderer();
    // A new size each time, so that nothing comes from the cache.
    let size = 100;
    const widthAt = (devicePixelRatio: number | undefined, layoutScale?: number) => {
      (globalThis as { window?: unknown }).window = { devicePixelRatio };
      size += 12; // a multiple of 4, so that a quarter step makes whole pixels
      renderer.picture(STARTER, size, cardPictureScale(layoutScale));
      return made[0].width / size;
    };
    expect(widthAt(1)).toBe(2);
    expect(widthAt(2)).toBe(2);
    expect(widthAt(3)).toBe(3);
    // A screen denser than 3x is held to 3 (the cap of `canvasPixelRatio`); a broken value to 2.
    expect(widthAt(4)).toBe(3);
    expect(widthAt(NaN)).toBe(2);
    expect(widthAt(undefined)).toBe(2);
    // A fractional ratio is stepped up to a quarter, never down.
    expect(widthAt(2.625)).toBe(2.75);
    // The stage is shown larger than its pixels (the draw size): the card follows it.
    expect(widthAt(1, 1.5)).toBe(2);
    expect(widthAt(1, 2.5)).toBe(2.5);
    expect(widthAt(2, 2)).toBe(4);
    expect(widthAt(3, 2)).toBe(6);
    // Shrunk (a scaled-down panel): still the base. A huge screen is held to the most.
    expect(widthAt(2, 0.7)).toBe(2);
    expect(widthAt(3, 5)).toBe(CARD_PICTURE_MAX_SCALE);
    expect(widthAt(1, 0)).toBe(2);
    // Without a layout scale the picture is drawn for the screen's own ratio.
    (globalThis as { window?: unknown }).window = { devicePixelRatio: 3 };
    renderer.picture(STARTER, 55);
    expect(made[0].width).toBe(165);
  } finally {
    (globalThis as { window?: unknown }).window = realWindow;
  }
});

test('the same card on another screen is drawn again, and the old picture stays', () => {
  const realWindow = (globalThis as { window?: unknown }).window;
  try {
    installDocument();
    const renderer = new TankCardRenderer();
    const at = (devicePixelRatio: number) => {
      (globalThis as { window?: unknown }).window = { devicePixelRatio };
      return renderer.picture(STARTER, 110);
    };
    at(2);
    expect(renderer.drawn).toBe(1);
    at(3);
    expect(renderer.drawn).toBe(2);
    // Back on the first screen: the picture drawn for it is still there.
    at(2);
    at(3);
    expect(renderer.drawn).toBe(2);
  } finally {
    (globalThis as { window?: unknown }).window = realWindow;
  }
});

test('a leaf is drawn as ellipses under its own matrix, back to front', () => {
  installDocument();
  const shapes = tankShapes(STARTER);
  expect(shapes.length).toBeGreaterThan(0);
  paintShapes(made.length ? (made[0].getContext('2d') as never) : makeContext(), shapes, 110, 2);
  const ellipses = calls.filter((c) => c.startsWith('ellipse')).length;
  expect(ellipses).toBe(
    shapes.reduce((n, s) => n + s.ellipses.filter((e) => e.rx > 0 && e.ry > 0).length, 0),
  );
  // One transform per leaf, after the base one.
  expect(calls.filter((c) => c === 'transform')).toHaveLength(shapes.length);
});

/** A clock the test turns by hand. */
function manualClock() {
  let next = 1;
  const waiting = new Map<number, (now: number) => void>();
  return {
    clock: {
      request: (tick: (now: number) => void) => {
        waiting.set(next, tick);
        return next++;
      },
      cancel: (id: number) => void waiting.delete(id),
    },
    pending: () => waiting.size,
    /** Time passes: the tick that is waiting runs at `now`. */
    at(now: number) {
      const [id, tick] = [...waiting][0];
      waiting.delete(id);
      tick(now);
    },
  };
}

test('a tank plays one picture per frame of the art, and stops when told', () => {
  installDocument();
  const renderer = new TankCardRenderer(),
    time = manualClock(),
    pictures: string[] = [];
  let ended = 0;
  const stop = renderer.play(
    STARTER,
    110,
    (src) => pictures.push(src),
    () => ended++,
    time.clock,
  );
  // The first tick only starts the clock; the art is at its first frame, the still picture.
  time.at(0);
  expect(pictures).toHaveLength(0);
  // Less than a frame later nothing is drawn. A frame is a thirtieth of a second.
  time.at(20);
  expect(pictures).toHaveLength(0);
  time.at(40);
  expect(pictures).toHaveLength(1);
  // A stall steps on by a few frames but draws one picture, and never more than 100 ms of it.
  time.at(2000);
  expect(pictures).toHaveLength(2);
  expect(made).toHaveLength(1);
  expect(ended).toBe(0);
  stop();
  stop();
  expect(ended).toBe(1);
  expect(time.pending()).toBe(0);
  // Playing does not fill the cache.
  expect(renderer.drawn).toBe(0);
});

test('only one tank plays at a time: a new one ends the one before', () => {
  installDocument();
  const renderer = new TankCardRenderer(),
    time = manualClock(),
    ended: string[] = [];
  renderer.play(
    STARTER,
    110,
    () => {},
    () => ended.push('first'),
    time.clock,
  );
  const stopSecond = renderer.play(
    AVATARS[1],
    110,
    () => {},
    () => ended.push('second'),
    time.clock,
  );
  expect(ended).toEqual(['first']);
  expect(time.pending()).toBe(1);
  stopSecond();
  expect(ended).toEqual(['first', 'second']);
  expect(time.pending()).toBe(0);
});

test('an onEnd that starts another tank does not leave two tanks playing', () => {
  installDocument();
  const renderer = new TankCardRenderer(),
    time = manualClock();
  let third: (() => void) | undefined;
  renderer.play(
    STARTER,
    110,
    () => {},
    () => {
      third = renderer.play(
        AVATARS[2],
        110,
        () => {},
        () => {},
        time.clock,
      );
    },
    time.clock,
  );
  const second = renderer.play(
    AVATARS[1],
    110,
    () => {},
    () => {},
    time.clock,
  );
  // The second ended the first; the first's onEnd started the third, which ended the second.
  expect(time.pending()).toBe(1);
  third!();
  expect(time.pending()).toBe(0);
  second();
  expect(time.pending()).toBe(0);
});

function makeContext(): CanvasRenderingContext2D {
  const canvas = (globalThis as unknown as { document: Document }).document.createElement('canvas');
  return canvas.getContext('2d')!;
}
