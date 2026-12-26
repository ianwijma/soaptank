import { expect, test } from 'bun:test';
import { EditorTankPicture } from '../src/components/editor/editor-tank-picture';
import {
  PhotorealPictures,
  PICTURE_PAUSE_MAX_MS,
  PictureStore,
  pictureKey,
  type PictureOptions,
  type PictureTarget,
} from '../src/components/photoreal-pictures';
import { CARD_FRAME_MS, type CardClock } from '../src/components/tank-card-renderer';
import type { TankDesign } from '../src/game/core/types';
import { AVATARS } from '../src/game/data/catalog';
import {
  DeviceFailureError,
  isDeviceFailure,
  pictureFrame,
  type PaintResult,
  type PictureMaker,
  type PictureRequest,
} from '../src/game/render/photoreal/picture-request';
import { solidPixel } from '../src/game/render/photoreal/solid-pass';
import { TankPose, tankBubbles, tankShapes } from '../src/game/render/tank-shapes';
import { gameBusy, GAME_BUSY_MS, markGameDraw } from '../src/game/render/game-busy';

// Decision 237: the photoreal tank pictures. The queue and the cache are tested here with a
// stand-in maker (no WebGL), its own clock, timers and frames.

const [one, two, three] = AVATARS.filter((t) => t.parts.some((p) => p.type >= 2000)) as [
  TankDesign,
  TankDesign,
  TankDesign,
];

const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
/** Lets the queue's promises and frames run. */
const settle = async (turns = 20) => {
  for (let i = 0; i < turns; i++) await tick();
};

/** A clock with timers the test moves by hand. */
function time() {
  let now = 0,
    next = 1;
  const pending = new Map<number, { at: number; run: () => void }>();
  return {
    now: () => now,
    timers: {
      set: (run: () => void, ms: number) => {
        pending.set(next, { at: now + ms, run });
        return next++;
      },
      clear: (handle: unknown) => void pending.delete(handle as number),
    },
    pending: () => pending.size,
    async advance(ms: number) {
      now += ms;
      for (const [id, timer] of [...pending])
        if (timer.at <= now && pending.delete(id)) timer.run();
      await settle();
    },
  };
}

interface Script {
  /** What a paint answers, or throws. */
  paint?: (design: PictureRequest['design']) => PaintResult;
  load?: () => Promise<void>;
  busy?: boolean;
  options?: PictureOptions;
}

const designs = [one, two, three];
const idOf = (design: PictureRequest['design']) =>
  designs.find((tank) => tank.parts === design.parts)?.id ?? '?';

function fixture(script: Script = {}) {
  const clock = time(),
    painted: string[] = [],
    closed: PictureTarget[] = [];
  const counts = { loads: 0, released: 0, frames: 0 };
  const state = { busy: script.busy ?? true };
  const maker = (): PictureMaker => ({
    paint(target, request) {
      painted.push(idOf(request.design));
      const result = script.paint?.(request.design) ?? 'ready';
      if (result === 'ready') {
        target.width = request.width * request.pixelRatio;
        target.height = request.height * request.pixelRatio;
      }
      return result;
    },
    release: () => void counts.released++,
  });
  const pictures = new PhotorealPictures(
    async () => {
      counts.loads++;
      await script.load?.();
      return maker();
    },
    {
      timers: clock.timers,
      now: clock.now,
      frame: () => {
        counts.frames++;
        return tick();
      },
      makeTarget: () => ({ width: 0, height: 0 }) as PictureTarget,
      closeTarget: (target) => void closed.push(target),
      busy: () => state.busy,
      ...script.options,
    },
  );
  return { pictures, clock, painted, closed, counts, state };
}

test('the key reads the look, the size and the pixels per card pixel', () => {
  const renamed: TankDesign = { ...one, name: 'Other', id: 'X' };
  expect(pictureKey(one, 72, 2)).toBe(pictureKey(renamed, 72, 2));
  expect(pictureKey(one, 72, 2)).not.toBe(pictureKey(one, 36, 2));
  expect(pictureKey(one, 72, 2)).not.toBe(pictureKey(one, 72, 1));
  expect(pictureKey(one, 72, 2)).not.toBe(pictureKey(two, 72, 2));
});

test('equal asks draw once; the picture is then kept', async () => {
  const f = fixture();
  const [a, b] = await Promise.all([
    f.pictures.ask(one, 72, 2).done,
    f.pictures.ask(one, 72, 2).done,
  ]);
  expect(a).toBe(b);
  expect(a!.width).toBe(144);
  expect(f.painted).toEqual([one.id]);
  expect(f.pictures.peek(one, 72, 2)).toBe(a!);
  await f.pictures.ask(one, 72, 2).done;
  expect(f.painted).toEqual([one.id]);
  expect(f.counts.loads).toBe(1);
});

test('asks are made in the order asked', async () => {
  const f = fixture();
  await Promise.all([f.pictures.ask(two, 72, 2).done, f.pictures.ask(one, 72, 2).done]);
  expect(f.painted).toEqual([two.id, one.id]);
});

test('the first ask of an opened screen is painted in its first turn, with no frame or pause', async () => {
  const f = fixture();
  f.pictures.hold();
  await settle();
  expect([f.counts.loads, f.painted.length]).toEqual([1, 0]);
  f.pictures.ask(one, 72, 2);
  // Only microtasks: no frame and no timer.
  for (let i = 0; i < 5; i++) await Promise.resolve();
  expect(f.painted).toEqual([one.id]);
  expect(f.counts.frames).toBeLessThanOrEqual(1);
});

test('with a game behind one picture a frame; with none, several in one turn', async () => {
  const busy = fixture();
  await Promise.all(designs.map((d) => busy.pictures.ask(d, 72, 2).done));
  await settle();
  expect(busy.counts.frames).toBe(3);
  const idle = fixture({ busy: false });
  await Promise.all(designs.map((d) => idle.pictures.ask(d, 72, 2).done));
  await settle();
  expect(idle.counts.frames).toBe(1);
});

