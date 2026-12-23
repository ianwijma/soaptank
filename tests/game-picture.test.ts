import { expect, test } from 'bun:test';
import { PhotorealPictures, type PictureMaker } from '../src/components/photoreal-pictures';
import { createRunSaves, RunKeeper } from '../src/game/services/run-saves';
import { logLines, resetGameLogForTests } from '../src/game/services/game-log';
import { emptyInput } from '../src/game/simulation/world';
import type { HudLayout } from '../src/game/core/hud-layout';
import type { Settings } from '../src/game/core/types';
import type { ViewGeometry } from '../src/game/core/view-geometry';
import type { DrawOutcome } from '../src/game/render/pixi-renderer';
import type { RenderScale } from '../src/game/render/sharpness';
import { GamePicture, keyForGame, type PictureRenderer } from '../src/game/services/game-picture';
import { World } from '../src/game/simulation/world';

// The owner of the game's picture (decision 281) with a fake browser and fake renderers.

function fixture({ layer = true, copyCost = 0 } = {}) {
  const clock = { now: 0 };
  const timers = new Set<{ at: number; run: () => void }>();
  const listeners = new Set<() => void>();
  const events: string[] = [];
  const state = {
    hidden: false,
    copies: 0,
    /** What the next renderers' draws come to. */
    outcome: 'ok' as DrawOutcome,
    rendered: 'live' as 'live' | 'held' | null,
    init: 'ok' as 'ok' | 'fails' | 'hangs',
    reattachFails: false,
    blocks: 0,
    settled: null as Promise<void> | null,
    started: 0,
    cannot: [] as unknown[],
    copyFails: false,
    presentFails: false,
  };
  const onPage: unknown[] = [];
  const element = () => {
    let width = 100;
    const self = {
      /** The number of the copy the canvas holds; a new size clears it. */
      holds: 0,
      get width() {
        return width;
      },
      set width(value: number) {
        width = value;
        self.holds = 0;
      },
      height: 60,
      className: '',
      dataset: {} as Record<string, string>,
      parentNode: null as unknown,
      setAttribute() {},
      remove() {
        const at = onPage.indexOf(self);
        if (at >= 0) onPage.splice(at, 1);
        self.parentNode = null;
      },
      getContext: () => ({
        drawImage: () => {
          clock.now += copyCost;
          state.copies++;
          if (state.copyFails) throw new Error('copy failed');
          self.holds = state.copies;
        },
      }),
    };
    return self;
  };
  const host = {
    appendChild(child: ReturnType<typeof element>) {
      child.remove();
      child.parentNode = host;
      onPage.push(child);
    },
  };

  function make(name: number) {
    let finish: (() => void) | undefined;
    const canvas = element();
    const renderer = {
      name,
      canvas,
      destroyed: false,
      lost: false,
      unseen: false,
      calls: [] as string[],
      app: { canvas },
      photoreal: layer,
      failure: undefined as unknown,
      loadProgress: () => 0.5,
      onContext: undefined as ((event: 'lost' | 'restored') => void) | undefined,
      holdBehindScreens: false,
      menuOpen: () => false,
      captionsHidden: false,
      avatarHidden: false,
      captionsShown: true,
      avatarShown: true,
      rendered: null as 'live' | 'held' | null,
      view: undefined as unknown,
      scale: undefined as unknown,
      layout: undefined as unknown,
      get pictureLost() {
        return renderer.lost || renderer.unseen;
      },
      get contextLost() {
        return renderer.lost;
      },
      setView: (view: unknown) => void (renderer.view = view),
      setRenderScale: (scale: unknown) => void (renderer.scale = scale),
      setHudLayout: (layout: unknown) => void (renderer.layout = layout),
      async init() {
        events.push(`init ${name}`);
        if (state.init === 'fails') throw new Error('no context');
        if (state.init === 'hangs') {
          await new Promise<void>((resolve) => (finish = resolve));
          if ((state.init as string) === 'fails') throw new Error('no context');
        }
        if (!renderer.destroyed) host.appendChild(canvas);
      },
      finish: () => finish?.(),
      showPhotoreal: () => void renderer.calls.push('show'),
      unsee: () => void (renderer.unseen = true),
      reattach() {
        renderer.calls.push('reattach');
        renderer.unseen = true;
        if (state.reattachFails) throw new Error('no layer');
      },
      draw() {
        renderer.calls.push('draw');
        renderer.rendered = null;
        if (renderer.lost) return 'waiting';
        if (state.outcome === 'ok') {
          renderer.unseen = false;
          renderer.rendered = state.rendered;
        }
        return state.outcome;
      },
      present: () => {
        if (state.presentFails) throw new Error('present failed');
        return !renderer.pictureLost;
      },
      frame() {},
      cameraLag: () => ({ x: name, y: 0 }),
      destroy() {
        renderer.destroyed = true;
        events.push(`destroy ${name}`);
        canvas.remove();
      },
      lose() {
        renderer.lost = true;
        renderer.onContext?.('lost');
      },
      restore() {
        renderer.lost = false;
        renderer.unseen = true;
        renderer.onContext?.('restored');
      },
    };
    return renderer;
  }

  const made: ReturnType<typeof make>[] = [];
  const picture = new GamePicture(
    {
      create: () => {
        const renderer = make(made.length);
        made.push(renderer);
        return renderer as unknown as PictureRenderer;
      },
      host: host as unknown as HTMLElement,
      world: new World([], [], 4),
      settings: () => ({ look: 'new' }) as Settings,
      menuOpen: () => true,
      attached: (renderer) =>
        events.push(`attached ${(renderer as never as { name: number }).name}`),
      detached: () => events.push('detached'),
      block: () => {
        state.blocks++;
        return () => void state.blocks--;
      },
      settled: () => state.settled,
      onHold: () => events.push('hold'),
      onCrash: () => events.push('crash'),
      onHealthy: () => events.push('healthy'),
      onStarted: () => void state.started++,
      onCannotStart: (failure) => void state.cannot.push(failure),
    },
    {
      now: () => clock.now,
      later: (run, ms) => {
        const timer = { at: clock.now + ms, run };
        timers.add(timer);
        return () => void timers.delete(timer);
      },
      hidden: () => state.hidden,
      onVisibility: (listener) => {
        listeners.add(listener);
        return () => void listeners.delete(listener);
      },
      onInput: (_, listener) => {
        listeners.add(listener);
        return () => void listeners.delete(listener);
      },
      createCanvas: () => element() as unknown as HTMLCanvasElement,
    },
  );
  /** Lets time pass, firing timers, with a draw every `frame` ms. */
  const pass = async (ms: number, frame = 100) => {
    for (const end = clock.now + ms; clock.now < end;) {
      clock.now += Math.min(frame, end - clock.now);
      for (const timer of [...timers])
        if (timer.at <= clock.now && timers.delete(timer)) timer.run();
      for (let i = 0; i < 4; i++) await Promise.resolve();
      picture.draw();
    }
  };
  const start = async () => {
    picture.start();
    await new Promise((resolve) => setTimeout(resolve, 0));
    picture.draw();
  };
  const last = () => made.at(-1)!;
  const alive = () => made.filter((r) => !r.destroyed);
  const count = (event: string) => events.filter((e) => e === event).length;
  const still = () => picture.frozen as unknown as ReturnType<typeof element> | null;
  const shown = () => !!still() && onPage.includes(still());
  return {
    picture,
    clock,
    timers,
    listeners,
    events,
    state,
    onPage,
    made,
    pass,
    start,
    last,
    alive,
    count,
    shown,
  };
}

