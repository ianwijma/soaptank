import { beforeEach, expect, test } from 'bun:test';
import {
  askPhotorealPicture,
  PhotorealPictures,
  pictureKey,
  type PictureMaker,
  type PictureTimers,
} from '../src/components/photoreal-pictures';
import { photorealWanted, type PhotorealMode } from '../src/game/core/photoreal-switch';
import type { Look, TankDesign } from '../src/game/core/types';
import { AVATARS } from '../src/game/data/catalog';
import { photorealFailed, resetPhotorealSwitch } from '../src/game/services/photoreal-store';
import { CARD_FRAME_MS, type CardClock } from '../src/components/tank-card-renderer';
import { TankPose, tankBubbles, tankShapes } from '../src/game/render/tank-shapes';

// Decision 237: the photoreal pictures of the tank choosers. The queue and the cache are tested
// here with a stand-in maker (no WebGL).

const [one, two, three] = AVATARS.filter((t) => t.parts.some((p) => p.type >= 2000)) as [
  TankDesign,
  TankDesign,
  TankDesign,
];

// Another test file may have marked the game as failed in the same process.
beforeEach(() => {
  resetPhotorealSwitch();
  delete (globalThis as { sessionStorage?: unknown }).sessionStorage;
});

/** Timers the test fires by hand. */
function timers() {
  let next = 1;
  const pending = new Map<number, { run: () => void; ms: number }>();
  const api: PictureTimers = {
    set: (run, ms) => {
      pending.set(next, { run, ms });
      return next++;
    },
    clear: (handle) => void pending.delete(handle as number),
  };
  return {
    api,
    /** Fires the timers that wait `ms` milliseconds. */
    fire(ms: number) {
      for (const [id, t] of [...pending]) {
        if (t.ms !== ms) continue;
        pending.delete(id);
        t.run();
      }
    },
    count: () => pending.size,
  };
}

const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

function fixture(options: { fail?: (design: TankDesign) => boolean; hang?: boolean } = {}) {
  const log: string[] = [];
  let running = 0,
    mostRunning = 0,
    made = 0,
    released = 0,
    loads = 0;
  const maker: PictureMaker = {
    async render(design, size, scale) {
      running++;
      mostRunning = Math.max(mostRunning, running);
      log.push(design.id);
      await tick();
      running--;
      if (options.hang) return new Promise<string>(() => {});
      if (options.fail?.(design)) throw new Error('draw failed');
      return `data:${design.id}@${size}x${scale}#${++made}`;
    },
    release() {
      released++;
    },
  };
  const t = timers();
  const pictures = new PhotorealPictures(
    async () => {
      loads++;
      return maker;
    },
    5000,
    10000,
    t.api,
  );
  return {
    pictures,
    t,
    log,
    stats: () => ({ mostRunning, made, released, loads }),
  };
}

test('the key reads the look, the size and the pixels per card pixel', () => {
  const renamed: TankDesign = { ...one, name: 'Other', id: 'X' };
  expect(pictureKey(one, 72, 2)).toBe(pictureKey(renamed, 72, 2));
  expect(pictureKey(one, 72, 2)).not.toBe(pictureKey(one, 36, 2));
  expect(pictureKey(one, 72, 2)).not.toBe(pictureKey(one, 72, 1));
  expect(pictureKey(one, 72, 2)).not.toBe(pictureKey(two, 72, 2));
});

test('equal asks at the same time draw once; the picture is then kept', async () => {
  const f = fixture();
  const [a, b] = await Promise.all([
    f.pictures.request(one, 72, 2),
    f.pictures.request(one, 72, 2),
  ]);
  expect(a).toBe(b);
  expect(f.log).toEqual([one.id]);
  expect(f.pictures.peek(one, 72, 2)).toBe(a!);
  await f.pictures.request(one, 72, 2);
  expect(f.log).toEqual([one.id]);
  expect(f.stats().loads).toBe(1);
});