/** A maker that notes who holds guns: each paint's holder, less those dropped. */
function holding(script: Script = {}) {
  const held = new Set<number>(),
    seen: number[] = [];
  const pictures = new PhotorealPictures(
    async () => ({
      paint(target, request) {
        held.add(request.holder!);
        seen.push(request.holder!);
        const result = script.paint?.(request.design) ?? 'ready';
        if (result === 'ready') target.width = target.height = 1;
        return result;
      },
      drop: (holder) => void held.delete(holder),
      release() {},
    }),
    {
      timers: time().timers,
      frame: tick,
      makeTarget: () => ({ width: 0, height: 0 }) as PictureTarget,
    },
  );
  return { pictures, held, seen };
}

test('a still holds its guns only while it is made; a live picture and a play until they end', async () => {
  const f = holding();
  const live = f.pictures.live(),
    target = { width: 0, height: 0 } as PictureTarget,
    request = { design: one } as unknown as PictureRequest;
  await settle();
  live.paint(target, request);
  await f.pictures.ask(two, 72, 2).done;
  await settle();
  // Only the live picture holds; the still dropped its own at once.
  expect([...f.held]).toEqual([f.seen[0]!]);
  const c = fakeClock();
  const stop = f.pictures.play(
    three,
    72,
    2,
    target,
    () => {},
    () => {},
    c.clock,
  );
  await settle();
  c.advance();
  c.advance();
  expect(f.held.size).toBe(2);
  stop();
  expect([...f.held]).toEqual([f.seen[0]!]);
  live.release();
  expect(f.held.size).toBe(0);
  expect(new Set(f.seen).size).toBe(3);
});

test('a live picture that shows no tank any more drops its guns, wants no call, and can paint again', async () => {
  let answer: PaintResult = 'waiting';
  const f = holding({ paint: () => answer });
  const live = f.pictures.live(),
    target = { width: 0, height: 0 } as PictureTarget,
    request = { design: one } as unknown as PictureRequest;
  await settle();
  let told = 0;
  live.subscribe(() => told++);
  live.paint(target, request);
  expect(f.held.size).toBe(1);
  live.clear();
  expect(f.held.size).toBe(0);
  await settle();
  expect(told).toBe(0);
  // The maker stays for the next tank.
  expect(f.pictures.holding).toBe(true);
  answer = 'ready';
  expect(live.paint(target, request)).toBe('ready');
  expect(f.held.size).toBe(1);
  live.release();
});

test('a picture left and asked for again while the maker starts is made for the new ask', async () => {
  let started!: () => void;
  const f = fixture({ load: () => new Promise<void>((resolve) => (started = resolve)) });
  const first = f.pictures.ask(one, 72, 2);
  await settle();
  // Scrolled away and back: the queue's loop still waits for the maker with the first job.
  first.cancel();
  const second = f.pictures.ask(one, 72, 2);
  started();
  await settle();
  expect(await first.done).toBeNull();
  expect(await Promise.race([second.done, tick().then(() => 'never')])).toHaveProperty('width');
  expect(f.pictures.queued).toBe(0);
});

test('a picture left after the page was hidden leaves the queue, and the next maker goes when idle', async () => {
  // The frame that the interrupted paint waits for comes when the test says so.
  const frames: (() => void)[] = [];
  let guns = false;
  const f = fixture({
    paint: () => (guns ? 'ready' : 'waiting'),
    options: { frame: () => new Promise<void>((resolve) => frames.push(resolve)) },
  });
  const ask = f.pictures.ask(one, 72, 2);
  await settle();
  expect(frames.length).toBe(1);
  f.pictures.suspend();
  ask.cancel();
  frames.shift()!();
  await settle();
  expect(f.pictures.queued).toBe(0);

  guns = true;
  f.pictures.unsuspend();
  const next = f.pictures.ask(two, 72, 2);
  await settle();
  expect(await next.done).not.toBeNull();
  while (frames.length) frames.shift()!();
  await settle();
  expect(f.pictures.holding).toBe(true);
  await f.clock.advance(10000);
  expect(f.pictures.holding).toBe(false);
});

test('a screen that closes while its maker starts does not keep the maker', async () => {
  let started!: () => void;
  const f = fixture({ load: () => new Promise<void>((resolve) => (started = resolve)) });
  const release = f.pictures.hold();
  await settle();
  release();
  started();
  await settle();
  expect(f.pictures.holding).toBe(true);
  await f.clock.advance(10000);
  expect([f.pictures.holding, f.counts.released]).toEqual([false, 1]);
});

test('a still given up also drops its guns', async () => {
  const f = holding({ paint: () => 'waiting' });
  const ask = f.pictures.ask(one, 72, 2);
  await settle(3);
  expect(f.held.size).toBe(1);
  ask.cancel();
  await settle(3);
  expect(f.held.size).toBe(0);
});

test('a bad design goes to the back, is tried again after its pause and blocks nothing', async () => {
  let bad = true;
  const f = fixture({ paint: (d) => (bad && d.parts === one.parts ? 'failed' : 'ready') });
  const first = f.pictures.ask(one, 72, 2),
    second = f.pictures.ask(two, 72, 2);
  expect(await second.done).not.toBeNull();
  await settle();
  expect(f.painted).toEqual([one.id, two.id]);
  // The maker is kept: the design failed, not the device.
  expect(f.counts.released).toBe(0);
  await f.clock.advance(250);
  expect(f.painted).toEqual([one.id, two.id, one.id]);
  // The next pause is twice as long.
  await f.clock.advance(250);
  expect(f.painted.length).toBe(3);
  bad = false;
  await f.clock.advance(250);
  expect(await first.done).not.toBeNull();
});

