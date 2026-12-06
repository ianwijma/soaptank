import type { TankDesign } from '@/game/core/types';
import { ARTWORK_SCALE } from '@/game/render/sharpness';
import { previewScale, tankShapes, type TankShape } from '@/game/render/tank-shapes';

/*
 * The one renderer that draws a tank for a card. Browsers limit how many graphics contexts a page
 * may hold, so a card never owns a canvas: this module owns one off-screen canvas, draws a tank on
 * it when a card asks, hands the card a picture and keeps that picture for the next ask.
 */

/**
 * A stable key for the picture of a design at a size. It reads only what the picture shows: for
 * every part its type, place, turn and scale, in drawing order, and the scale that fits the tank to
 * the card (a part's radius shows only through that). Names, ids and stats do not change the
 * picture, so they are not in it. (Until the build identity of step 9, row D8, this stands in for it.)
 */
export function cardKey(design: Pick<TankDesign, 'parts'>, size: number): string {
  // cyrb53: a 53-bit string hash, so two different designs do not share a picture by accident.
  let h1 = 0xdeadbeef,
    h2 = 0x41c6ce57;
  const text = JSON.stringify([
    previewScale(design, size),
    design.parts.map((p) => [p.type, p.x, p.y, p.rotation, p.scale]),
  ]);
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  const hash = 4294967296 * (2097151 & h2) + (h1 >>> 0);
  return `${hash.toString(36)}@${size}`;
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

/** Draw leaves of ellipses on `ctx`, whose origin is the middle of the tank, at `scale` pixels per unit. */
export function paintShapes(
  ctx: CanvasRenderingContext2D,
  shapes: readonly TankShape[],
  centre: number,
  scale: number,
) {
  const layered = ctx as Layered;
  for (const shape of shapes) {
    ctx.setTransform(scale, 0, 0, scale, centre, centre);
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

export class TankCardRenderer {
  /** The finished pictures, as PNG data URLs. */
  readonly pictures = new PictureCache<string>(400);
  /** How many pictures were drawn (not found in the cache). */
  drawn = 0;
  private canvas: HTMLCanvasElement | null = null;

  /** The picture of a tank in a square of `size` CSS pixels. Drawn on first ask, then kept. */
  picture(design: TankDesign, size: number): string {
    const key = cardKey(design, size),
      known = this.pictures.get(key);
    if (known !== undefined) return known;
    // Made on the first draw, and only the one: every card is drawn on this canvas in turn.
    const canvas = (this.canvas ??= document.createElement('canvas')),
      pixels = size * ARTWORK_SCALE;
    // Setting the size also clears the canvas.
    canvas.width = canvas.height = pixels;
    const ctx = canvas.getContext('2d')!;
    paintShapes(ctx, tankShapes(design), pixels / 2, previewScale(design, size) * ARTWORK_SCALE);
    const url = canvas.toDataURL('image/png');
    this.drawn++;
    this.pictures.set(key, url);
    return url;
  }
}

/** The renderer every card uses. */
export const cardRenderer = new TankCardRenderer();