test('pictures are drawn one at a time, in the order asked', async () => {
  const f = fixture();
  const out = await Promise.all([
    f.pictures.request(two, 72, 2),
    f.pictures.request(one, 72, 2),
    f.pictures.request(three, 36, 2),
  ]);
  expect(f.log).toEqual([two.id, one.id, three.id]);
  expect(f.stats().mostRunning).toBe(1);
  expect(out.every((src) => typeof src === 'string')).toBe(true);
});

test('a picture that fails gives null and is not tried again; the next one still comes', async () => {
  const f = fixture({ fail: (d) => d.id === one.id });
  expect(await f.pictures.request(one, 72, 2)).toBeNull();
  expect(await f.pictures.request(one, 72, 2)).toBeNull();
  expect(f.log).toEqual([one.id]);
  // The renderer that failed was let go; the next ask makes a new one.
  expect(f.stats().released).toBe(1);
  expect(await f.pictures.request(two, 72, 2)).toContain(two.id);
  expect(f.stats().loads).toBe(2);
});

test('a renderer that cannot start gives null for every ask without trying again', async () => {
  let loads = 0;
  const pictures = new PhotorealPictures(async () => {
    loads++;
    throw new Error('no WebGL2');
  });
  const out = await Promise.all([
    pictures.request(one, 72, 2),
    pictures.request(two, 72, 2),
    pictures.request(three, 72, 2),
  ]);
  expect(out).toEqual([null, null, null]);
  expect(await pictures.request(one, 24, 2)).toBeNull();
  expect(loads).toBe(1);
  expect(pictures.holding).toBe(false);
});

/** An error as the maker throws it for a device that cannot draw. */
const deviceError = (message: string) => Object.assign(new Error(message), { device: true });

test('no WebGL2 or a lost context answers null and never marks the game as failed', async () => {
  const noGl = new PhotorealPictures(
    async () => {
      throw deviceError('no WebGL2');
    },
    5000,
    10000,
  );
  expect(await noGl.request(one, 72, 2)).toBeNull();
  expect(await noGl.request(two, 72, 2)).toBeNull();
  expect(photorealFailed()).toBe(false);
  const lost = fixture({ fail: () => true }),
    losing = new PhotorealPictures(
      async () => ({
        render: async () => {
          throw deviceError('GL context lost');
        },
        release() {},
      }),
      5000,
      10000,
      lost.t.api,
    );
  expect(await losing.request(one, 72, 2)).toBeNull();
  expect(photorealFailed()).toBe(false);
  const other = new PhotorealPictures(
    async () => ({
      render: async () => {
        throw new Error('some other error');
      },
      release() {},
    }),
    5000,
    10000,
    lost.t.api,
  );
  expect(await other.request(one, 72, 2)).toBeNull();
  expect(photorealFailed()).toBe(false);
});

test('the live chooser maker, without WebGL2, answers null and does not mark the game as failed', async () => {
  const { livePictures } = await import('../src/components/photoreal-pictures-live');
  expect(await livePictures.request(one, 72, 2)).toBeNull();
  expect(photorealFailed()).toBe(false);
});

test('a shader that does not compile does not mark the game as failed', async () => {
  const pictures = new PhotorealPictures(
    async () => {
      throw new Error('film shader failed: compile error');
    },
    5000,
    10000,
  );
  expect(await pictures.request(one, 72, 2)).toBeNull();
  expect(await pictures.request(two, 72, 2)).toBeNull();
  expect(photorealFailed()).toBe(false);
});

test('a maker that takes too long to start does not mark the game as failed', async () => {
  const t = timers(),
    pictures = new PhotorealPictures(() => new Promise<PictureMaker>(() => {}), 5000, 10000, t.api);
  const asked = pictures.request(one, 72, 2);
  await tick();
  t.fire(5000);
  expect(await asked).toBeNull();
  expect(photorealFailed()).toBe(false);
});