test('a maker failure drops the maker, keeps the ask and pauses longer each time', async () => {
  let lost = true;
  const f = fixture({
    paint: () => {
      if (lost) throw new DeviceFailureError('GL context lost');
      return 'ready';
    },
  });
  const ask = f.pictures.ask(one, 72, 2);
  await settle();
  expect([f.counts.loads, f.counts.released]).toEqual([1, 1]);
  await f.clock.advance(249);
  expect(f.counts.loads).toBe(1);
  await f.clock.advance(1);
  expect(f.counts.loads).toBe(2);
  await f.clock.advance(499);
  expect(f.counts.loads).toBe(2);
  await f.clock.advance(1);
  expect(f.counts.loads).toBe(3);
  lost = false;
  await f.clock.advance(1000);
  expect(await ask.done).not.toBeNull();
  // After a success the pause starts short again.
  lost = true;
  f.pictures.ask(two, 72, 2);
  await settle();
  const loads = f.counts.loads;
  await f.clock.advance(250);
  expect(f.counts.loads).toBe(loads + 1);
});

/** A maker that cannot be made while `refused`: by its load failing, or never ending. */
function refusing(how: 'fails' | 'hangs' = 'fails') {
  const state = { refused: true };
  const f = fixture({
    load: () => {
      if (!state.refused) return Promise.resolve();
      return how === 'fails'
        ? Promise.reject(new DeviceFailureError('no GL context'))
        : new Promise<void>(() => {});
    },
  });
  return { ...f, refuse: state };
}

test('a maker that fails five times in a row is given up: no timer, load or paint', async () => {
  for (const how of ['fails', 'hangs'] as const) {
    const f = refusing(how),
      live = f.pictures.live(),
      target = { width: 0, height: 0 } as PictureTarget,
      request = { design: one } as unknown as PictureRequest;
    let told = 0,
      liveTold = 0;
    live.subscribe(() => liveTold++);
    const ask = f.pictures.ask(one, 72, 2, { gaveUp: () => told++ });
    await settle();
    for (const pause of [250, 500, 1000, 2000]) {
      if (how === 'hangs') await f.clock.advance(20000);
      expect([told, live.spent()]).toEqual([0, false]);
      await f.clock.advance(pause);
    }
    if (how === 'hangs') await f.clock.advance(20000);
    expect([f.counts.loads, told, liveTold, live.spent()]).toEqual([5, 1, 1, true]);
    for (let i = 0; i < 5; i++) await f.clock.advance(PICTURE_PAUSE_MAX_MS);
    expect(live.paint(target, request)).toBe('unavailable');
    expect([f.counts.loads, f.painted.length, f.clock.pending()]).toEqual([5, 0, 0]);
    expect(f.pictures.queued).toBe(1);
    // An ask made now hears it too, but not from inside the call.
    let late = 0;
    const other = f.pictures.ask(two, 72, 2, { gaveUp: () => late++ });
    expect(late).toBe(0);
    await settle();
    expect([late, told, f.counts.loads, f.clock.pending()]).toEqual([1, 1, 5, 0]);
    // Nor does a play start one.
    const played = playing(f, one);
    await settle();
    expect([played.count.ends, f.counts.loads]).toEqual([1, 5]);
    ask.cancel();
    other.cancel();
    live.release();
  }
});

test('a given-up maker starts over at each new occasion, and at nothing else', async () => {
  const f = refusing();
  const closeScreen = f.pictures.hold();
  f.pictures.ask(one, 72, 2);
  await exhaust(f);
  expect(f.counts.loads).toBe(5);
  // A card that scrolls into view, a changed part, a remake: none.
  f.pictures.ask(two, 72, 2);
  f.pictures.block()();
  await exhaust(f);
  expect(f.counts.loads).toBe(5);
  // The page shown again, `online`, and a screen with pictures opened again.
  f.pictures.suspend();
  f.pictures.unsuspend();
  await exhaust(f);
  expect(f.counts.loads).toBe(10);
  f.pictures.retry();
  await exhaust(f);
  expect(f.counts.loads).toBe(15);
  closeScreen();
  f.pictures.live();
  await exhaust(f);
  expect(f.counts.loads).toBe(20);
  // Healed, and opened again after the end: the pictures come.
  f.refuse.refused = false;
  f.pictures.retry();
  expect(await f.pictures.ask(one, 72, 2).done).not.toBeNull();
});

test('a view opened over a screen that holds a given-up maker starts it over, once', async () => {
  const f = refusing();
  // The editor, open all along.
  const editor = f.pictures.live();
  f.pictures.ask(two, 72, 2);
  await exhaust(f);
  expect([f.counts.loads, editor.spent()]).toEqual([5, true]);
  // A window opened in it, with its preview: five tries again, and then nothing more.
  const closeWindow = f.pictures.hold(),
    closeCard = f.pictures.hold();
  await exhaust(f);
  await exhaust(f);
  expect([f.counts.loads, editor.spent(), f.clock.pending()]).toEqual([10, true, 0]);
  closeCard();
  closeWindow();
  // Opened again once the maker can start: the preview comes.
  f.refuse.refused = false;
  f.pictures.hold();
  const ask = f.pictures.ask(one, 72, 2);
  await settle();
  await f.clock.advance(0);
  expect(await ask.done).not.toBeNull();
  editor.release();
});

test('a picture that comes through gives the maker its tries back', async () => {
  let lost = true;
  const f = fixture({
    paint: (design) => {
      if (design.parts === three.parts) return 'failed';
      if (lost) throw new DeviceFailureError('GL context lost');
      return 'ready';
    },
  });
  f.pictures.hold();
  for (const design of [one, two]) {
    let gaveUp = 0;
    lost = true;
    f.pictures.ask(design, 72, 2, { gaveUp: () => gaveUp++ });
    await settle();
    // Four failures, one less than the end.
    for (const pause of [250, 500, 1000]) await f.clock.advance(pause);
    lost = false;
    await f.clock.advance(2000);
    expect(f.pictures.peek(design, 72, 2)).toBeDefined();
    expect(gaveUp).toBe(0);
  }
  // A bad design uses up none of the maker's tries.
  f.pictures.ask(three, 72, 2);
  await exhaust(f);
  expect(await f.pictures.ask(one, 36, 2).done).not.toBeNull();
});

