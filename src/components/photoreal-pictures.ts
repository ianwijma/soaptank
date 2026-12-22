import type { TankDesign } from '@/game/core/types';
import { TankPose, type TankBubble } from '@/game/render/tank-shapes';
import {
  browserClock,
  CARD_FRAME_MS,
  CARD_MAX_STALL_MS,
  cardKey,
  PictureCache,
  type CardClock,
} from './tank-card-renderer';

/*
 * The photoreal tank pictures of the tank choosers (decision 237): a queue and a cache in front of
 * one hidden GL renderer (`game/render/photoreal/thumbnail.ts`). No WebGL and no DOM here, so the
 * rules (one picture at a time, one draw for equal asks, fall back on failure, let go of the
 * renderer when idle) are tested without a GPU.
 */

/** What draws a picture: the browser's GL renderer, or a test's stand-in. */
export interface PictureMaker {
  /** A PNG data URL of the design in a square of `size` card pixels at `scale` pixels per pixel. */
  render(design: TankDesign, size: number, scale: number, signal?: AbortSignal): Promise<string>;
  /**
   * One frame of the animation (decision 272) with the pose's bubbles, drawn at once; null when it
   * cannot be drawn this time (gun models still loading). Optional: a maker without it cannot play.
   */
  frame?(design: TankDesign, size: number, scale: number, bubbles: TankBubble[]): ImageData | null;
  /** Frees the GL context and everything made on it. */
  release(): void;
}

export interface PictureTimers {
  set(run: () => void, ms: number): unknown;
  clear(handle: unknown): void;
}