test('a lost context: the queued pictures get null, no new renderer is made, the game is not marked', async () => {
  let makers = 0,
    released = 0;
  const pictures = new PhotorealPictures(
    async () => {
      makers++;
      return {
        render: async () => {
          throw deviceError('GL context lost');
        },
        release: () => void released++,
      };
    },
    5000,
    10000,
    timers().api,
  );
  const out = await Promise.all([pictures.request(one, 72, 2), pictures.request(two, 72, 2)]);
  expect(out).toEqual([null, null]);
  expect(photorealFailed()).toBe(false);
  expect(makers).toBe(1);
  expect(released).toBe(1);
  // Later asks are answered at once, without a renderer.
  expect(await pictures.request(three, 72, 2)).toBeNull();
  expect(makers).toBe(1);
  expect(photorealFailed()).toBe(false);
});

test('the chooser gate follows the look: Classic never asks, so never loads the live module', async () => {
  let loaded = 0;
  const load = async () => {
    loaded++;
    return fixture().pictures;
  };
  const rows: [PhotorealMode, Look, boolean, boolean][] = [
    ['auto', 'classic', false, false],
    ['auto', 'new', false, true],
    ['auto', 'new', true, false],
    ['off', 'new', false, false],
    ['test', 'classic', false, false],
    ['test', 'new', false, true],
  ];
  for (const [mode, look, failed, expected] of rows) {
    const before = loaded;
    const picture = await askPhotorealPicture(
      photorealWanted(mode, look, failed),
      load,
      one,
      72,
      2,
    );
    expect([mode, look, failed, loaded - before, picture !== null]).toEqual([
      mode,
      look,
      failed,
      expected ? 1 : 0,
      expected,
    ]);
  }
});

test('a picture that takes too long gives null and drops the renderer', async () => {
  const f = fixture({ hang: true });
  const asked = f.pictures.request(one, 72, 2);
  await tick();
  await tick();
  f.t.fire(5000);
  expect(await asked).toBeNull();
  expect(f.stats().released).toBe(1);
  expect(f.pictures.holding).toBe(false);
});

test('the renderer is let go when idle, and made again on the next ask', async () => {
  const f = fixture();
  await f.pictures.request(one, 72, 2);
  expect(f.pictures.holding).toBe(true);
  f.t.fire(10000);
  expect(f.pictures.holding).toBe(false);
  expect(f.stats().released).toBe(1);
  // The kept picture needs no renderer.
  expect(await f.pictures.request(one, 72, 2)).toContain(one.id);
  expect(f.stats().loads).toBe(1);
  expect(await f.pictures.request(two, 72, 2)).toContain(two.id);
  expect(f.stats().loads).toBe(2);
});

test('a new ask cancels the idle release; hiding the page releases at once', async () => {
  const f = fixture();
  await f.pictures.request(one, 72, 2);
  const asked = f.pictures.request(two, 72, 2);
  f.t.fire(10000);
  await asked;
  expect(f.stats().released).toBe(0);
  f.pictures.release();
  expect(f.stats().released).toBe(1);
  expect(f.pictures.holding).toBe(false);
});

test('with the switch off the photoreal code is never loaded or asked', async () => {
  let loaded = 0;
  const load = async () => {
    loaded++;
    return fixture().pictures;
  };
  expect(await askPhotorealPicture(false, load, one, 72, 2)).toBeNull();
  expect(loaded).toBe(0);
  expect(await askPhotorealPicture(true, load, one, 72, 2)).toContain(one.id);
  expect(loaded).toBe(1);
  // A load that throws is the old picture, not an error.
  expect(
    await askPhotorealPicture(
      true,
      async () => {
        throw new Error('chunk failed');
      },
      one,
      72,
      2,
    ),
  ).toBeNull();
});