test('a picture that breaks every maker ends the maker, also while others succeed', async () => {
  let paints = 0;
  const f = fixture({
    paint: (design) => {
      if (design.parts !== one.parts) return 'ready';
      paints++;
      throw new DeviceFailureError('GL context lost');
    },
  });
  f.pictures.hold();
  let gaveUp = 0;
  f.pictures.ask(one, 72, 2, { gaveUp: () => gaveUp++ });
  await settle();
  for (const pause of [250, 500, 1000, 2000]) {
    f.pictures.ask(two, 72 + pause, 2);
    await f.clock.advance(pause);
  }
  expect([paints, gaveUp, f.clock.pending()]).toEqual([5, 1, 0]);
});

test('while the game is broken a failing maker uses up no try, and none is made', async () => {
  const f = refusing('hangs'),
    live = f.pictures.live();
  let told = 0;
  live.subscribe(() => told++);
  const ask = f.pictures.ask(one, 72, 2, { gaveUp: () => told++ });
  await settle();
  // Four failures, one less than the end.
  for (const pause of [250, 500, 1000, 2000]) {
    await f.clock.advance(20000);
    await f.clock.advance(pause);
  }
  expect(f.counts.loads).toBe(5);
  // Lost, and the maker's load fails before step B takes the maker down.
  f.pictures.gameBroke();
  await f.clock.advance(20000);
  for (let i = 0; i < 5; i++) await f.clock.advance(PICTURE_PAUSE_MAX_MS);
  expect([f.counts.loads, f.clock.pending(), told]).toEqual([5, 0, 0]);
  // Step B's block, a new screen and `online` start none either.
  f.pictures.block()();
  f.pictures.retry();
  live.release();
  f.pictures.live();
  await exhaust(f);
  expect(f.counts.loads).toBe(5);
  // Healthy: it starts over, with all its tries.
  f.pictures.gameHealthy();
  await settle();
  expect(f.counts.loads).toBe(6);
  for (const pause of [250, 500, 1000, 2000]) {
    await f.clock.advance(20000);
    await f.clock.advance(pause);
  }
  expect([f.counts.loads, told]).toEqual([10, 0]);
  await f.clock.advance(20000);
  expect([f.counts.loads, told]).toEqual([10, 1]);
  ask.cancel();
});

test('a release by a block or a hidden page uses up no try', async () => {
  const f = refusing('hangs');
  let told = 0;
  f.pictures.hold();
  f.pictures.ask(one, 72, 2, { gaveUp: () => told++ });
  await settle();
  for (let i = 0; i < 8; i++) {
    f.pictures.block()();
    await settle();
    f.pictures.suspend();
    f.pictures.unsuspend();
    await settle();
  }
  for (const pause of [250, 500, 1000]) {
    await f.clock.advance(20000);
    await f.clock.advance(pause);
  }
  await f.clock.advance(20000);
  expect(told).toBe(0);
});

/** A maker that fails the guns in `broken` unless a paint leaves them out, as the real one does. */
function guns() {
  // `broken` guns fail at once, `hanging` ones never answer until `arrive`.
  const broken = new Set<number>(),
    hanging = new Set<number>(),
    painted: number[][] = [];
  let lost: number[] = [],
    failed: number[] = [],
    loaded = (_type: number) => {};
  const pictures = fixture();
  const maker: PictureMaker = {
    paint(_, request) {
      const asked = request.circles.weapons.filter((type) => !request.without?.includes(type));
      failed = asked.filter((type) => broken.has(type));
      lost = asked.filter((type) => broken.has(type) || hanging.has(type));
      if (failed.length) return 'failed';
      if (lost.length) return 'waiting';
      painted.push([...(request.without ?? [])].sort());
      return 'ready';
    },
    lostGuns: () => lost,
    failedGuns: () => failed,
    onGunLoad: (listener) => void (loaded = listener),
    release() {},
  };
  const made = new PhotorealPictures(async () => maker, {
    timers: pictures.clock.timers,
    now: pictures.clock.now,
    frame: tick,
  });
  const arrive = async (type: number) => {
    hanging.delete(type);
    loaded(type);
    await settle();
  };
  /** Moves the clock in steps of a second. */
  const pass = async (seconds: number) => {
    for (let i = 0; i < seconds; i++) await pictures.clock.advance(1000);
  };
  return {
    pictures: made,
    clock: pictures.clock,
    broken,
    hanging,
    painted,
    arrive,
    pass,
  };
}

const armed = (weapons: number[]) =>
  ({ design: one, circles: { weapons } }) as unknown as PictureRequest;

/** A live picture that paints again each time it is told, as a screen does. */
async function screen(f: ReturnType<typeof guns>, weapons: number[]) {
  const live = f.pictures.live(),
    target = { width: 0, height: 0 } as PictureTarget,
    shown = { result: 'unavailable' as string, live };
  const paint = () => void (shown.result = live.paint(target, armed(weapons)));
  live.subscribe(paint);
  await settle();
  paint();
  return shown;
}

test('a live picture whose gun fails five times is painted without it, with no loader', async () => {
  const f = guns();
  f.broken.add(2001);
  const shown = await screen(f, [2001, 2002]);
  expect([shown.result, f.painted]).toEqual(['failed', []]);
  for (const pause of [250, 500, 1000, 2000]) await f.clock.advance(pause);
  expect(shown.result).toBe('ready');
  expect(f.painted).toEqual([[2001]]);
  // It is no longer waiting for anything, and sets no timer.
  expect([shown.live.gaveUp(), f.clock.pending()]).toEqual([false, 0]);
  shown.live.release();
});

