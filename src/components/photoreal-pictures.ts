import type { TankDesign } from '@/game/core/types';
import {
  frameRequest,
  iconRequest,
  stillRequest,
  type PaintResult,
  type PictureMaker,
  type PictureRequest,
  type PictureTarget,
  type SandRequest,
} from '@/game/render/photoreal/picture-request';
import { TankPose } from '@/game/render/tank-shapes';
import {
  browserClock,
  CARD_FRAME_MS,
  CARD_MAX_STALL_MS,
  cardKey,
  type CardClock,
} from './tank-card-renderer';

/*
 * The photoreal tank pictures (decision 237, docs/photoreal-only-spec.md section 5): one queue, one
 * cache and one GL context (the maker, `game/render/photoreal/thumbnail.ts`) for every tank picture
 * of the choosers, and for a live picture (portrait, editor) that paints into its own canvas. No
 * WebGL and no DOM here, so the rules are tested without a GPU.
 *
 * The rules: the order is a live picture, then the asks of the screen. Nothing is drawn ahead: no
 * maker is made, no gun loaded and no picture drawn for a screen that is not there. After a
 * failure the maker is dropped (a context or maker failure) or the ask goes to the back of the
 * queue (a bad design), and it is tried again after a growing pause, as long as somebody waits for
 * it. After `PICTURE_TRIES` failures in a row the picture, or the maker, is given up until a new
 * occasion. Nothing here touches the game, and nothing here draws the old tank.
 */

export type { PictureMaker, PictureTarget };

export interface PictureTimers {
  set(run: () => void, ms: number): unknown;
  clear(handle: unknown): void;
}