test('the bubbles of a tank are those of its drawn leaves, part by part', () => {
  for (const design of [one, two, three]) {
    const bubbles = tankBubbles(design);
    expect(bubbles.length).toBeGreaterThan(0);
    const partsDrawn = new Set(tankShapes(design).map((shape) => shape.part));
    for (const key of partsDrawn)
      expect(bubbles.some((b) => design.parts[b.part]!.key === key)).toBe(true);
    for (const b of bubbles) {
      expect(b.r).toBeGreaterThan(0);
      expect(b.type).toBe(design.parts[b.part]!.type);
      expect(b.alpha).toBeGreaterThan(0);
    }
    // The order is the design's.
    const order = bubbles.map((b) => b.part);
    expect(order).toEqual([...order].sort((a, b) => a - b));
  }
});

test('polish 1: thickenPixels lifts a faint film and leaves empty and solid pixels alone', async () => {
  const { thickenPixels, isDeviceFailure, DeviceFailureError } =
    await import('../src/game/render/photoreal/thumbnail');
  // The maker's device errors carry the flag the queue reads; others do not.
  expect(isDeviceFailure(new DeviceFailureError('no WebGL2'))).toBe(true);
  expect(isDeviceFailure(new Error('film shader failed: x'))).toBe(false);
  expect(isDeviceFailure(deviceError('x'))).toBe(true);
  const out = thickenPixels(
    new Uint8ClampedArray([100, 150, 255, 40, 9, 9, 9, 0, 20, 30, 40, 255]),
  );
  expect(out[3]!).toBeGreaterThan(40 * 1.5);
  expect([out[4], out[7]]).toEqual([9, 0]);
  expect([out[8], out[9], out[10], out[11]]).toEqual([20, 30, 40, 255]);
});

test('decision 270: a picture is fitted and centred on the real bounds of its bubbles', async () => {
  const { pictureFrame } = await import('../src/game/render/photoreal/thumbnail');
  for (const avatar of AVATARS.slice(0, 8)) {
    const design = { parts: avatar.parts } as Pick<TankDesign, 'parts'>;
    for (const size of [24, 36, 72, 130]) {
      const { fit, cx, cy } = pictureFrame(design, size);
      expect(fit).toBeGreaterThan(0);
      expect(fit).toBeLessThanOrEqual(1.5);
      let minX = Infinity,
        maxX = -Infinity,
        minY = Infinity,
        maxY = -Infinity;
      for (const b of tankBubbles(design)) {
        minX = Math.min(minX, (b.x - cx - b.r) * fit);
        maxX = Math.max(maxX, (b.x - cx + b.r) * fit);
        minY = Math.min(minY, (b.y - cy - b.r) * fit);
        maxY = Math.max(maxY, (b.y - cy + b.r) * fit);
      }
      // Inside the box and centred in it.
      expect(maxX).toBeLessThanOrEqual(size / 2);
      expect(minX).toBeGreaterThanOrEqual(-size / 2);
      expect(maxY).toBeLessThanOrEqual(size / 2);
      expect(minY).toBeGreaterThanOrEqual(-size / 2);
      expect(Math.abs(minX + maxX)).toBeLessThan(1e-6);
      expect(Math.abs(minY + maxY)).toBeLessThan(1e-6);
      // The longer side is the box less the 5 px margin each side, unless the 1.5 cap holds it back.
      if (fit < 1.5) expect(Math.max(maxX - minX, maxY - minY)).toBeCloseTo(size - 10, 6);
    }
  }
});

test('decision 272: the pose gives the bubbles of the still at frame 1, and others once it moves', () => {
  let moved = 0;
  for (const design of AVATARS) {
    const pose = new TankPose(design),
      still = tankBubbles(design);
    expect(pose.bubbles()).toEqual(still);
    for (let i = 0; i < 40; i++) pose.step();
    expect(pose.bubbles().length).toBe(still.length);
    if (JSON.stringify(pose.bubbles()) !== JSON.stringify(still)) moved++;
  }
  // Some built-in tank has a part whose art moves.
  expect(moved).toBeGreaterThan(0);
});