test('a gun given up is painted again once it loads, on each occasion and at no other time', async () => {
  for (const occasion of ['online', 'shown', 'view', 'repair'] as const) {
    const f = guns();
    f.broken.add(2001);
    const shown = await screen(f, [2001]);
    for (const pause of [250, 500, 1000, 2000]) await f.clock.advance(pause);
    f.broken.clear();
    await f.clock.advance(PICTURE_PAUSE_MAX_MS);
    expect(f.painted).toEqual([[2001]]);
    if (occasion === 'online') f.pictures.retry();
    if (occasion === 'shown') {
      f.pictures.suspend();
      f.pictures.unsuspend();
    }
    if (occasion === 'view') f.pictures.hold();
    if (occasion === 'repair') {
      f.pictures.gameBroke();
      f.pictures.gameHealthy();
    }
    await settle();
    expect([occasion, shown.result, f.painted.at(-1)]).toEqual([occasion, 'ready', []]);
    shown.live.release();
  }
});

test('a gun still broken at a new occasion leaves the tank drawn without it meanwhile', async () => {
  const f = guns();
  f.broken.add(2001);
  const shown = await screen(f, [2001]);
  for (const pause of [250, 500, 1000, 2000]) await f.clock.advance(pause);
  f.pictures.retry();
  await settle();
  expect([shown.result, f.painted.at(-1)]).toEqual(['ready', [2001]]);
  shown.live.release();
});

test('a gun that never arrives is given up like a failed one, after five waits', async () => {
  // (The file loader retries a download for ever, so such a gun only ever waits.)
  let lost: number[] = [];
  const painted: number[][] = [],
    f = fixture(),
    pictures = new PhotorealPictures(
      async () => ({
        paint(_, request) {
          const without = request.without ?? [];
          lost = request.circles.weapons.filter((type) => !without.includes(type));
          if (lost.length) return 'waiting';
          painted.push([...without]);
          return 'ready';
        },
        lostGuns: () => lost,
        release() {},
      }),
      { timers: f.clock.timers, now: f.clock.now, frame: tick },
    ),
    live = pictures.live(),
    target = { width: 0, height: 0 } as PictureTarget,
    paint = () => void live.paint(target, armed([2001]));
  live.subscribe(paint);
  await settle();
  paint();
  for (let i = 0; i < 40 && !painted.length; i++) await f.clock.advance(1000);
  expect(painted.at(-1)).toEqual([2001]);
  expect(live.gaveUp()).toBe(false);
  live.release();
});

test('of two guns given up, the one that recovers is drawn while the other still fails', async () => {
  const f = guns();
  f.broken.add(2001).add(2002);
  const shown = await screen(f, [2001, 2002]);
  await f.pass(8);
  expect(f.painted.at(-1)).toEqual([2001, 2002]);
  f.broken.delete(2002);
  f.pictures.retry();
  await settle();
  await f.pass(8);
  expect(f.painted.at(-1)).toEqual([2001]);
  shown.live.release();
});

test('a gun still loading is not given up with one that fails, only after its own waits', async () => {
  const f = guns();
  f.broken.add(2001);
  f.hanging.add(2002);
  const shown = await screen(f, [2001, 2002]);
  await f.pass(15);
  expect(f.painted.filter((without) => without.includes(2002))).toEqual([]);
  await f.pass(30);
  expect(f.painted.at(-1)).toEqual([2001, 2002]);
  shown.live.release();
});

test('after a new occasion a gun that only waits repaints nothing until something changes', async () => {
  const f = guns();
  f.hanging.add(2001);
  const shown = await screen(f, [2001]);
  await f.pass(40);
  const draws = f.painted.length;
  let told = 0;
  shown.live.subscribe(() => told++);
  f.pictures.retry();
  await settle();
  await f.pass(40);
  // The occasion itself paints it once; nothing changes after that.
  expect([f.painted.length - draws, told]).toEqual([1, 1]);
  shown.live.release();
});

test('a gun that loads after it was given up is drawn at once, and no other picture is told', async () => {
  const f = guns();
  f.hanging.add(2001);
  const shown = await screen(f, [2001]),
    other = await screen(f, [2002]);
  await f.pass(40);
  expect(f.painted.at(-1)).toEqual([2001]);
  let told = 0;
  other.live.subscribe(() => told++);
  await f.arrive(2001);
  expect([f.painted.at(-1), told, f.clock.pending()]).toEqual([[], 0, 0]);
  shown.live.release();
  other.live.release();
});

test('a live picture with a gun failure that names no gun gives up with nothing drawn', async () => {
  // (The table of the gun models cannot be read.)
  const f = fixture({ paint: () => 'failed' }),
    live = f.pictures.live(),
    target = { width: 0, height: 0 } as PictureTarget;
  await settle();
  live.paint(target, armed([2001]));
  expect(live.gaveUp()).toBe(false);
  for (const pause of [250, 500, 1000, 2000]) {
    await f.clock.advance(pause);
    live.paint(target, armed([2001]));
  }
  expect([live.gaveUp(), live.spent()]).toEqual([true, false]);
  live.release();
});

test('the editor draws the tank without its failed gun, and with it once it loads', async () => {
  const page = globalThis as Record<
      'document' | 'requestAnimationFrame' | 'cancelAnimationFrame',
      unknown
    >,
    before = {
      document: page.document,
      requestAnimationFrame: page.requestAnimationFrame,
      cancelAnimationFrame: page.cancelAnimationFrame,
    };
  page.cancelAnimationFrame = () => {};
  page.document = { createElement: () => ({ width: 0, height: 0 }) };
  page.requestAnimationFrame = (run: () => void) => setTimeout(run, 0);
  try {
    const f = guns(),
      gun = one.parts.find((part) => part.type >= 2000)!.type;
    f.broken.add(gun);
    let drawn = false;
    const context = {
      save() {},
      restore() {},
      setTransform() {},
      drawImage() {},
    } as unknown as CanvasRenderingContext2D;
    const draw = () =>
      void (drawn = editor.draw(context, {
        parts: one.parts,
        bubbles: bubbles,
        view: { zoom: 1, centerX: 0, centerY: 0 },
        viewport: { width: 100, height: 100 },
        dpr: 1,
        moving: false,
        time: 0,
        sand: { width: 100, height: 100, offsetX: 0, offsetY: 0 },
      }).drawn);
    const bubbles = tankBubbles(one),
      editor = new EditorTankPicture(draw, f.pictures.live());
    editor.subscribe(draw);
    await settle();
    draw();
    for (const pause of [250, 500, 1000, 2000]) await f.clock.advance(pause);
    expect([drawn, editor.gaveUp()]).toEqual([true, false]);
    expect(f.painted.at(-1)).toContain(gun);
    f.broken.clear();
    f.pictures.retry();
    await settle();
    expect(f.painted.at(-1)).toEqual([]);
    editor.release();
  } finally {
    Object.assign(page, before);
  }
});

