import { lookIdentity } from '@/game/core/tank-build';
import type { TankDesign } from '@/game/core/types';
import { ARTWORK_SCALE, canvasPixelRatio } from '@/game/render/sharpness';
import { previewScale, TankPose, tankShapes, type TankShape } from '@/game/render/tank-shapes';

/*
 * The one renderer that draws a tank for a card. Browsers limit how many graphics contexts a page
 * may hold, so a card never owns a canvas: this module owns one off-screen canvas, draws a tank on
 * it when a card asks, hands the card a picture and keeps that picture for the next ask.
 */

/**
 * A stable key for the picture of a design at a size. It reads only what the picture shows: for
 * every part its type, place, turn and scale, in drawing order, and the scale that fits the tank to
 * the card (a part's radius shows only through that). Names, ids and stats do not change the
 * picture, so they are not in it. The part numbers are the build identity's look (`lookIdentity`,
 * rounded as a build rounds them); the framing scale is added because a radius moves the framing.
 */
export function cardKey(design: Pick<TankDesign, 'parts'>, size: number): string {
  return `${lookIdentity(design.parts)}/${previewScale(design, size)}@${size}`;
}

/**
 * The canvas pixels a card's picture has for each CSS pixel it is shown at: the screen's own pixel
 * ratio (`canvasPixelRatio`, 1 to 3), and never below the base `ARTWORK_SCALE`, so a picture is
 * never smaller than what the screen shows and a phone at 3x gets 3 pixels where it shows 3. Read
 * when a picture is drawn, so a window moved to another screen follows on the next draw.
 */
export function pictureScale(): number {
  return Math.max(ARTWORK_SCALE, canvasPixelRatio());
}

/** A cache that forgets the picture asked for longest ago once it holds `limit` of them. */
export class PictureCache<V> {
  private readonly entries = new Map<string, V>();
  constructor(readonly limit: number) {}
  get size() {
    return this.entries.size;
  }
  has(key: string) {
    return this.entries.has(key);
  }
  get(key: string): V | undefined {
    const value = this.entries.get(key);
    if (value === undefined) return undefined;
    // Asked for now: it moves to the end of the order.
    this.entries.delete(key);
    this.entries.set(key, value);
    return value;
  }
  set(key: string, value: V) {
    this.entries.delete(key);
    this.entries.set(key, value);
    while (this.entries.size > this.limit) this.entries.delete(this.entries.keys().next().value!);
  }
}

type Layered = CanvasRenderingContext2D & { beginLayer?: () => void; endLayer?: () => void };
const css = (rgb: readonly number[]) =>
  `rgb(${Math.round(rgb[0])},${Math.round(rgb[1])},${Math.round(rgb[2])})`;

/**
 * Draw leaves of ellipses on `ctx`, whose origin is the middle of the tank, at `scale` pixels per
 * unit. `centre` is where that middle is on the canvas, in canvas pixels: one number for both axes,
 * or a point (the editor's canvas pans).
 */
export function paintShapes(
  ctx: CanvasRenderingContext2D,
  shapes: readonly TankShape[],
  centre: number | { x: number; y: number },
  scale: number,
) {
  const layered = ctx as Layered,
    at = typeof centre === 'number' ? { x: centre, y: centre } : centre;
  for (const shape of shapes) {
    ctx.setTransform(scale, 0, 0, scale, at.x, at.y);
    ctx.transform(...shape.matrix);
    // A leaf is one picture that fades as a whole. Without layers it is drawn ellipse by ellipse,
    // which only matters for a leaf that is faded, and none of the built-in tanks has one.
    const layer = shape.alpha < 1 && !!layered.beginLayer && !!layered.endLayer;
    if (layer) {
      ctx.globalAlpha = shape.alpha;
      layered.beginLayer!();
      ctx.globalAlpha = 1;
    } else ctx.globalAlpha = shape.alpha;
    for (const e of shape.ellipses) {
      if (!(e.rx > 0) || !(e.ry > 0)) continue;
      ctx.beginPath();
      ctx.ellipse(e.x, e.y, e.rx, e.ry, e.rotation, 0, Math.PI * 2);
      ctx.fillStyle = css(e.fill);
      ctx.fill();
      if (e.stroke) {
        ctx.lineWidth = e.stroke.width;
        ctx.strokeStyle = css(e.stroke.color);
        ctx.stroke();
      }
    }
    if (layer) layered.endLayer!();
  }
  ctx.globalAlpha = 1;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
}