test('a short loss: held, the frozen copy, step A on the same renderer, then healthy', async () => {
  const f = fixture();
  await f.start();
  await f.pass(100);
  expect(f.picture.held).toBe(false);
  expect(f.shown()).toBe(false);
  f.last().lose();
  expect(f.picture.held).toBe(true);
  expect(f.shown()).toBe(true);
  expect(f.picture.present()).toBe(false);
  await f.pass(500);
  f.last().restore();
  expect(f.last().calls.at(-1)).toBe('reattach');
  expect(f.picture.held).toBe(true);
  await f.pass(100);
  expect(f.picture.held).toBe(false);
  expect(f.shown()).toBe(false);
  expect(f.made).toHaveLength(1);
  expect(f.events).toEqual(['init 0', 'attached 0', 'hold', 'healthy']);
  expect(f.timers.size).toBe(0);
});

test('no restore: step B, the old renderer gone first, the new one follows everything', async () => {
  const f = fixture();
  await f.start();
  f.picture.setView('view' as unknown as ViewGeometry);
  f.picture.setRenderScale('scale' as unknown as RenderScale);
  f.picture.setHudLayout('layout' as unknown as HudLayout);
  f.picture.captionsHidden = true;
  f.picture.avatarHidden = true;
  await f.pass(100);
  f.last().lose();
  await f.pass(2900);
  expect(f.made).toHaveLength(1);
  await f.pass(200);
  expect(f.events.slice(3)).toEqual(['detached', 'destroy 0', 'init 1', 'attached 1', 'healthy']);
  expect(f.last()).toMatchObject({
    view: 'view',
    scale: 'scale',
    layout: 'layout',
    captionsHidden: true,
    avatarHidden: true,
    holdBehindScreens: true,
  });
  expect(f.last().menuOpen()).toBe(true);
  expect(f.last().calls).toContain('show');
  expect(f.picture.cameraLag(0)).toEqual({ x: 1, y: 0 });
  expect(f.picture.held).toBe(false);
  expect(f.state.blocks).toBe(0);
  // The old renderer says no more.
  f.made[0]!.lose();
  expect(f.picture.held).toBe(false);
});