test('a shown page with a screen on it has its maker at once, and tells its live pictures', async () => {
  const f = fixture();
  const live = f.pictures.live();
  let told = 0;
  live.subscribe(() => told++);
  await settle();
  const before = told;
  f.pictures.suspend();
  // Nothing is painted while hidden, so the live picture asked for nothing.
  f.pictures.unsuspend();
  await settle();
  expect([f.counts.loads, f.pictures.holding, told - before]).toEqual([2, true, 1]);
});

/** Runs the clock through every pause of a picture that keeps failing, and far past them. */
async function exhaust(f: ReturnType<typeof fixture>) {
  await settle();
  for (const pause of [250, 500, 1000, 2000]) await f.clock.advance(pause);
  for (let i = 0; i < 5; i++) await f.clock.advance(PICTURE_PAUSE_MAX_MS);
}

test('a still whose gun keeps failing is tried five times, then left until a new occasion', async () => {
  const f = fixture({ paint: () => 'failed' });
  const ask = f.pictures.ask(one, 72, 2);
  await settle();
  // The pauses: 250 ms, 500 ms, 1 s, 2 s.
  for (const [i, pause] of [250, 500, 1000, 2000].entries()) {
    await f.clock.advance(pause - 1);
    expect(f.painted.length).toBe(i + 1);
    await f.clock.advance(1);
    expect(f.painted.length).toBe(i + 2);
  }
  for (let i = 0; i < 5; i++) await f.clock.advance(PICTURE_PAUSE_MAX_MS);
  expect([f.painted.length, f.pictures.queued, f.clock.pending()]).toEqual([5, 1, 0]);
  // Opened again: five more.
  const again = f.pictures.ask(one, 72, 2);
  await exhaust(f);
  expect(f.painted.length).toBe(10);
  // The page shown again, and `online`.
  f.pictures.suspend();
  f.pictures.unsuspend();
  await exhaust(f);
  expect(f.painted.length).toBe(15);
  f.pictures.retry();
  await exhaust(f);
  expect(f.painted.length).toBe(20);
  ask.cancel();
  again.cancel();
});

test('an ask hears once that its picture is given up, so that its box can stop its loader', async () => {
  const f = fixture({ paint: () => 'failed' });
  let told = 0;
  const ask = f.pictures.ask(one, 72, 2, { gaveUp: () => told++ });
  await settle();
  for (const pause of [250, 500, 1000]) await f.clock.advance(pause);
  expect([f.painted.length, told]).toEqual([4, 0]);
  await f.clock.advance(2000);
  expect([f.painted.length, told]).toEqual([5, 1]);
  await f.clock.advance(PICTURE_PAUSE_MAX_MS);
  expect(told).toBe(1);
  ask.cancel();
});

test('a live picture whose gun keeps failing paints five times, however often it draws', async () => {
  let paints = 0;
  const f = fixture({ paint: () => (paints++, 'failed') });
  const live = f.pictures.live(),
    target = { width: 0, height: 0 } as PictureTarget,
    request = (weapons: number[]) =>
      ({ design: one, circles: { weapons } }) as unknown as PictureRequest;
  let told = 0;
  live.subscribe(() => {
    told++;
    live.paint(target, request([2001]));
  });
  await settle();
  // A screen that draws at every frame.
  for (let i = 0; i < 60; i++) {
    for (let draw = 0; draw < 10; draw++) live.paint(target, request([2001]));
    await f.clock.advance(100);
  }
  expect([paints, f.clock.pending()]).toEqual([5, 0]);
  expect(told).toBeLessThanOrEqual(5);
  // Its guns change: tried again.
  live.paint(target, request([2001, 2002]));
  expect(paints).toBe(6);
  live.release();
});

test('a play whose gun keeps failing ends after its fifth try', async () => {
  let paints = 0;
  const f = fixture({ paint: () => (paints++, 'failed') }),
    { count, c } = playing(f, one);
  await settle();
  for (let i = 0; i < 200 && !count.ends; i++) {
    c.advance();
    await f.clock.advance(100);
  }
  expect([paints, count.ends]).toEqual([5, 1]);
});

test('a picture that breaks every maker is paused longer each time, also while others succeed', async () => {
  let paints = 0;
  const f = fixture({
    paint: (design) => {
      if (design.parts !== one.parts) return 'ready';
      paints++;
      throw new DeviceFailureError('GL context lost');
    },
  });
  const sand = f.pictures.live(),
    tank = f.pictures.live(),
    target = { width: 0, height: 0 } as PictureTarget,
    request = (design: TankDesign) =>
      ({ design, width: 1, height: 1, pixelRatio: 1 }) as unknown as PictureRequest;
  // Each new maker paints the other picture first (as a screen with a moving second one), then the
  // breaking one.
  tank.subscribe(() => {
    sand.paint(target, request(two));
    tank.paint(target, request(one));
  });
  await settle();
  sand.paint(target, request(two));
  tank.paint(target, request(one));
  for (let i = 0; i < 60; i++) await f.clock.advance(500);
  // 30 s: the pauses double (250 ms to 16 s), not a try at every step.
  expect(paints).toBeLessThanOrEqual(10);
});