const browserTimers: PictureTimers = {
  set: (run, ms) => setTimeout(run, ms),
  clear: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

/** A picture that takes longer than this (the atlas, the gun models, the shader) is given up. */
export const PICTURE_TIMEOUT_MS = 5000;
/** The renderer is let go this long after the last request. */
export const PICTURE_IDLE_MS = 10000;

/** The cache key of a picture: what it shows, its size and the pixels per card pixel. */
export const pictureKey = (design: Pick<TankDesign, 'parts'>, size: number, scale: number) =>
  `${cardKey(design, size)}x${scale}`;

/**
 * True when the error says the device cannot draw (no WebGL2, no context, a lost context). The
 * maker marks these with a `device` flag (`DeviceFailureError` in `game/render/photoreal/thumbnail.ts`),
 * read here by shape so this file does not load the GL code.
 */
export const isDeviceFailure = (error: unknown): boolean =>
  error instanceof Error &&
  ((error as { device?: unknown }).device === true || /context lost/i.test(error.message));

const TIMEOUT_MESSAGE = 'photoreal picture timed out';

/** The renderer finished loading after a release, with nobody waiting: it was let go, not broken. */
class RendererReleasedError extends Error {
  constructor() {
    super('photoreal renderer released while loading');
  }
}

interface Job {
  key: string;
  design: TankDesign;
  size: number;
  scale: number;
  settle: (src: string | null) => void;
  /** Set when the draw only timed out: a later ask may try again (nothing is wrong with the design). */
  retry?: boolean;
}

export class PhotorealPictures {
  /** The finished pictures. */
  readonly pictures = new PictureCache<string>(400);
  /** How many pictures the maker was asked for (not found in the cache or already asked). */
  made = 0;
  private maker: PictureMaker | null = null;
  /** Set when the maker could not be made at all (no WebGL2, shader, atlas) or the device failed: nothing is retried. */
  private broken = false;
  private readonly failed = new Set<string>();
  private readonly asked = new Map<string, Promise<string | null>>();
  private readonly queue: Job[] = [];
  private running = false;
  /**
   * The renderer is to be dropped as soon as nothing draws and nothing plays: a play's frame failed
   * while a still was drawn, or a still timed out while a play was running.
   */
  private dropWhenFree = false;
  /** Counts the releases: a renderer that finishes loading after one, with nobody waiting, is not kept. */
  private generation = 0;
  private readonly discarded = new WeakSet<PictureMaker>();
  private idle: unknown = null;
  private making: Promise<PictureMaker> | null = null;
  /** Stops the tank that plays now, if one does. */
  private playing: (() => void) | null = null;

  constructor(
    private readonly load: () => Promise<PictureMaker>,
    private readonly timeoutMs = PICTURE_TIMEOUT_MS,
    private readonly idleMs = PICTURE_IDLE_MS,
    private readonly timers: PictureTimers = browserTimers,
    /** Told when photoreal is out for this tab: the maker cannot start, or its context is lost. */
    private readonly onFailed?: () => void,
  ) {}

  /** The picture if it is already made, else undefined. Never starts anything. */
  peek(design: TankDesign, size: number, scale: number): string | undefined {
    return this.pictures.get(pictureKey(design, size, scale));
  }

  /** True while a maker (a GL context) is held. */
  get holding() {
    return this.maker !== null;
  }

  /**
   * The photoreal picture, or null when it cannot be made (the caller keeps the old one). Pictures
   * are drawn one at a time in the order asked; asking twice for the same one draws it once.
   */
  request(design: TankDesign, size: number, scale: number): Promise<string | null> {
    const key = pictureKey(design, size, scale),
      known = this.pictures.get(key);
    if (known !== undefined) return Promise.resolve(known);
    if (this.broken || this.failed.has(key)) return Promise.resolve(null);
    const pending = this.asked.get(key);
    if (pending) return pending;
    const promise = new Promise<string | null>((settle) => {
      this.queue.push({ key, design, size, scale, settle });
    });
    this.asked.set(key, promise);
    this.cancelIdle();
    void this.run();
    return promise;
  }

  /**
   * Plays a tank (decision 272), as `TankCardRenderer.play` does with the old look: `onFrame` gets
   * the photoreal frame of every step the art moves on, from the second frame (the first is the
   * still picture). One tank plays at a time: a new play stops the one before. `onEnd` is called
   * once when this one stops, however it stops, also when the renderer cannot be made. It draws on
   * the one shared renderer, so there is at most one loop and one GL context. Frames are not kept.
   * Returns the function that stops it.
   */
  play(
    design: TankDesign,
    size: number,
    scale: number,
    onFrame: (image: ImageData) => void,
    onEnd: () => void,
    clock: CardClock = browserClock,
  ): () => void {
    const pose = new TankPose(design),
      previous = this.playing;
    let last: number | null = null,
      owed = 0,
      request = 0,
      nullSince: number | null = null,
      stopped = false,
      maker: PictureMaker | null = null;
    const stop = () => {
      if (stopped) return;
      stopped = true;
      clock.cancel(request);
      if (this.playing === stop) this.playing = null;
      if (this.dropWhenFree && !this.running && !this.playing) {
        // A failure was held back for this play: nothing runs or plays now, so the renderer goes.
        this.dropWhenFree = false;
        this.release();
      } else {
        // Whenever nothing else plays or draws, the renderer is let go after a while.
        this.armIdle();
      }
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
      let image: ImageData | null;
      try {
        image = maker!.frame!(design, size, scale, pose.bubbles());
      } catch {
        // A lost context: the play ends and this renderer is dropped, the next ask makes a new one.
        // A still being drawn is not killed by it: the renderer is dropped when that is done.
        this.dropWhenFree = true;
        stop();
        return;
      }
      if (image) {
        nullSince = null;
        onFrame(image);
        return;
      }
      // Null: not drawable this time (guns still loading); the next frame tries again, for a while.
      nullSince ??= now;
      if (now - nullSince >= this.timeoutMs) stop();
    };
    // Registered before the one before it ends, so an `onEnd` that starts another tank ends this
    // one in turn, and never leaves two loops running.
    this.playing = stop;
    this.cancelIdle();
    previous?.();
    if (stopped) return stop;
    if (this.broken) {
      stop();
      return stop;
    }
    void this.getMaker().then(
      (made) => {
        if (stopped) return this.armIdle();
        if (!made.frame) return stop();
        maker = made;
        request = clock.request(tick);
      },
      (error: unknown) => {
        // Let go while it loaded and nobody waits: not a failure, the next ask makes a new one.
        if (error instanceof RendererReleasedError) return stop();
        // The renderer cannot start here: as for a still, every later ask gets the old picture.
        this.broken = true;
        this.maker = null;
        this.drain();
        stop();
      },
    );
    return stop;
  }

  /** Lets go of the GL context now (page hidden, or idle). A queued picture still comes: it remakes it. */
  release() {
    // A play cannot go on without the renderer.
    this.generation++;
    this.playing?.();
    this.cancelIdle();
    const maker = this.maker;
    this.maker = null;
    if (maker) {
      try {
        maker.release();
      } catch {
        // Already gone.
      }
    }
  }

  private cancelIdle() {
    if (this.idle !== null) this.timers.clear(this.idle);
    this.idle = null;
  }

  /** The renderer is let go after a while with no ask and nothing playing. */
  private armIdle() {
    if (!this.maker || this.idle !== null || this.running || this.playing) return;
    this.idle = this.timers.set(() => {
      this.idle = null;
      if (!this.running && !this.playing && this.queue.length === 0) this.release();
    }, this.idleMs);
  }

  /** The one renderer: made at the first need, and not twice when a still and a play ask together. */
  private async getMaker(): Promise<PictureMaker> {
    if (this.maker) return this.maker;
    this.making ??= this.timed(this.load(), (late) => late.release()).finally(() => {
      this.making = null;
    });
    const generation = this.generation,
      made = await this.making;
    if (this.maker) return this.maker;
    if (
      generation !== this.generation &&
      !this.running &&
      this.queue.length === 0 &&
      !this.playing
    ) {
      // Let go while it loaded and nobody waits for it: no live context is kept while hidden.
      if (!this.discarded.has(made)) {
        this.discarded.add(made);
        try {
          made.release();
        } catch {
          // Already gone.
        }
      }
      throw new RendererReleasedError();
    }
    return (this.maker = made);
  }

  private async run() {
    if (this.running) return;
    this.running = true;
    try {
      for (let job = this.queue.shift(); job; job = this.queue.shift()) {
        const src = await this.draw(job);
        if (src !== null) this.pictures.set(job.key, src);
        else if (!job.retry) this.failed.add(job.key);
        this.asked.delete(job.key);
        job.settle(src);
      }
    } finally {
      this.running = false;
    }
    if (this.dropWhenFree && !this.playing) {
      this.dropWhenFree = false;
      this.release();
    }
    // Idle: nothing queued. The maker is let go after a while with no ask.
    this.armIdle();
  }

  private async draw(job: Job): Promise<string | null> {
    let maker: PictureMaker;
    try {
      maker = await this.getMaker();
    } catch (error) {
      // Let go while it loaded (not possible while a still runs, but never a failure).
      if (error instanceof RendererReleasedError) return null;
      // The renderer cannot start here: every later ask is answered at once with the old picture.
      this.broken = true;
      this.maker = null;
      // Only the device (no WebGL2, no context) takes photoreal out of the tab; a shader that does
      // not compile or a slow start keeps the old pictures here only.
      if (isDeviceFailure(error)) this.onFailed?.();
      this.drain();
      return null;
    }
    this.made++;
    // A timed-out still stops its own draw loop (the abort); the renderer and a play are not touched.
    const abort = new AbortController();
    try {
      return await this.timed(
        maker.render(job.design, job.size, job.scale, abort.signal),
        undefined,
        () => abort.abort(),
      );
    } catch (error) {
      abort.abort();
      if (!isDeviceFailure(error) && error instanceof Error && error.message === TIMEOUT_MESSAGE) {
        job.retry = true;
      }
      if (isDeviceFailure(error)) {
        // A lost context: this renderer is dropped (which also ends a play), the tab is out of
        // photoreal: no new renderer, and what is queued gets the old picture.
        this.release();
        this.broken = true;
        this.onFailed?.();
        this.drain();
      } else if (this.playing) {
        // A timeout while a tank plays: the play is healthy and keeps the renderer. It is dropped
        // when the play ends (the next ask then makes a new one).
        this.dropWhenFree = true;
      } else {
        // A timeout alone: this renderer is dropped, the next ask makes a new one.
        this.release();
      }
      return null;
    }
  }

  /** Answers everything still queued with null (the renderer is broken). */
  private drain() {
    for (let job = this.queue.shift(); job; job = this.queue.shift()) {
      this.asked.delete(job.key);
      job.settle(null);
    }
  }

  private timed<T>(
    work: Promise<T>,
    late?: (value: T) => void,
    onTimeout?: () => void,
  ): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      let over = false;
      const handle = this.timers.set(() => {
        over = true;
        onTimeout?.();
        reject(new Error(TIMEOUT_MESSAGE));
      }, this.timeoutMs);
      work.then(
        (value) => {
          this.timers.clear(handle);
          // Came after the give-up: nobody wants it.
          if (over) late?.(value);
          else resolve(value);
        },
        (error: unknown) => {
          this.timers.clear(handle);
          reject(error);
        },
      );
    });
  }
}

/**
 * The photoreal picture when the look is on, else null without touching anything: `load` (which
 * brings in the GL code) is not called with the switch off.
 */
export async function askPhotorealPicture(
  on: boolean,
  load: () => Promise<PhotorealPictures>,
  design: TankDesign,
  size: number,
  scale: number,
): Promise<string | null> {
  if (!on) return null;
  try {
    return await (await load()).request(design, size, scale);
  } catch {
    return null;
  }
}