test('three failed draws get step A, a layer that cannot be attached step B', async () => {
  const f = fixture();
  await f.start();
  f.state.outcome = 'failed';
  f.state.reattachFails = true;
  await f.pass(200);
  expect(f.picture.held).toBe(false);
  f.state.outcome = 'ok';
  await f.pass(100);
  f.state.outcome = 'failed';
  await f.pass(200);
  expect(f.picture.held).toBe(false);
  await f.pass(100);
  expect(f.made[0]!.calls).toContain('reattach');
  expect(f.made[0]!.destroyed).toBe(true);
  f.state.outcome = 'ok';
  await f.pass(1200);
  expect(f.made).toHaveLength(2);
  expect(f.picture.held).toBe(false);
});

test('100 failed tries leave nothing behind, with one timer at most', async () => {
  const f = fixture();
  await f.start();
  await f.pass(100);
  f.state.init = 'fails';
  f.last().lose();
  while (f.made.length < 101) {
    await f.pass(1000, 1000);
    expect(f.timers.size).toBeLessThanOrEqual(1);
    expect(f.alive().length).toBeLessThanOrEqual(1);
  }
  expect(f.alive()).toEqual([]);
  expect(f.state.blocks).toBe(0);
  // Only the frozen copy is on the page.
  expect(f.onPage).toHaveLength(1);
  expect(f.shown()).toBe(true);
  expect(f.picture.held).toBe(true);
  expect(f.count('crash')).toBe(1);
  expect(f.count('hold')).toBe(1);
  f.picture.destroy();
  expect(f.timers.size).toBe(0);
  expect(f.listeners.size).toBe(0);
  expect(f.onPage).toEqual([]);
}, 20000);

test('a start that hangs is given up after 30 s, and its late result never reaches the page', async () => {
  const f = fixture();
  await f.start();
  f.state.init = 'hangs';
  f.last().lose();
  await f.pass(3100);
  const slow = f.last();
  await f.pass(30000, 1000);
  expect(slow.destroyed).toBe(true);
  slow.finish();
  await f.pass(100);
  expect(f.onPage).not.toContain(slow.canvas);
  expect(f.picture.renderer).toBeUndefined();
  f.state.init = 'ok';
  await f.pass(2000);
  expect(f.picture.held).toBe(false);
  expect(f.alive()).toHaveLength(1);
});

test('the crash is told once after 10 s, healthy at the end, and a kept hold stays', async () => {
  const f = fixture();
  await f.start();
  await f.pass(100);
  f.state.init = 'fails';
  f.last().lose();
  await f.pass(9900);
  expect(f.count('crash')).toBe(0);
  await f.pass(200);
  expect(f.count('crash')).toBe(1);
  const release = f.picture.keepHold();
  f.state.init = 'ok';
  await f.pass(20000, 1000);
  expect(f.count('healthy')).toBe(1);
  expect(f.picture.renderer!.pictureLost).toBe(false);
  expect(f.shown()).toBe(false);
  expect(f.picture.held).toBe(true);
  release();
  release();
  expect(f.picture.held).toBe(false);
  expect(f.picture.log.losses).toBe(1);
  expect(f.picture.log.tries.at(-1)!.ended).toBe('ok');
});

test('a tap brings the next try forward only while the game is frozen', async () => {
  const f = fixture();
  await f.start();
  const tap = [...f.listeners].at(-1)!;
  tap();
  f.state.init = 'fails';
  f.last().lose();
  await f.pass(20000, 1000);
  const tries = f.made.length;
  f.state.init = 'ok';
  tap();
  await f.pass(100);
  expect(f.made).toHaveLength(tries + 1);
  expect(f.picture.held).toBe(false);
});