test('nothing loops without a viewer: a left ask leaves the queue', async () => {
  const f = fixture({
    paint: () => {
      throw new DeviceFailureError('no');
    },
  });
  const ask = f.pictures.ask(one, 72, 2);
  await settle();
  ask.cancel();
  expect(await ask.done).toBeNull();
  await f.clock.advance(PICTURE_PAUSE_MAX_MS);
  await f.clock.advance(PICTURE_PAUSE_MAX_MS);
  expect(f.counts.loads).toBe(1);
  expect(f.pictures.queued).toBe(0);
  expect(f.clock.pending()).toBe(0);
});

test('a slow maker is waited for 20 s, then given up: a new one starts, the late one goes', async () => {
  const gates: (() => void)[] = [];
  const f = fixture({ load: () => new Promise<void>((resolve) => gates.push(resolve)) });
  const ask = f.pictures.ask(one, 72, 2);
  await settle();
  await f.clock.advance(19999);
  expect([f.counts.loads, f.counts.released]).toEqual([1, 0]);
  await f.clock.advance(1);
  // After the pause of a failure, though the first one still hangs.
  await f.clock.advance(250);
  expect(f.counts.loads).toBe(2);
  gates[0]!();
  await settle();
  expect([f.counts.released, f.pictures.holding]).toEqual([1, false]);
  gates[1]!();
  expect(await ask.done).not.toBeNull();
});

test('a picture waits for its guns, but not for ever', async () => {
  let guns = false;
  const f = fixture({ paint: () => (guns ? 'ready' : 'waiting') });
  const ask = f.pictures.ask(one, 72, 2);
  await settle(5);
  expect(f.painted.length).toBeGreaterThan(1);
  guns = true;
  expect(await ask.done).not.toBeNull();
  guns = false;
  f.pictures.ask(two, 72, 2);
  await settle(3);
  await f.clock.advance(5001);
  const draws = f.painted.length;
  await settle();
  expect(f.painted.length).toBe(draws);
});

test('a hidden page lets the maker go; the asks go on when it is visible, with no pause', async () => {
  let ready = false;
  const f = fixture({ paint: () => (ready ? 'ready' : 'waiting') });
  const ask = f.pictures.ask(one, 72, 2);
  await settle(3);
  f.pictures.suspend();
  expect(f.counts.released).toBe(1);
  await settle();
  expect([f.counts.loads, f.pictures.queued]).toEqual([1, 1]);
  ready = true;
  f.pictures.unsuspend();
  expect(await ask.done).not.toBeNull();
  expect(f.counts.loads).toBe(2);
});

test('a hold makes the maker and keeps it; it goes 10 s after the last use', async () => {
  const f = fixture();
  const release = f.pictures.hold(),
    other = f.pictures.hold();
  await settle();
  expect([f.counts.loads, f.pictures.holding]).toEqual([1, true]);
  await f.clock.advance(60000);
  release();
  release();
  await f.clock.advance(60000);
  expect(f.pictures.holding).toBe(true);
  other();
  await f.clock.advance(9999);
  expect(f.pictures.holding).toBe(true);
  await f.clock.advance(1);
  expect(f.pictures.holding).toBe(false);
  expect(f.counts.released).toBe(1);
  // A kept picture needs no maker.
  await f.pictures.ask(one, 72, 2).done;
  await settle();
  await f.clock.advance(10000);
  await f.pictures.ask(one, 72, 2).done;
  expect(f.counts.loads).toBe(2);
});

test('the pictures are kept by bytes: the oldest asked go first and are closed', () => {
  const closed: PictureTarget[] = [],
    store = new PictureStore(1000, (t) => closed.push(t));
  const picture = () => ({ width: 10, height: 10 }) as PictureTarget;
  const [a, b, c] = [picture(), picture(), picture()];
  store.set('a', a);
  store.set('b', b);
  expect(store.bytes).toBe(800);
  store.get('a');
  store.set('c', c);
  expect([store.has('a'), store.has('b'), store.has('c'), store.bytes]).toEqual([
    true,
    false,
    true,
    800,
  ]);
  expect(closed).toEqual([b]);
  // The one just made stays, however large.
  store.set('d', { width: 100, height: 100 } as PictureTarget);
  expect(store.size).toBe(1);
});

test('a live picture is told when painting again makes sense', async () => {
  let answer: PaintResult | 'lost' = 'waiting';
  const f = fixture({
    paint: () => {
      if (answer === 'lost') throw new DeviceFailureError('lost');
      return answer;
    },
  });
  const live = f.pictures.live(),
    target = { width: 0, height: 0 } as PictureTarget,
    request = { design: one, width: 10, height: 10, pixelRatio: 1 } as unknown as PictureRequest;
  let told = 0;
  const stop = live.subscribe(() => told++);
  // No maker yet: told when it is there.
  expect(live.paint(target, request)).toBe('unavailable');
  await settle();
  expect(told).toBe(1);
  // Guns on their way: told at the next frame.
  expect(live.paint(target, request)).toBe('waiting');
  await settle();
  expect(told).toBe(2);
  // A lost maker: told when a new one is there, after the pause.
  answer = 'lost';
  expect(live.paint(target, request)).toBe('unavailable');
  await f.clock.advance(249);
  expect(told).toBe(2);
  await f.clock.advance(1);
  expect(told).toBe(3);
  // A gun that failed: told after a pause.
  answer = 'failed';
  expect(live.paint(target, request)).toBe('failed');
  await f.clock.advance(250);
  expect(told).toBe(4);
  // Hidden: told when visible again.
  f.pictures.suspend();
  expect(live.paint(target, request)).toBe('unavailable');
  await settle();
  expect(told).toBe(4);
  f.pictures.unsuspend();
  await settle();
  expect(told).toBe(5);
  // A painted picture asks for no call; a left one gets none.
  answer = 'ready';
  expect(live.paint(target, request)).toBe('ready');
  await settle();
  expect(told).toBe(5);
  stop();
  live.release();
  await f.clock.advance(10000);
  expect(f.pictures.holding).toBe(false);
});