/** A clock the test ticks by hand. */
function fakeClock() {
  let now = 0,
    next = 1;
  const ticks = new Map<number, (now: number) => void>();
  const clock: CardClock = {
    request: (tick) => {
      ticks.set(next, tick);
      return next++;
    },
    cancel: (id) => void ticks.delete(id),
  };
  return {
    clock,
    live: () => ticks.size,
    /** Moves the clock on by `ms` and runs the tick that waits. */
    advance(ms = CARD_FRAME_MS + 1) {
      now += ms;
      for (const [id, tick] of [...ticks]) {
        ticks.delete(id);
        tick(now);
      }
    },
  };
}

/** A maker that can play: it records the frames it was asked for. */
function playFixture() {
  const frames: number[] = [];
  const maker: PictureMaker = {
    async render(design, size, scale) {
      return `data:${design.id}@${size}x${scale}`;
    },
    frame(_design, _size, _scale, bubbles) {
      frames.push(bubbles.length);
      return { width: 1, height: 1, data: new Uint8ClampedArray(4) } as unknown as ImageData;
    },
    release() {},
  };
  let released = 0;
  const t = timers();
  const pictures = new PhotorealPictures(
    async () => ({
      ...maker,
      release() {
        released++;
      },
    }),
    5000,
    10000,
    t.api,
  );
  return { pictures, t, frames, released: () => released };
}

test('decision 272: a play delivers frames at 30 fps from the second frame', async () => {
  const f = playFixture(),
    c = fakeClock(),
    got: ImageData[] = [];
  f.pictures.play(
    one,
    72,
    2,
    (image) => got.push(image),
    () => {},
    c.clock,
  );
  await tick();
  expect(c.live()).toBe(1);
  c.advance();
  expect(got.length).toBe(0);
  c.advance();
  c.advance();
  expect(got.length).toBe(2);
  // Less than a frame later: nothing yet.
  c.advance(5);
  expect(got.length).toBe(2);
  // A long stall steps at most 100 ms worth of frames (3), drawn once.
  c.advance(5000);
  expect(got.length).toBe(3);
  expect(f.frames.every((n) => n > 0)).toBe(true);
});

test('decision 272: a second play stops the first; each ends once; stop ends once', async () => {
  const f = playFixture(),
    c = fakeClock(),
    ends: string[] = [];
  const stopFirst = f.pictures.play(
    one,
    72,
    2,
    () => {},
    () => ends.push('first'),
    c.clock,
  );
  await tick();
  const stopSecond = f.pictures.play(
    two,
    72,
    2,
    () => {},
    () => ends.push('second'),
    c.clock,
  );
  expect(ends).toEqual(['first']);
  await tick();
  // Only the second loop is alive.
  expect(c.live()).toBe(1);
  stopFirst();
  expect(ends).toEqual(['first']);
  stopSecond();
  stopSecond();
  expect(ends).toEqual(['first', 'second']);
  expect(c.live()).toBe(0);
});

test('decision 272: no idle release while playing; the idle timer is armed again after', async () => {
  const f = playFixture(),
    c = fakeClock();
  await f.pictures.request(one, 72, 2);
  const stop = f.pictures.play(
    one,
    72,
    2,
    () => {},
    () => {},
    c.clock,
  );
  await tick();
  f.t.fire(10000);
  expect(f.released()).toBe(0);
  expect(f.pictures.holding).toBe(true);
  stop();
  f.t.fire(10000);
  expect(f.released()).toBe(1);
  expect(f.pictures.holding).toBe(false);
});