test('a hidden page gets a copy first, and no try until it is shown again', async () => {
  const f = fixture();
  await f.start();
  const [visibility] = f.listeners;
  await f.pass(100);
  const copies = f.state.copies;
  f.state.hidden = true;
  visibility!();
  expect(f.state.copies).toBe(copies + 1);
  f.last().lose();
  await f.pass(60000, 1000);
  expect(f.timers.size).toBe(0);
  expect(f.made).toHaveLength(1);
  f.state.hidden = false;
  visibility!();
  await f.pass(3100);
  expect(f.made).toHaveLength(2);
});

test('a hidden page is heard of even when presenting or copying it throws', async () => {
  for (const broken of ['presentFails', 'copyFails'] as const) {
    const f = fixture();
    await f.start();
    const [visibility] = f.listeners;
    await f.pass(100);
    f.state[broken] = true;
    f.state.hidden = true;
    expect(() => visibility!()).not.toThrow();
    f.last().lose();
    await f.pass(60000, 1000);
    // Hidden: no timer and no try.
    expect([f.timers.size, f.made.length]).toEqual([0, 1]);
  }
});

test('a copy that fails leaves the draws going and the last good copy whole', async () => {
  const f = fixture();
  await f.start();
  const good = () => f.picture.frozen as unknown as { holds: number; width: number };
  expect(good().holds).toBe(1);
  f.state.copyFails = true;
  await f.pass(1100);
  expect(f.state.copies).toBe(2);
  expect([good().holds, good().width, f.picture.held]).toEqual([1, 50, false]);
  // The next try keeps the pause between copies, also for a picture that is held.
  f.state.rendered = 'held';
  await f.pass(800);
  expect(f.state.copies).toBe(2);
  f.state.rendered = 'live';
  f.state.copyFails = false;
  await f.pass(300);
  expect([f.state.copies, good().holds]).toEqual([3, 3]);
  // For good over the canvas: a failure here throws nothing either.
  f.state.presentFails = true;
  expect(() => f.picture.freeze()).not.toThrow();
  expect(f.shown()).toBe(true);
});

test('a slow start is waited for without limit: held, unseen, no crash and nothing saved', async () => {
  const f = fixture();
  f.state.init = 'hangs';
  await f.start();
  await f.pass(120000, 1000);
  expect([f.made.length, f.picture.held, f.state.started]).toEqual([1, true, 0]);
  f.state.outcome = 'waiting';
  f.state.init = 'ok';
  f.last().finish();
  await f.pass(120000, 1000);
  expect([f.made.length, f.picture.progress()]).toEqual([1, 0.5]);
  // The canvas stays hidden until the viewport shows it.
  expect(f.last().calls).not.toContain('show');
  f.state.outcome = 'ok';
  await f.pass(100);
  expect([f.picture.held, f.state.started, f.state.cannot.length]).toEqual([false, 1, 0]);
  expect(f.events).toEqual(['init 0', 'attached 0']);
  expect(f.picture.log.tries).toEqual([]);
  expect(f.timers.size).toBe(0);
});

test('a start that fails gives up after the quick tries, and starts anew when asked', async () => {
  const f = fixture();
  f.state.init = 'fails';
  await f.start();
  await f.pass(10000);
  expect(f.made).toHaveLength(4);
  expect(f.alive()).toEqual([]);
  expect(f.state.cannot.map(String)).toEqual(['Error: no context']);
  expect([f.picture.held, f.state.blocks, f.timers.size]).toEqual([true, 0, 0]);
  expect(f.events).not.toContain('hold');
  await f.pass(60000, 1000);
  expect(f.made).toHaveLength(4);
  f.state.init = 'ok';
  await f.start();
  expect([f.made.length, f.picture.held, f.state.started]).toEqual([5, false, 1]);
  // And from here on a broken picture is repaired as ever.
  f.last().lose();
  await f.pass(3200);
  expect([f.made.length, f.picture.held]).toEqual([6, false]);
  f.picture.destroy();
  expect(f.listeners.size).toBe(0);
});

test('draws and layers that fail at the start are repaired like in a run', async () => {
  for (const outcome of ['failed', 'layer-failed'] as const) {
    const f = fixture();
    f.state.outcome = outcome;
    await f.start();
    await f.pass(600);
    expect(f.made.length).toBeGreaterThan(1);
    f.state.outcome = 'ok';
    await f.pass(5000);
    expect([f.state.started, f.picture.held, f.state.cannot.length]).toEqual([1, false, 0]);
    expect(f.events).not.toContain('hold');
  }
});