/** The art runs at 30 frames a second. */
export const CARD_FRAME_MS = 1000 / 30;
/** The longest stretch of time one tick counts, and so the most frames it steps on after a stall. */
const CARD_MAX_STALL_MS = 100;

/** Where the next tick of an animation comes from: the browser's frames, or a test's own. */
export interface CardClock {
  request(tick: (now: number) => void): number;
  cancel(id: number): void;
}
const browserClock: CardClock = {
  request: (tick) => requestAnimationFrame(tick),
  cancel: (id) => cancelAnimationFrame(id),
};

export class TankCardRenderer {
  /** The finished pictures, as PNG data URLs. */
  readonly pictures = new PictureCache<string>(400);
  /** How many pictures were drawn (not found in the cache). */
  drawn = 0;
  private canvas: HTMLCanvasElement | null = null;
  private playing: (() => void) | null = null;

  /**
   * Draw shapes on the one canvas, as a picture of a design in a square of `size` CSS pixels, at
   * `scale` canvas pixels per CSS pixel.
   */
  private render(
    design: TankDesign,
    shapes: readonly TankShape[],
    size: number,
    scale: number,
  ): string {
    // Made on the first draw, and only the one: every card is drawn on this canvas in turn.
    const canvas = (this.canvas ??= document.createElement('canvas')),
      pixels = Math.ceil(size * scale);
    // Setting the size also clears the canvas.
    canvas.width = canvas.height = pixels;
    const ctx = canvas.getContext('2d')!;
    paintShapes(ctx, shapes, pixels / 2, previewScale(design, size) * scale);
    return canvas.toDataURL('image/png');
  }

  /** The still picture of a tank in a square of `size` CSS pixels. Drawn on first ask, then kept. */
  picture(design: TankDesign, size: number): string {
    // The scale is part of the key: the same card asked for on a denser screen is another picture.
    const scale = pictureScale(),
      key = `${cardKey(design, size)}x${scale}`,
      known = this.pictures.get(key);
    if (known !== undefined) return known;
    const url = this.render(design, tankShapes(design), size, scale);
    this.drawn++;
    this.pictures.set(key, url);
    return url;
  }

  /**
   * Play a tank: `onPicture` gets a new picture for every frame the art moves on, from the second
   * frame (the first is the still picture). Only one tank plays at a time: a new one stops the
   * one before. `onEnd` is called when this one stops, however it stops. Animated pictures are not
   * kept. Returns the function that stops it.
   */
  play(
    design: TankDesign,
    size: number,
    onPicture: (src: string) => void,
    onEnd: () => void,
    clock: CardClock = browserClock,
  ): () => void {
    const pose = new TankPose(design),
      previous = this.playing;
    let last: number | null = null,
      owed = 0,
      request = 0,
      stopped = false;
    const stop = () => {
      if (stopped) return;
      stopped = true;
      clock.cancel(request);
      if (this.playing === stop) this.playing = null;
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
      onPicture(this.render(design, pose.shapes(), size, pictureScale()));
    };
    // This one is registered before the one before it ends, so an `onEnd` that starts another
    // tank ends this one in turn, and never leaves two loops running.
    this.playing = stop;
    previous?.();
    if (!stopped) request = clock.request(tick);
    return stop;
  }
}

/** The renderer every card uses. */
export const cardRenderer = new TankCardRenderer();
