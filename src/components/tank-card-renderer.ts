import { lookIdentity } from '@/game/core/tank-build';
import type { TankDesign } from '@/game/core/types';
import { previewScale } from '@/game/render/tank-shapes';

/*
 * What the tank pictures and the editor's animation share: the key of a picture, a cache of
 * pictures and the card's clock. The pictures themselves are made by `photoreal-pictures.ts`.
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

/** The art runs at 30 frames a second. */
export const CARD_FRAME_MS = 1000 / 30;
/** The longest stretch of time one tick counts, and so the most frames it steps on after a stall. */
export const CARD_MAX_STALL_MS = 100;

/** Where the next tick of an animation comes from: the browser's frames, or a test's own. */
export interface CardClock {
  request(tick: (now: number) => void): number;
  cancel(id: number): void;
}
export const browserClock: CardClock = {
  request: (tick) => requestAnimationFrame(tick),
  cancel: (id) => cancelAnimationFrame(id),
};