test('a context lost during the start is repaired, restored or not', async () => {
  for (const restored of [true, false]) {
    const f = fixture();
    f.state.outcome = 'waiting';
    await f.start();
    f.last().lose();
    f.state.outcome = 'ok';
    if (restored) f.last().restore();
    await f.pass(3200);
    expect([f.made.length, f.state.started, f.picture.held]).toEqual([restored ? 1 : 2, 1, false]);
    if (restored) expect(f.last().calls).toContain('reattach');
  }
});

test('a try at the start that fails while the page is hidden is not counted', async () => {
  const f = fixture();
  f.state.init = 'fails';
  await f.start();
  await f.pass(1500);
  expect(f.made).toHaveLength(3);
  // The last quick try is still on its way when the page is hidden, and fails there.
  f.state.init = 'hangs';
  await f.pass(3000);
  expect(f.made).toHaveLength(4);
  const [visibility] = f.listeners;
  f.state.hidden = true;
  visibility!();
  f.state.init = 'fails';
  f.last().finish();
  await f.pass(60000, 1000);
  expect([f.made.length, f.state.cannot.length]).toEqual([4, 0]);
  f.state.init = 'ok';
  f.state.hidden = false;
  visibility!();
  await f.pass(6000);
  expect([f.made.length, f.state.started, f.state.cannot.length]).toEqual([5, 1, 0]);
});

/** A keeper over a store that answers each write with `answer`. */
function kept(answer: () => boolean, continued = false) {
  const world = new World([], [], 17);
  const saves = createRunSaves({
    write: async () => answer(),
    read: async () => ({ status: 'none' }),
    expire: async () => false,
    remove: async () => true,
  });
  return { world, keeper: new RunKeeper(world, 2, 'profile-a', saves, continued) };
}
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

test('the save of a hold: saved only when the store took it, else the earlier one or none', async () => {
  let works = false;
  const fresh = kept(() => works);
  expect(fresh.keeper.saveState).toBe('none');
  fresh.keeper.holdSave();
  await settle();
  expect(fresh.keeper.saveState).toBe('none');
  works = true;
  fresh.world.step(emptyInput());
  fresh.keeper.holdSave();
  // Asked before the write ended: not yet.
  expect(fresh.keeper.saveState).toBe('none');
  await settle();
  expect(fresh.keeper.saveState).toBe('saved');
  // The same checkpoint again is not written again, and is still there.
  fresh.keeper.holdSave();
  await settle();
  expect(fresh.keeper.saveState).toBe('saved');
  works = false;
  fresh.world.step(emptyInput());
  fresh.keeper.holdSave();
  await settle();
  expect(fresh.keeper.saveState).toBe('earlier');
  // A continued run has its save from before.
  expect(kept(() => false, true).keeper.saveState).toBe('earlier');
});

test('an unsafe moment keeps the save of a hold due', async () => {
  const f = kept(() => true, true);
  f.world.step(emptyInput());
  f.world.mode = 'upgrade';
  f.keeper.holdSave();
  await settle();
  expect(f.keeper.saveState).toBe('earlier');
  expect(f.world.saveDue).toBe(true);
  f.world.mode = 'playing';
  f.keeper.takeDue();
  await settle();
  expect(f.keeper.saveState).toBe('saved');
});

test('the repair notes its steps, and nothing of an address or an account', async () => {
  resetGameLogForTests();
  const f = fixture();
  await f.start();
  f.last().lose();
  await f.pass(5000);
  const lines = logLines();
  for (const line of lines)
    expect(line).toMatch(
      /^\d+\.\ds (graphics context (lost|restored)|picture broken, run held|repair: (start step [AB]|cleanUp|crash|healthy|giveUp))$/,
    );
  expect(lines.join('\n')).toContain('repair: start step B');
  expect(lines.join('\n')).toContain('repair: healthy');
});

test('the last picture can be put over the canvas for good', async () => {
  const f = fixture({ copyCost: 1 });
  await f.start();
  expect(f.shown()).toBe(false);
  const copies = f.state.copies;
  f.picture.freeze();
  expect([f.shown(), f.state.copies]).toEqual([true, copies + 1]);
});