test('decision 272: a renderer that cannot start ends the play with no frame', async () => {
  const pictures = new PhotorealPictures(async () => {
      throw new Error('no WebGL2');
    }),
    c = fakeClock();
  let ends = 0,
    frames = 0;
  pictures.play(
    one,
    72,
    2,
    () => frames++,
    () => ends++,
    c.clock,
  );
  await tick();
  expect(ends).toBe(1);
  expect(c.live()).toBe(0);
  // Later plays end at once.
  pictures.play(
    two,
    72,
    2,
    () => frames++,
    () => ends++,
    c.clock,
  );
  expect(ends).toBe(2);
  expect(frames).toBe(0);
});

test('decision 272: hiding the page (release) ends the play', async () => {
  const f = playFixture(),
    c = fakeClock();
  let ends = 0;
  f.pictures.play(
    one,
    72,
    2,
    () => {},
    () => ends++,
    c.clock,
  );
  await tick();
  f.pictures.release();
  expect(ends).toBe(1);
  expect(c.live()).toBe(0);
  expect(f.released()).toBe(1);
});

/** A maker whose `frame` is the test's: for pending guns (null) and a lost context (throws). */
function scriptedFixture(frame: () => ImageData | null, gate?: Promise<void>) {
  let released = 0;
  const t = timers();
  const pictures = new PhotorealPictures(
    async () => {
      await gate;
      return {
        async render() {
          return 'data:x';
        },
        frame,
        release() {
          released++;
        },
      };
    },
    5000,
    10000,
    t.api,
  );
  return { pictures, t, released: () => released };
}

const blank = () =>
  ({ width: 1, height: 1, data: new Uint8ClampedArray(4) }) as unknown as ImageData;

test('review 1: a maker that is null for a while, then draws, delivers frames', async () => {
  let calls = 0;
  const f = scriptedFixture(() => (++calls <= 3 ? null : blank())),
    c = fakeClock();
  let got = 0,
    ends = 0;
  f.pictures.play(
    one,
    72,
    2,
    () => got++,
    () => ends++,
    c.clock,
  );
  await tick();
  for (let i = 0; i < 12; i++) c.advance();
  expect(got).toBeGreaterThan(0);
  expect(ends).toBe(0);
  expect(c.live()).toBe(1);
});

test('review 1: a maker that is always null ends the play after the timeout, not endlessly', async () => {
  let calls = 0;
  const f = scriptedFixture(() => (++calls, null)),
    c = fakeClock();
  let got = 0,
    ends = 0;
  f.pictures.play(
    one,
    72,
    2,
    () => got++,
    () => ends++,
    c.clock,
  );
  await tick();
  for (let i = 0; i < 200 && ends === 0; i++) c.advance(100);
  expect(ends).toBe(1);
  expect(got).toBe(0);
  expect(c.live()).toBe(0);
  expect(calls).toBeGreaterThan(1);
  expect(calls).toBeLessThan(100);
});

test('review 2: a play stopped before the renderer is ready still lets it go when idle', async () => {
  let open!: () => void;
  const gate = new Promise<void>((resolve) => (open = resolve)),
    f = scriptedFixture(blank, gate),
    c = fakeClock();
  let ends = 0;
  const stop = f.pictures.play(
    one,
    72,
    2,
    () => {},
    () => ends++,
    c.clock,
  );
  stop();
  expect(ends).toBe(1);
  open();
  await tick();
  await tick();
  expect(f.pictures.holding).toBe(true);
  f.t.fire(10000);
  expect(f.released()).toBe(1);
  expect(f.pictures.holding).toBe(false);
});

test('review 3: a frame that throws (lost context) ends the play once and drops the renderer', async () => {
  const f = scriptedFixture(() => {
      throw new Error('GL context lost');
    }),
    c = fakeClock();
  let ends = 0;
  f.pictures.play(
    one,
    72,
    2,
    () => {},
    () => ends++,
    c.clock,
  );
  await tick();
  for (let i = 0; i < 5; i++) c.advance();
  expect(ends).toBe(1);
  expect(c.live()).toBe(0);
  expect(f.released()).toBe(1);
  expect(f.pictures.holding).toBe(false);
});