const browserTimers: PictureTimers = {
  set: (run, ms) => setTimeout(run, ms),
  clear: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

/** Everything the queue takes from the page, so a test can stand in for it. */
export interface PictureEnv {
  timers: PictureTimers;
  now(): number;
  /** Resolves at the next animation frame. */
  frame(): Promise<void>;
  makeTarget(): PictureTarget;
  /** Frees the pixels of a target. */
  closeTarget(target: PictureTarget): void;
  /** How many gun textures may go up to the GPU in one turn. */
  uploads(): number;
  /** True while a game draws behind: then one picture a frame, else several in one turn. */
  busy(): boolean;
}

const browserEnv: PictureEnv = {
  timers: browserTimers,
  now: () => performance.now(),
  frame: () =>
    new Promise<void>((resolve) =>
      typeof requestAnimationFrame === 'function'
        ? requestAnimationFrame(() => resolve())
        : setTimeout(resolve, 16),
    ),
  makeTarget: () => document.createElement('canvas'),
  closeTarget: (target) => {
    // A canvas of no size holds no pixels.
    target.width = target.height = 0;
  },
  uploads: () => 1,
  busy: () => true,
};

/** A picture that is still waiting for its guns after this long is a failed try (a design). */
export const PICTURE_TIMEOUT_MS = 5000;
/** A maker that is not there after this long is given up: a slow phone compiling is not. */
export const PICTURE_LOAD_TIMEOUT_MS = 20000;
/** With no game drawing behind, pictures are painted for about this long before a frame is waited for. */
export const PICTURE_TURN_MS = 8;
/** The maker is let go this long after the last hold, ask or play. */
export const PICTURE_IDLE_MS = 10000;
/** The pause after a failure: this, doubling each time, at most `PICTURE_PAUSE_MAX_MS`. */
export const PICTURE_PAUSE_MS = 250;
export const PICTURE_PAUSE_MAX_MS = 30000;
/**
 * How often a picture whose gun fails is tried: then it is left alone (no timer, load or paint)
 * until a new occasion: opened again, the page shown again, `online`, or other guns. The maker
 * has as many tries in a row: then none is made until the page is shown again, `online`, a
 * screen with pictures opens, or the game's picture is whole after a repair. A live picture that
 * gives a gun up is painted without it until a try with it comes through.
 */
export const PICTURE_TRIES = 5;
/** The finished pictures are kept up to this many bytes of pixels (decision: 24 MB). */
export const PICTURE_CACHE_BYTES = 24 * 1024 * 1024;

/** A tank card's picture fills its box; a part's icon is drawn at the icons' size rule. */
export type PictureKind = 'card' | 'icon';

/** The cache key of a picture: what it shows, its size and the pixels per card pixel. */
export const pictureKey = (
  design: Pick<TankDesign, 'parts'>,
  size: number,
  scale: number,
  kind: PictureKind = 'card',
) => `${cardKey(design, size)}x${scale}${kind === 'card' ? '' : `:${kind}`}`;

/** The finished pictures as pixels, forgotten by bytes (oldest asked first) and closed when forgotten. */
export class PictureStore {
  private readonly entries = new Map<string, { target: PictureTarget; bytes: number }>();
  private total = 0;
  constructor(
    readonly limitBytes: number,
    private readonly close: (target: PictureTarget) => void,
  ) {}
  get size() {
    return this.entries.size;
  }
  get bytes() {
    return this.total;
  }
  has(key: string) {
    return this.entries.has(key);
  }
  get(key: string): PictureTarget | undefined {
    const entry = this.entries.get(key);
    if (!entry) return undefined;
    // Asked for now: it moves to the end of the order.
    this.entries.delete(key);
    this.entries.set(key, entry);
    return entry.target;
  }
  set(key: string, target: PictureTarget) {
    const old = this.entries.get(key);
    if (old) {
      this.total -= old.bytes;
      if (old.target !== target) this.close(old.target);
    }
    const bytes = target.width * target.height * 4;
    this.entries.delete(key);
    this.entries.set(key, { target, bytes });
    this.total += bytes;
    // The one just made stays, however large.
    while (this.total > this.limitBytes && this.entries.size > 1) {
      const [oldKey, oldest] = this.entries.entries().next().value!;
      this.entries.delete(oldKey);
      this.total -= oldest.bytes;
      this.close(oldest.target);
    }
  }
}

/** One timer for everything that waits for a time: pauses, the maker's start, the idle release. */
class Wakes {
  private readonly entries = new Map<number, { at: number; run: () => void }>();
  private next = 1;
  private handle: unknown = null;
  constructor(
    private readonly timers: PictureTimers,
    private readonly now: () => number,
  ) {}
  /** Runs `run` at `at`; returns the function that takes it back. */
  at(at: number, run: () => void): () => void {
    const id = this.next++;
    this.entries.set(id, { at, run });
    this.arm();
    return () => {
      if (this.entries.delete(id)) this.arm();
    };
  }
  get pending() {
    return this.entries.size;
  }
  private arm() {
    if (this.handle !== null) this.timers.clear(this.handle);
    this.handle = null;
    let first = Infinity;
    for (const entry of this.entries.values()) first = Math.min(first, entry.at);
    if (first === Infinity) return;
    this.handle = this.timers.set(() => this.fire(), Math.max(0, first - this.now()));
  }
  private fire() {
    this.handle = null;
    const now = this.now();
    for (const [id, entry] of [...this.entries])
      if (entry.at <= now) {
        this.entries.delete(id);
        entry.run();
      }
    this.arm();
  }
}

/** The maker finished loading after it was let go, with nobody waiting: not a failure. */
class MakerReleasedError extends Error {
  constructor() {
    super('picture maker released while loading');
  }
}

interface Waiter {
  resolve: (picture: PictureTarget | null) => void;
  /**
   * The picture, or the maker, failed for the last time (`PICTURE_TRIES`); the ask stays for a new
   * occasion.
   */
  gaveUp?: () => void;
}

interface Job extends Tries {
  key: string;
  design: TankDesign;
  size: number;
  scale: number;
  kind: PictureKind;
  waiters: Set<Waiter>;
  /** The place in the queue; a failed design goes to the back by taking a new one. */
  seq: number;
}

/** The answer of an ask: the picture, or null when nobody waits for it any more. */
export interface PictureAsk {
  done: Promise<PictureTarget | null>;
  /** The caller left (unmounted, scrolled away): the ask leaves the queue when nobody else waits. */
  cancel(): void;
}

/** What a live picture's paint says. `unavailable`: no maker now (it is being made, or lost). */
export type LivePaint = PaintResult | 'unavailable';

/** A screen that paints a tank into its own canvas at each draw (the portrait, the editor). */
export interface LivePictures {
  paint(target: PictureTarget, request: PictureRequest): LivePaint;
  /** Paints the still sand (the editor's background), by the same rules as `paint`. */
  sand(target: PictureTarget, request: SandRequest): LivePaint;
  /**
   * Calls `listener` when painting again makes sense after a paint that was not `ready`: the maker
   * is there (again), the guns may be in, or a pause after a failure is over. A screen that only
   * draws on a change needs this. Returns the function that stops it.
   */
  subscribe(listener: () => void): () => void;
  /**
   * The screen shows no tank now (it is empty, or not visible): the guns of the last paint are let
   * go, and no call comes until the next paint. The maker stays.
   */
  clear(): void;
  /**
   * The maker is given up: nothing is painted, so the screen shows no loader and does no work for a
   * paint. Its listeners are called when this starts.
   */
  spent(): boolean;
  /**
   * No picture is to come: the maker is given up, or this picture's guns are and it cannot be
   * painted without them. The screen shows no loader.
   */
  gaveUp(): boolean;
  /** Lets the maker go (10 s later, if nothing else holds it). */
  release(): void;
}

/** A picture's tries with its guns: how many failed, and when the next may be. */
interface Tries {
  failures: number;
  /** Not tried before this time; never again (until a new occasion) when infinite. */
  notBefore: number;
}

/** What the queue keeps for one live picture. */
interface Listening extends Tries {
  /** The guns of its last paint: other ones start the tries again. */
  guns: string;
  /** The guns it gave up: painted without them, until a try with them comes through. */
  lost: readonly number[];
  /** Each gun's failed tries in a row; at `PICTURE_TRIES` it is not tried until a new occasion. */
  tries: Map<number, number>;
  /** The last picture painted without `lost`, so that the same ask is not drawn twice. */
  drawn: { paint: unknown; lost: string; maker: PictureMaker | null } | null;
  /**
   * While the screen shows its picture without the lost guns: tries the guns again with no call to
   * the screen, and answers whether it has something new to show.
   */
  look: (() => boolean) | null;
  /** Since when a paint has been waiting for its guns (null: it is not). */
  since: number | null;
  listeners: Set<() => void>;
  /** The last paint was not `ready`. */
  wants: boolean;
  /** Takes back the call that is on its way. */
  pending: (() => void) | null;
}

/** The guns a live picture does not try until a new occasion. */
const outOfTries = (live: Listening) =>
  [...live.tries].filter(([, count]) => count >= PICTURE_TRIES).map(([type]) => type);

export type PictureOptions = Partial<PictureEnv> & {
  loadTimeoutMs?: number;
  timeoutMs?: number;
  idleMs?: number;
  cacheBytes?: number;
};

export class PhotorealPictures {
  /** The finished pictures. */
  readonly store: PictureStore;
  /** How many makers were made. */
  made = 0;
  private maker: PictureMaker | null = null;
  private making: Promise<PictureMaker> | null = null;
  /** Gives up the load on its way: it loses its context at once (see `createPictureMaker`). */
  private loading: AbortController | null = null;
  private readonly lives = new Set<Listening>();
  private cancelLiveWake: (() => void) | null = null;
  private readonly env: PictureEnv;
  private readonly loadTimeoutMs: number;
  private readonly timeoutMs: number;
  private readonly idleMs: number;
  private readonly wakes: Wakes;
  private readonly jobs = new Map<string, Job>();
  private seq = 0;
  /** Numbers the pictures that hold guns in the maker (`PictureRequest.holder`). */
  private holders = 0;
  /** Counts the drops of the maker: a loop of an older one stops at its next look. */
  private generation = 0;
  private loopGeneration: number | null = null;
  private current: Job | null = null;
  private visible = true;
  /** How many callers want no context of the maker's now (`block`). */
  private blocks = 0;
  private holds = 0;
  private readonly plays = new Set<() => void>();
  /** The pause after the last maker failure; 0 after a success. */
  private backoff = 0;
  private blockedUntil = 0;
  /** Maker failures in a row; at `PICTURE_TRIES` the maker is given up. */
  private failures = 0;
  /** The game's own picture is broken: see `gameBroke`. */
  private broken = false;
  /**
   * The picture whose paint broke the maker last: while it still waits, only its own success makes
   * the pause short again, or another picture's success would let it break a maker every 250 ms.
   */
  private culprit: Listening | Job | null = null;
  private cancelRetry: (() => void) | null = null;
  private cancelIdleWake: (() => void) | null = null;
  private scheduled = false;

  constructor(
    /** On `signal` it leaves no context behind, at once, and takes itself down. */
    private readonly load: (signal: AbortSignal) => Promise<PictureMaker>,
    options: PictureOptions = {},
  ) {
    this.env = { ...browserEnv, ...options };
    this.loadTimeoutMs = options.loadTimeoutMs ?? PICTURE_LOAD_TIMEOUT_MS;
    this.timeoutMs = options.timeoutMs ?? PICTURE_TIMEOUT_MS;
    this.idleMs = options.idleMs ?? PICTURE_IDLE_MS;
    this.wakes = new Wakes(this.env.timers, () => this.env.now());
    this.store = new PictureStore(options.cacheBytes ?? PICTURE_CACHE_BYTES, (t) =>
      this.env.closeTarget(t),
    );
  }

  /** The picture if it is already made, else undefined. Never starts anything. */
  peek(
    design: TankDesign,
    size: number,
    scale: number,
    kind: PictureKind = 'card',
  ): PictureTarget | undefined {
    return this.store.get(pictureKey(design, size, scale, kind));
  }

  /** False while no maker may be there: the page is hidden, or one is blocked. */
  private get open() {
    return this.visible && !this.blocks;
  }

  private get spent() {
    return this.failures >= PICTURE_TRIES;
  }

  /** True while a new maker may be made. */
  private get mayStart() {
    return this.open && !this.spent && !this.broken;
  }

  /**
   * The game's own picture is broken and being repaired, until `gameHealthy`: no maker is made,
   * and one that fails meanwhile uses up no try.
   */
  gameBroke() {
    this.broken = true;
  }

  /** The game's picture is whole again, or the game is gone: the maker starts over. */
  gameHealthy() {
    if (!this.broken) return;
    this.broken = false;
    this.retry();
  }

  /**
   * Lets the maker go and makes none until the returned call: the asks wait, and go on then. For
   * the game's repair, which needs the context to itself.
   */
  block(): () => void {
    this.blocks++;
    this.dropMaker();
    let over = false;
    return () => {
      if (over) return;
      over = true;
      if (--this.blocks === 0) this.goOn();
    };
  }

  /** True while a maker (a GL context) is held. */
  get holding() {
    return this.maker !== null;
  }

  /** How many asks are in the queue. */
  get queued() {
    return this.jobs.size;
  }

  /** The timers waiting right now; at most one is real (see `Wakes`). */
  get wakesPending() {
    return this.wakes.pending;
  }

  /**
   * Asks for the picture of a design in a square of `size` card pixels at `scale` canvas pixels per
   * pixel. It answers with the picture once made, however long that takes; asking twice for the
   * same one makes it once.
   */
  ask(
    design: TankDesign,
    size: number,
    scale: number,
    options: { kind?: PictureKind; gaveUp?: () => void } = {},
  ): PictureAsk {
    const kind = options.kind ?? 'card',
      key = pictureKey(design, size, scale, kind),
      known = this.store.get(key);
    if (known) return { done: Promise.resolve(known), cancel() {} };
    let job = this.jobs.get(key);
    if (!job) {
      job = {
        key,
        design,
        size,
        scale,
        kind,
        waiters: new Set(),
        seq: ++this.seq,
        failures: 0,
        notBefore: 0,
      };
      this.jobs.set(key, job);
    } else if (job.notBefore === Infinity) {
      // Opened again: the tries start over.
      job.failures = 0;
      job.notBefore = 0;
    }
    const waiter = { gaveUp: options.gaveUp } as Waiter,
      made = job;
    const done = new Promise<PictureTarget | null>((resolve) => {
      waiter.resolve = resolve;
    });
    made.waiters.add(waiter);
    // Told after this turn, never from inside the ask.
    if (this.spent)
      queueMicrotask(() => {
        if (this.spent && made.waiters.has(waiter)) waiter.gaveUp?.();
      });
    this.cancelIdle();
    this.schedule();
    return {
      done,
      cancel: () => {
        if (!made.waiters.delete(waiter)) return;
        waiter.resolve(null);
        this.leave(made);
      },
    };
  }

  /**
   * A screen with pictures keeps the maker while it is open: the maker is made now (its context,
   * its shader, the atlas), not at the first ask. Returns the function that lets it go; the maker
   * goes `idleMs` after the last hold, ask or play.
   */
  hold(): () => void {
    // A screen with pictures opens again; or, with the maker given up, another view opens over one
    // that still holds it. A view holds once, as it mounts, so a re-render or a scroll asks nothing.
    // Such a view also gives a live picture that gave up its guns new tries.
    if (this.holds++ === 0 || this.spent) this.retry();
    else this.retryGivenUp();
    this.cancelIdle();
    this.warm();
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.holds--;
      this.armIdle();
    };
  }

  /**
   * A live picture (step 8, 9): paints into the caller's canvas at the caller's own pace, with the
   * caller's identity (`uid`, `layout`) and transform. It holds the maker while it lives. It goes
   * before every ask: a paint is made in the caller's frame, and the queue draws only between frames.
   */
  live(): LivePictures {
    const release = this.hold();
    const self: Listening = {
      listeners: new Set(),
      wants: false,
      pending: null,
      guns: '',
      lost: [],
      tries: new Map(),
      drawn: null,
      look: null,
      since: null,
      failures: 0,
      notBefore: 0,
    };
    this.lives.add(self);
    const holder = ++this.holders;
    const settle = (result: LivePaint) => {
      self.wants = result !== 'ready';
      if (result === 'unavailable') this.wakeLive();
      else if (result === 'waiting') this.tellLater(self, result);
      return result;
    };
    type Paint = (maker: PictureMaker, without: readonly number[]) => PaintResult;
    /** One paint leaving out `without`, with the guns it could not be painted for. */
    const run = (paint: Paint, without: readonly number[]) => {
      let missing: readonly number[] = [],
        failed: readonly number[] = [];
      const result = this.paintLive(self, (maker) => {
        const made = paint(maker, without);
        if (made !== 'ready') {
          missing = maker.lostGuns?.() ?? [];
          failed = maker.failedGuns?.() ?? [];
        }
        return made;
      });
      return { result, missing, failed };
    };
    /** As for a card: a wait for the guns that is too long is a failed try. */
    const timed = (result: LivePaint): LivePaint => {
      if (result !== 'waiting') {
        self.since = null;
        return result;
      }
      self.since ??= this.env.now();
      if (this.env.now() - self.since <= this.timeoutMs) return result;
      self.since = null;
      // (A look at the next frame may be on its way: the next try has its own time.)
      self.pending?.();
      return 'failed';
    };
    /**
     * A paint of this picture, unless it waits for its next try; and, while that does not come
     * through, one without the guns it gave up. Each gun has its own tries: only one that failed,
     * or was waited for too long, is given up.
     */
    const attempt = (paint: Paint): LivePaint => {
      let result: LivePaint = 'failed';
      self.look = null;
      while (this.env.now() >= self.notBefore) {
        const out = outOfTries(self);
        // All it gave up is out of tries, and that very picture is drawn already.
        if (
          out.length &&
          out.length === self.lost.length &&
          self.drawn?.paint === paint &&
          self.drawn.maker === this.maker &&
          self.drawn.lost === [...out].sort().join()
        ) {
          self.notBefore = 0;
          return settle('ready');
        }
        const full = run(paint, out);
        result = timed(full.result);
        if (result === 'ready') {
          self.failures = 0;
          self.notBefore = 0;
          self.lost = out;
          self.drawn = null;
          for (const type of self.tries.keys()) if (!out.includes(type)) self.tries.delete(type);
          return settle(result);
        }
        if (result === 'unavailable') return settle(result);
        // A gun given up before that this paint did not miss is in again.
        if (full.missing.length) {
          self.lost = self.lost.filter((type) => out.includes(type) || full.missing.includes(type));
          for (const type of self.tries.keys())
            if (!out.includes(type) && !full.missing.includes(type)) self.tries.delete(type);
        }
        if (result === 'waiting') {
          settle(result);
          break;
        }
        self.wants = true;
        // The guns this try counts against: those that failed, or all it has waited for.
        const named = full.result === 'waiting' ? full.missing : full.failed;
        if (!named.length) {
          // No gun is named: the tries are the picture's.
          this.failedTry(self);
          // The last try: nothing is left to tell or to make a maker for.
          if (self.notBefore === Infinity) self.wants = false;
          else this.tellLater(self, result);
          break;
        }
        let most = 0,
          gone = false;
        for (const type of named) {
          const count = (self.tries.get(type) ?? 0) + 1;
          self.tries.set(type, count);
          if (count < PICTURE_TRIES) most = Math.max(most, count);
          else {
            gone = true;
            if (!self.lost.includes(type)) self.lost = [...self.lost, type];
          }
        }
        // Painted again at once, without the guns that have had their last try.
        if (gone) continue;
        self.notBefore = this.env.now() + PICTURE_PAUSE_MS * 2 ** (most - 1);
        this.tellLater(self, result);
        break;
      }
      if (!self.lost.length) return result;
      const lost = [...self.lost].sort().join();
      if (
        self.drawn?.paint !== paint ||
        self.drawn.lost !== lost ||
        self.drawn.maker !== this.maker
      ) {
        const rest = run(paint, self.lost);
        if (rest.result === 'waiting' || rest.result === 'unavailable') return settle(rest.result);
        if (rest.result !== 'ready') return rest.result;
        self.drawn = { paint, lost, maker: this.maker };
      }
      // Shown without them: the screen is not called again until there is something new.
      self.look = () => {
        const before = self.lost.join();
        attempt(paint);
        return self.lost.join() !== before;
      };
      return 'ready';
    };
    const clear = () => {
      self.wants = false;
      self.since = null;
      self.drawn = self.look = null;
      self.pending?.();
      this.maker?.drop?.(holder);
    };
    return {
      paint: (target, request) => {
        const guns = [...(request.circles?.weapons ?? [])].sort().join();
        if (guns !== self.guns) {
          self.guns = guns;
          self.failures = 0;
          self.notBefore = 0;
          self.since = null;
          self.tries.clear();
          self.lost = self.lost.filter((type) => request.circles.weapons.includes(type));
        }
        return attempt((maker, without) =>
          maker.paint(target, {
            ...request,
            holder,
            uploads: this.env.uploads(),
            ...(without.length ? { without } : {}),
          }),
        );
      },
      sand: (target, request) => attempt((maker) => maker.paintSand?.(target, request) ?? 'failed'),
      subscribe: (listener) => {
        self.listeners.add(listener);
        return () => void self.listeners.delete(listener);
      },
      clear,
      spent: () => this.spent,
      gaveUp: () => this.spent || (self.notBefore === Infinity && !self.lost.length),
      release: () => {
        clear();
        self.listeners.clear();
        this.lives.delete(self);
        release();
      },
    };
  }

  private paintLive(who: Listening, paint: (maker: PictureMaker) => PaintResult): LivePaint {
    const maker = this.maker;
    if (!this.open || !maker) return 'unavailable';
    try {
      const result = paint(maker);
      if (result === 'ready') this.succeeded(who);
      return result;
    } catch {
      this.makerFailed(who);
      return 'unavailable';
    }
  }

  /** A paint came through: the next maker failure pauses briefly again (see `culprit`). */
  private succeeded(who: Listening | Job | null) {
    const culprit = this.culprit;
    const waits =
      culprit !== null &&
      culprit !== who &&
      ('listeners' in culprit ? this.lives.has(culprit) : this.jobs.get(culprit.key) === culprit);
    if (waits) return;
    this.culprit = null;
    this.backoff = this.failures = 0;
  }

  /** A gun failed: the next try after a doubling pause, none after `PICTURE_TRIES`. */
  private failedTry(tries: Tries) {
    tries.failures++;
    tries.notBefore =
      tries.failures < PICTURE_TRIES
        ? this.env.now() + PICTURE_PAUSE_MS * 2 ** (tries.failures - 1)
        : Infinity;
  }

  /** A gun has loaded: the live pictures that gave it up try it again. */
  private gunLoaded(type: number) {
    for (const live of this.lives) {
      if (!live.lost.includes(type)) continue;
      live.tries.delete(type);
      live.notBefore = 0;
      live.since = null;
      live.pending?.();
      live.look = null;
      live.wants = true;
      this.tell(live);
    }
  }

  private tell(self: Listening) {
    if (!self.wants) return;
    self.wants = false;
    for (const listener of [...self.listeners]) listener();
  }

  /** `waiting`: at the next frame. `failed` (the gun is asked for again): when its next try is due. */
  private tellLater(self: Listening, result: 'waiting' | 'failed') {
    if (self.pending) return;
    const run = () => {
      self.pending = null;
      const look = self.look;
      if (look) {
        if (!look()) return;
        self.wants = true;
      }
      this.tell(self);
    };
    if (result === 'failed') {
      const cancel = this.wakes.at(self.notBefore, run);
      self.pending = () => {
        self.pending = null;
        cancel();
      };
      return;
    }
    let alive = true;
    self.pending = () => {
      alive = false;
      self.pending = null;
    };
    void this.env.frame().then(() => {
      if (alive) run();
    });
  }

  /** A live picture waits for a maker: make one, now or when the pause after a failure is over. */
  private wakeLive() {
    if (!this.mayStart || this.maker || this.making || this.cancelLiveWake) return;
    if (![...this.lives].some((live) => live.wants)) return;
    if (this.env.now() < this.blockedUntil) {
      this.cancelLiveWake = this.wakes.at(this.blockedUntil, () => {
        this.cancelLiveWake = null;
        this.wakeLive();
      });
      return;
    }
    this.warm();
  }

  /**
   * Plays a tank (decision 272): paints each step of its art into `target` (the card's own canvas)
   * from the second frame (the first is the still picture). `onFrame` is called after each painted
   * frame; `onEnd` once when it stops, however it stops. One tank plays at a time: a new play stops
   * the one before. Returns the function that stops it.
   */
  play(
    design: TankDesign,
    size: number,
    scale: number,
    target: PictureTarget,
    onFrame: () => void,
    onEnd: () => void,
    clock: CardClock = browserClock,
  ): () => void {
    const pose = new TankPose(design),
      previous = [...this.plays];
    let last: number | null = null,
      owed = 0,
      request = 0,
      waitingSince: number | null = null,
      stopped = false,
      maker: PictureMaker | null = null,
      base: PictureRequest | null = null;
    const holder = ++this.holders,
      tries: Tries = { failures: 0, notBefore: 0 };
    const stop = () => {
      if (stopped) return;
      stopped = true;
      this.maker?.drop?.(holder);
      clock.cancel(request);
      this.plays.delete(stop);
      this.armIdle();
      onEnd();
    };
    const tick = (now: number) => {
      request = clock.request(tick);
      owed += Math.min(CARD_MAX_STALL_MS, last === null ? 0 : now - last);
      last = now;
      const frames = Math.floor(owed / CARD_FRAME_MS);
      if (!frames) return;
      owed -= frames * CARD_FRAME_MS;
      for (let i = 0; i < frames; i++) pose.step();
      if (this.env.now() < tries.notBefore) return;
      let result: PaintResult;
      try {
        result = maker!.paint(target, {
          ...frameRequest(base!, pose.bubbles()),
          holder,
          uploads: this.env.uploads(),
        });
      } catch {
        // A lost context: the play ends and the maker is dropped; the next ask makes a new one.
        this.makerFailed();
        stop();
        return;
      }
      if (result === 'ready') {
        this.succeeded(null);
        waitingSince = null;
        tries.failures = tries.notBefore = 0;
        onFrame();
        return;
      }
      if (result === 'failed') {
        this.failedTry(tries);
        if (tries.notBefore === Infinity) stop();
        return;
      }
      // The guns are still loading: the next frame tries again.
      waitingSince ??= now;
      if (now - waitingSince >= this.timeoutMs) stop();
    };
    // Registered before the ones before end, so an `onEnd` that starts another tank ends this one
    // in turn, and never leaves two loops running.
    this.plays.add(stop);
    this.cancelIdle();
    for (const other of previous) other();
    if (stopped) return stop;
    if (!this.open || (!this.maker && !this.mayStart)) {
      stop();
      return stop;
    }
    const generation = this.generation;
    this.getMaker().then(
      (made) => {
        if (stopped) return this.armIdle();
        maker = made;
        base = stillRequest(design, size, scale, 1);
        request = clock.request(tick);
      },
      (error: unknown) => {
        // (Not one that another waiter of the same load has counted already.)
        if (generation === this.generation && !(error instanceof MakerReleasedError))
          this.makerFailed();
        stop();
      },
    );
    return stop;
  }

  /** The page is hidden: the context goes, the asks stay and go on when it is visible again. */
  suspend() {
    this.visible = false;
    this.dropMaker();
  }

  unsuspend() {
    if (this.visible) return;
    this.visible = true;
    this.retry();
  }

  /**
   * A new occasion (the page shown again, `online`, a screen with pictures opened): no pause, no
   * given-up picture and no given-up maker is left from before. A screen that holds the maker gets
   * it at once, and its live pictures are told when it is there, whether they tried to paint
   * meanwhile or not.
   */
  retry() {
    this.failures = 0;
    this.goOn();
  }

  /** New tries for the live pictures that are out of them; nothing else starts over. */
  private retryGivenUp() {
    for (const live of this.lives) {
      if (live.notBefore !== Infinity && !outOfTries(live).length) continue;
      live.failures = live.notBefore = 0;
      live.tries.clear();
      live.drawn = live.look = null;
      live.since = null;
      live.wants = true;
      if (this.maker) this.tell(live);
    }
  }

  /** Goes on with no pause; the maker's tries are not given back. */
  private goOn() {
    if (!this.open) return;
    this.backoff = this.blockedUntil = 0;
    this.culprit = null;
    this.cancelLiveWake?.();
    this.cancelLiveWake = null;
    for (const job of this.jobs.values()) job.failures = job.notBefore = 0;
    for (const live of this.lives) {
      live.pending?.();
      live.failures = live.notBefore = 0;
      live.tries.clear();
      live.drawn = live.look = null;
      live.since = null;
      live.wants = true;
    }
    if (this.holds > 0) this.warm();
    if (this.maker) for (const live of this.lives) this.tell(live);
    this.schedule();
    this.wakeLive();
  }

  /** Lets go of the GL context now. Plays end; the asks stay (a later one makes a new maker). */
  release() {
    this.dropMaker();
    this.schedule();
  }

  // ---- the queue ----

  private warm() {
    if (!this.mayStart || this.maker || this.making || this.env.now() < this.blockedUntil) return;
    this.getMaker().catch((error: unknown) => {
      if (!(error instanceof MakerReleasedError)) this.makerFailed();
      else this.wakeLive();
    });
  }

  private wanted(job: Job) {
    return job.waiters.size > 0;
  }

  /** An ask nobody waits for any more leaves the queue (unless it is being made now). */
  private leave(job: Job) {
    if (!this.wanted(job) && job !== this.current) this.forget(job);
    this.armIdle();
    this.schedule();
  }

  /** Takes this very job out of the queue: a later ask for the same picture has the same key. */
  private forget(job: Job) {
    if (this.jobs.get(job.key) === job) this.jobs.delete(job.key);
  }

  private schedule() {
    if (this.scheduled) return;
    this.scheduled = true;
    queueMicrotask(() => {
      this.scheduled = false;
      this.step();
    });
  }

  private nextDue(): Job | null {
    const now = this.env.now();
    let best: Job | null = null;
    for (const job of this.jobs.values()) {
      if (!this.wanted(job) || job.notBefore > now) continue;
      if (!best || job.seq < best.seq) best = job;
    }
    return best;
  }

  private step() {
    if (this.cancelRetry) {
      this.cancelRetry();
      this.cancelRetry = null;
    }
    // With no maker and none to be made, the asks just wait.
    if (!this.open || (!this.maker && !this.making && !this.mayStart)) return;
    if (this.loopGeneration === this.generation) return;
    const now = this.env.now();
    if (!this.nextDue()) {
      // Nothing due: wait for the first that will be, and let the maker go when nothing is left.
      let first = Infinity;
      for (const job of this.jobs.values())
        if (this.wanted(job)) first = Math.min(first, job.notBefore);
      if (first < Infinity) this.cancelRetry = this.wakes.at(first, () => this.step());
      else this.armIdle();
      return;
    }
    if (now < this.blockedUntil) {
      this.cancelRetry = this.wakes.at(this.blockedUntil, () => this.step());
      return;
    }
    void this.run();
  }

  private async run() {
    const generation = this.generation;
    this.loopGeneration = generation;
    try {
      /** When this turn's painting began (null: not yet). */
      let turn: number | null = null;
      for (;;) {
        if (!this.open || generation !== this.generation) return;
        const job = this.nextDue();
        if (!job) return;
        let maker: PictureMaker;
        try {
          maker = await this.getMaker();
        } catch (error) {
          if (generation === this.generation && !(error instanceof MakerReleasedError))
            this.makerFailed();
          return;
        }
        if (generation !== this.generation) return;
        turn ??= this.env.now();
        this.current = job;
        let outcome: 'done' | 'failed' | 'gone' | 'stale';
        try {
          outcome = await this.paintJob(maker, job, generation);
        } catch {
          // The device cannot draw, or the maker broke: drop it, keep the ask, make a new one later.
          if (generation === this.generation) this.makerFailed(job);
          return;
        } finally {
          // (After a drop of the maker a newer loop may already paint another one.)
          if (this.current === job) this.current = null;
          // Left while it was being made: it goes now, however this try ended.
          if (!this.wanted(job)) this.leave(job);
        }
        if (outcome === 'stale') return;
        if (outcome === 'failed') this.designFailed(job);
        // With a game behind one picture a frame, else as many asks as fit in a short turn. The
        // page and a live picture are drawn in between.
        const more =
          !this.env.busy() && this.nextDue() !== null && this.env.now() - turn < PICTURE_TURN_MS;
        if (more) continue;
        await this.env.frame();
        turn = null;
      }
    } finally {
      if (this.loopGeneration === generation) this.loopGeneration = null;
      if (generation === this.generation) {
        this.armIdle();
        this.schedule();
      }
    }
  }

  private async paintJob(
    maker: PictureMaker,
    job: Job,
    generation: number,
  ): Promise<'done' | 'failed' | 'gone' | 'stale'> {
    let request: PictureRequest;
    try {
      const build = job.kind === 'icon' ? iconRequest : stillRequest;
      request = build(job.design, job.size, job.scale, this.env.uploads());
    } catch {
      return 'failed';
    }
    const holder = ++this.holders;
    request.holder = holder;
    try {
      return await this.paintStill(maker, job, request, generation);
    } finally {
      // Made or given up: its guns go by the budget now, not at some later paint.
      if (generation === this.generation) maker.drop?.(holder);
    }
  }

  private async paintStill(
    maker: PictureMaker,
    job: Job,
    request: PictureRequest,
    generation: number,
  ): Promise<'done' | 'failed' | 'gone' | 'stale'> {
    const target = this.env.makeTarget(),
      started = this.env.now();
    for (;;) {
      if (generation !== this.generation) {
        this.env.closeTarget(target);
        return 'stale';
      }
      if (!this.wanted(job)) {
        this.env.closeTarget(target);
        return 'gone';
      }
      let result: PaintResult;
      try {
        result = maker.paint(target, { ...request, uploads: this.env.uploads() });
      } catch (error) {
        this.env.closeTarget(target);
        throw error;
      }
      if (result === 'ready') {
        this.store.set(job.key, target);
        this.succeeded(job);
        this.forget(job);
        for (const waiter of job.waiters) waiter.resolve(target);
        job.waiters.clear();
        return 'done';
      }
      if (result === 'failed' || this.env.now() - started > this.timeoutMs) {
        this.env.closeTarget(target);
        return 'failed';
      }
      await this.env.frame();
    }
  }

  /** A bad design (a gun that cannot be had): to the back, tried again after its own pause. */
  private designFailed(job: Job) {
    job.seq = ++this.seq;
    this.failedTry(job);
    if (job.notBefore === Infinity) for (const waiter of job.waiters) waiter.gaveUp?.();
  }

  /** A context or maker failure: the maker goes, the asks stay, a new one is made after a pause. */
  private makerFailed(culprit: Listening | Job | null = null) {
    this.culprit = culprit;
    this.dropMaker();
    // A repair of the game takes the maker down with it: `gameHealthy` starts it again.
    if (this.broken) return;
    if (++this.failures >= PICTURE_TRIES) return this.giveUp();
    this.backoff = this.backoff
      ? Math.min(PICTURE_PAUSE_MAX_MS, this.backoff * 2)
      : PICTURE_PAUSE_MS;
    this.blockedUntil = this.env.now() + this.backoff;
    this.schedule();
    this.wakeLive();
  }

  /**
   * The last try of the maker failed: no timer, load or paint until a new occasion. Every ask and
   * live picture is told, after this turn (a paint may be what failed).
   */
  private giveUp() {
    this.cancelLiveWake?.();
    this.cancelRetry?.();
    this.cancelLiveWake = this.cancelRetry = null;
    for (const live of this.lives) live.pending?.();
    queueMicrotask(() => {
      if (!this.spent) return;
      for (const job of this.jobs.values()) for (const waiter of job.waiters) waiter.gaveUp?.();
      for (const live of this.lives) {
        live.wants = true;
        this.tell(live);
        live.wants = false;
      }
    });
  }

  private dropMaker() {
    this.generation++;
    this.cancelIdle();
    // A load on its way goes at once, its context with it.
    this.loading?.abort();
    this.loading = this.making = null;
    const maker = this.maker;
    this.maker = null;
    for (const stop of [...this.plays]) stop();
    if (maker) {
      try {
        maker.release();
      } catch {
        // Already gone.
      }
    }
  }

  private cancelIdle() {
    this.cancelIdleWake?.();
    this.cancelIdleWake = null;
  }

  /** The maker is let go `idleMs` after the last hold, ask or play. */
  private armIdle() {
    if (!this.maker || this.cancelIdleWake || this.holds > 0 || this.plays.size > 0) return;
    if (this.busyJobs() || this.loopGeneration === this.generation) return;
    this.cancelIdleWake = this.wakes.at(this.env.now() + this.idleMs, () => {
      this.cancelIdleWake = null;
      if (this.holds === 0 && this.plays.size === 0 && !this.busyJobs()) this.release();
    });
  }

  /** True while an ask still has a try to come. */
  private busyJobs() {
    return [...this.jobs.values()].some((job) => job.notBefore !== Infinity);
  }

  /** The one maker: made at the first need, never twice at once, and the old context is gone first. */
  private getMaker(): Promise<PictureMaker> {
    if (this.maker) return Promise.resolve(this.maker);
    if (this.making) return this.making;
    const load = new AbortController();
    this.loading = load;
    const making: Promise<PictureMaker> = new Promise<PictureMaker>((resolve, reject) => {
      const cancel = this.wakes.at(this.env.now() + this.loadTimeoutMs, () => {
        // Said before the abort, whose listener below would call it a release.
        reject(new Error('picture maker timed out'));
        load.abort();
      });
      // Nobody waits for the load itself: one that hangs stops nothing.
      load.signal.addEventListener('abort', () => {
        cancel();
        reject(new MakerReleasedError());
      });
      this.load(load.signal).then(
        (made) => {
          cancel();
          // Came after it was given up: nobody wants it.
          if (load.signal.aborted) {
            try {
              made.release();
            } catch {
              // Already gone.
            }
            return;
          }
          this.loading = null;
          this.maker = made;
          this.made++;
          made.onGunLoad?.((type) => {
            if (this.maker === made) this.gunLoaded(type);
          });
          resolve(made);
          queueMicrotask(() => {
            if (this.maker !== made) return;
            for (const live of this.lives) this.tell(live);
            // The screen it was made for may have closed meanwhile.
            this.armIdle();
          });
        },
        (error: unknown) => {
          cancel();
          // (Already rejected when it was given up.)
          reject(error);
        },
      );
    }).finally(() => {
      if (this.making === making) this.making = null;
    });
    this.making = making;
    return making;
  }
}