test('a blocked picture maker is let go and none is made until it is free again', async () => {
  let loads = 0,
    released = 0;
  const pictures = new PhotorealPictures(async () => {
    loads++;
    return { paint: () => 'ready', release: () => void released++ } as PictureMaker;
  });
  const hold = pictures.hold();
  await settle();
  expect(pictures.holding).toBe(true);
  const free = pictures.block();
  expect([pictures.holding, released]).toEqual([false, 1]);
  const other = pictures.hold();
  pictures.retry();
  await settle();
  expect([pictures.holding, loads]).toEqual([false, 1]);
  free();
  free();
  await settle();
  expect([pictures.holding, loads]).toEqual([true, 2]);
  hold();
  other();
  pictures.release();
});

/** A maker whose load waits for `arrive`; `check` runs its last check. */
function slowMaker() {
  const seen = { now: 0, contexts: 0, released: 0, check: () => {}, arrive: () => {} };
  const timers = new Set<() => void>();
  const pictures = new PhotorealPictures(
    (givenUp) =>
      new Promise<PictureMaker>((resolve, reject) => {
        seen.check = () => {
          if (givenUp()) reject(new Error('given up'));
          else seen.contexts++;
        };
        seen.arrive = () =>
          resolve({ paint: () => 'ready', release: () => void seen.released++ } as PictureMaker);
      }),
    {
      timers: {
        set: (run) => {
          timers.add(run);
          return run;
        },
        clear: (run) => void timers.delete(run as () => void),
      },
      now: () => seen.now,
    },
  );
  return { seen, pictures, timers };
}

test('a picture maker blocked while it loads makes no context, and that is no failure', async () => {
  const f = slowMaker();
  const hold = f.pictures.hold();
  const free = f.pictures.block();
  expect(f.pictures.settled()).toBeNull();
  f.seen.check();
  await settle();
  expect(f.seen.contexts).toBe(0);
  free();
  // No pause after a failure: the next one starts at once.
  f.seen.check();
  expect(f.seen.contexts).toBe(1);
  hold();
});

test('a start past its check is waited for until it has let go, at most a short while', async () => {
  for (const hung of [false, true]) {
    const f = slowMaker();
    const hold = f.pictures.hold();
    f.seen.check();
    f.pictures.block();
    let done = false;
    void f.pictures.settled()!.then(() => (done = true));
    await settle();
    expect(done).toBe(false);
    if (hung) {
      // The cap passes: its timer is fired by hand.
      f.seen.now = 3000;
      for (const run of [...f.timers]) run();
    } else f.seen.arrive();
    await settle();
    expect(done).toBe(true);
    expect(f.seen.released).toBe(hung ? 0 : 1);
    hold();
  }
});

test('step B makes its renderer only once the picture maker has let go', async () => {
  const f = fixture();
  await f.start();
  let free!: () => void;
  f.state.settled = new Promise<void>((resolve) => (free = resolve));
  f.last().lose();
  await f.pass(3200);
  expect(f.made).toHaveLength(1);
  expect(f.alive()).toEqual([]);
  free();
  await f.pass(100);
  expect(f.made).toHaveLength(2);
  expect(f.picture.held).toBe(false);
});

test('a key typed in a dialog or a text field is not one for the game', () => {
  const inside = (...of: string[]) =>
    ({
      closest: (selector: string) =>
        selector.split(',').some((part) => of.includes(part)) ? {} : null,
    }) as unknown as EventTarget;
  expect(keyForGame(inside())).toBe(true);
  expect(keyForGame(null)).toBe(true);
  for (const where of ['[role="dialog"]', 'dialog', 'input', 'textarea', '[contenteditable]'])
    expect(keyForGame(inside(where))).toBe(false);
});

test('the frozen copy is taken as often as its cost allows: 1 ms a second, 1 to 10 s', async () => {
  for (const [copyCost, pause] of [
    [0, 1000],
    [3, 3000],
    [50, 10000],
  ] as const) {
    const f = fixture({ copyCost });
    // The first picture of the start is copied.
    await f.start();
    expect(f.state.copies).toBe(1);
    await f.pass(pause - 100);
    expect(f.state.copies).toBe(1);
    await f.pass(200);
    expect(f.state.copies).toBe(2);
    expect(f.picture.frozen!.width).toBe(50);
    expect(f.picture.frozen!.dataset.copyMs).toBe(copyCost.toFixed(2));
    // Every built held picture is copied; one that is left as it is cannot be read.
    f.state.rendered = 'held';
    f.picture.draw();
    f.picture.draw();
    expect(f.state.copies).toBe(4);
    f.state.rendered = null;
    await f.pass(12000, 1000);
    expect(f.state.copies).toBe(4);
  }
});
