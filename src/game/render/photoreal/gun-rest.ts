// A steel gun keeps one size. The old weapon art's bubbles are animated (the fire clip scales them
// by up to a quarter about once a shot), so the live circle radius is not a size to build a gun on.
// Its size comes from the part's authored layout (the biggest bubble at rest, in part pixels) times
// the part's design scale. Render only; nothing here touches the simulation.

import { partLayout } from '../../assets/part-art';

const cache = new Map<number, number>();

/** The radius of the part's own (biggest) bubble at rest, in part pixels; 0 when it has no layout. */
export function restRadius(type: number): number {
  let r = cache.get(type);
  if (r === undefined) {
    r = 0;
    for (const b of partLayout(type)?.bubbles ?? []) {
      const m = b.matrix,
        v = Math.sqrt(Math.abs((m.a * m.d - m.b * m.c) * b.rx * b.ry));
      if (v > r) r = v;
    }
    cache.set(type, r);
  }
  return r;
}

/**
 * The gun's size in tank pixels: its rest radius times the part's design scale (`designScale`), or
 * `animated` (the circle's own radius) when either is unknown.
 */
export function fixedGunRadius(type: number, designScale: number | undefined, animated: number) {
  const rest = restRadius(type);
  return rest > 0 && designScale !== undefined && designScale > 0 ? rest * designScale : animated;
}