test('the browser maker, without WebGL2, keeps trying', async () => {
  const { livePictures } = await import('../src/components/photoreal-pictures-live');
  const ask = livePictures.ask(one, 72, 2);
  await settle();
  ask.cancel();
  expect(await ask.done).toBeNull();
  expect(livePictures.holding).toBe(false);
});

test('the game counts as busy for a short while after it built a picture', () => {
  markGameDraw(1000);
  expect(gameBusy(1000 + GAME_BUSY_MS - 1)).toBe(true);
  expect(gameBusy(1000 + GAME_BUSY_MS)).toBe(false);
});

test('device errors carry the flag; others do not', () => {
  expect(isDeviceFailure(new DeviceFailureError('no WebGL2'))).toBe(true);
  expect(isDeviceFailure(new Error('film shader failed: x'))).toBe(false);
  expect(isDeviceFailure(new Error('GL context lost'))).toBe(true);
});

test('the solid pass lifts a faint film and leaves empty and solid pixels alone', () => {
  const faint = solidPixel(0.1, 0.15, 0.2, 0.16, true);
  expect(faint[3]).toBeGreaterThan(0.2 * 1.5);
  expect(solidPixel(0, 0, 0, 0, true)).toEqual([0, 0, 0, 0]);
  const solid = solidPixel(0.1, 0.2, 0.3, 1, true);
  [0.1, 0.2, 0.3, 1].forEach((v, i) => expect(solid[i]).toBeCloseTo(v, 6));
  // Without thickening, light brighter than its alpha raises the alpha: a valid pixel.
  const light = solidPixel(0.8, 0.4, 0.2, 0.1, false);
  expect(light[3]).toBeCloseTo(0.8, 6);
  expect(light[0]).toBeCloseTo(0.8, 6);
  // The overview map's strength: more opaque, the same colour, never past solid.
  const stronger = solidPixel(0.1, 0.15, 0.2, 0.2, false, 2);
  [0.2, 0.3, 0.4, 0.4].forEach((v, i) => expect(stronger[i]).toBeCloseTo(v, 6));
  expect(solidPixel(0.8, 0.4, 0.2, 0.8, false, 2)[3]).toBe(1);
});

test('decision 270: a picture is fitted and centred on the real bounds of its bubbles', () => {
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

/** A play of `design` into its own canvas; counts its frames and its end. */
function playing(f: ReturnType<typeof fixture>, design: TankDesign, c = fakeClock()) {
  const count = { frames: 0, ends: 0 };
  const stop = f.pictures.play(
    design,
    72,
    2,
    { width: 0, height: 0 } as PictureTarget,
    () => count.frames++,
    () => count.ends++,
    c.clock,
  );
  return { count, stop, c };
}

test('decision 272: a play paints frames at 30 fps from the second frame', async () => {
  const f = fixture(),
    { count, c } = playing(f, one);
  await tick();
  expect(c.live()).toBe(1);
  c.advance();
  expect(count.frames).toBe(0);
  c.advance();
  c.advance();
  expect(count.frames).toBe(2);
  // Less than a frame later: nothing yet.
  c.advance(5);
  expect(count.frames).toBe(2);
  // A long stall steps at most 100 ms worth of frames (3), drawn once.
  c.advance(5000);
  expect(count.frames).toBe(3);
});

test('decision 272: a second play stops the first; each ends once', async () => {
  const f = fixture(),
    c = fakeClock(),
    first = playing(f, one, c);
  await tick();
  const second = playing(f, two, c);
  expect([first.count.ends, second.count.ends]).toEqual([1, 0]);
  await tick();
  // Only the second loop is alive.
  expect(c.live()).toBe(1);
  first.stop();
  second.stop();
  second.stop();
  expect([first.count.ends, second.count.ends]).toEqual([1, 1]);
  expect(c.live()).toBe(0);
});

test('decision 272: no idle release while playing; armed again after', async () => {
  const f = fixture(),
    { stop } = playing(f, one);
  await settle();
  await f.clock.advance(10000);
  expect(f.pictures.holding).toBe(true);
  stop();
  await f.clock.advance(10000);
  expect([f.pictures.holding, f.counts.released]).toEqual([false, 1]);
});

test('decision 272: a maker that cannot start ends the play with no frame', async () => {
  const f = fixture({ load: () => Promise.reject(new Error('no WebGL2')) }),
    { count, c } = playing(f, one);
  await settle();
  expect([count.frames, count.ends, c.live()]).toEqual([0, 1, 0]);
});

test('decision 272: guns on their way give frames later; never coming, the play ends', async () => {
  let calls = 0;
  const later = playing(fixture({ paint: () => (++calls <= 3 ? 'waiting' : 'ready') }), one);
  await tick();
  for (let i = 0; i < 12; i++) later.c.advance();
  expect(later.count.frames).toBeGreaterThan(0);
  expect(later.count.ends).toBe(0);
  const never = playing(fixture({ paint: () => 'waiting' }), one);
  await tick();
  for (let i = 0; i < 200 && never.count.ends === 0; i++) never.c.advance(100);
  expect([never.count.frames, never.count.ends, never.c.live()]).toEqual([0, 1, 0]);
});

test('a play that throws (lost context) ends once and drops the maker', async () => {
  const f = fixture({
      paint: () => {
        throw new DeviceFailureError('GL context lost');
      },
    }),
    { count, c } = playing(f, one);
  await tick();
  for (let i = 0; i < 5; i++) c.advance();
  expect([count.ends, c.live(), f.counts.released]).toEqual([1, 0, 1]);
  expect(f.pictures.holding).toBe(false);
});

test('hiding the page ends a play; a maker that arrives afterwards is let go', async () => {
  let open!: () => void;
  const gate = new Promise<void>((resolve) => (open = resolve)),
    f = fixture({ load: () => gate }),
    { count, c } = playing(f, one);
  f.pictures.suspend();
  expect(count.ends).toBe(1);
  open();
  await settle();
  expect([f.counts.released, f.pictures.holding, count.frames, c.live()]).toEqual([1, false, 0, 0]);
});