test('review 4: a still that times out does not end a healthy play; the renderer goes when the play ends', async () => {
  let released = 0;
  const t = timers(),
    pictures = new PhotorealPictures(
      async () => ({
        render: (design: TankDesign) =>
          design === two ? new Promise<string>(() => {}) : Promise.resolve('data:x'),
        frame: () => blank(),
        release() {
          released++;
        },
      }),
      5000,
      10000,
      t.api,
    ),
    c = fakeClock();
  let got = 0,
    ends = 0;
  const stop = pictures.play(
    one,
    72,
    2,
    () => got++,
    () => ends++,
    c.clock,
  );
  await tick();
  c.advance();
  c.advance();
  expect(got).toBe(1);
  const still = pictures.request(two, 72, 2);
  await tick();
  t.fire(5000);
  expect(await still).toBeNull();
  // The play goes on and the renderer is still held.
  expect(ends).toBe(0);
  expect(released).toBe(0);
  expect(pictures.holding).toBe(true);
  c.advance();
  expect(got).toBe(2);
  stop();
  expect(ends).toBe(1);
  expect(released).toBe(1);
  expect(pictures.holding).toBe(false);
  // Nothing releases it a second time.
  t.fire(10000);
  expect(released).toBe(1);
});

test('review 4: a renderer that finishes loading after the page was hidden is not kept', async () => {
  let open!: () => void;
  const gate = new Promise<void>((resolve) => (open = resolve)),
    f = scriptedFixture(blank, gate),
    c = fakeClock();
  let ends = 0,
    got = 0;
  f.pictures.play(
    one,
    72,
    2,
    () => got++,
    () => ends++,
    c.clock,
  );
  // Hidden while it loads: the play ends.
  f.pictures.release();
  expect(ends).toBe(1);
  open();
  await tick();
  await tick();
  expect(f.released()).toBe(1);
  expect(f.pictures.holding).toBe(false);
  expect(got).toBe(0);
  expect(c.live()).toBe(0);
  // Not broken: a later ask still makes a picture.
  expect(await f.pictures.request(one, 72, 2)).toBe('data:x');
  expect(f.pictures.holding).toBe(true);
  expect(f.released()).toBe(1);
});

test('review 5: a still that timed out stops its own draw loop, spares the play, and can be asked again', async () => {
  let draws = 0,
    released = 0,
    slow = true;
  const t = timers(),
    pictures = new PhotorealPictures(
      async () => ({
        // Draws until the gun models are in (here: never, while `slow`) or the caller gives up.
        async render(_design: TankDesign, _size: number, _scale: number, signal?: AbortSignal) {
          while (slow) {
            if (signal?.aborted) throw new Error('aborted');
            draws++;
            await tick();
          }
          return 'data:later';
        },
        frame: () => blank(),
        release() {
          released++;
        },
      }),
      5000,
      10000,
      t.api,
    ),
    c = fakeClock();
  let got = 0,
    ends = 0;
  const stop = pictures.play(
    one,
    72,
    2,
    () => got++,
    () => ends++,
    c.clock,
  );
  await tick();
  c.advance();
  c.advance();
  const still = pictures.request(two, 72, 2);
  await tick();
  await tick();
  expect(draws).toBeGreaterThan(0);
  t.fire(5000);
  expect(await still).toBeNull();
  await tick();
  const after = draws;
  for (let i = 0; i < 5; i++) await tick();
  // The timed-out still draws no more.
  expect(draws).toBe(after);
  // The play is untouched and keeps the renderer.
  expect(ends).toBe(0);
  expect(released).toBe(0);
  c.advance();
  expect(got).toBeGreaterThan(1);
  // A later ask for the same still can succeed.
  slow = false;
  expect(await pictures.request(two, 72, 2)).toBe('data:later');
  stop();
});
