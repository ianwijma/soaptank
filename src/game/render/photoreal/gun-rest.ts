// A steel gun keeps one size, and it is the New look's (decision 228): the gun covers the same area
// as the weapon's New-look bubble cluster (`partLayout(type).bubbles`). The cluster is measured in
// the gun's own frame (x along the barrel), its larger dimension is matched to the model's, so the
// gun is as long (or as high) as the cluster is. The size does not follow the animated bubble (the
// fire clip scales it by up to a quarter about once a shot). Render only; nothing here touches the
// simulation.

import { partLayout } from '../../assets/part-art';
import { barrelHeading } from './collars';
import extents from './gun-extents.json';

/** A box in the gun's frame: `length` along the barrel, `height` across it. */
export interface Extent {
  length: number;
  height: number;
}

const clusters = new Map<number, Extent | null>();

/**
 * The bounding box of the weapon's New-look bubble circles in part pixels, in the barrel's frame
 * (the bubbles turned by minus the barrel heading), or null when the part has no layout.
 */
export function clusterExtent(type: number): Extent | null {
  let found = clusters.get(type);
  if (found === undefined) {
    found = null;
    const bubbles = partLayout(type)?.bubbles ?? [];
    if (bubbles.length > 0) {
      const heading = barrelHeading(type),
        cos = Math.cos(-heading),
        sin = Math.sin(-heading);
      let x0 = Infinity,
        x1 = -Infinity,
        y0 = Infinity,
        y1 = -Infinity;
      for (const b of bubbles) {
        const m = b.matrix,
          cx = m.a * b.x + m.c * b.y + m.tx / 20,
          cy = m.b * b.x + m.d * b.y + m.ty / 20,
          r = Math.sqrt(Math.abs((m.a * m.d - m.b * m.c) * b.rx * b.ry)),
          x = cos * cx - sin * cy,
          y = sin * cx + cos * cy;
        x0 = Math.min(x0, x - r);
        x1 = Math.max(x1, x + r);
        y0 = Math.min(y0, y - r);
        y1 = Math.max(y1, y + r);
      }
      found = { length: x1 - x0, height: y1 - y0 };
    }
    clusters.set(type, found);
  }
  return found;
}

/** The model box of a weapon (raw units, pivot at the origin) from the table, for the sprite route. */
export function tableExtent(type: number): Extent | null {
  const e = (extents as Record<string, number[]>)[type];
  return e ? { length: e[0]!, height: e[1]! } : null;
}

/**
 * Layer pixels per model unit of a gun: the cluster's larger dimension (times `k`, the part's design
 * scale and the layer scale) over the model's matching dimension. Undefined when the weapon has no
 * layout or the model has no extent; the caller then keeps the animated circle's radius.
 */
export function gunUnit(type: number, k: number, model: Extent | null): number | undefined {
  const cluster = clusterExtent(type);
  if (!cluster || !model || !(k > 0)) return undefined;
  const long = cluster.length >= cluster.height,
    want = long ? cluster.length : cluster.height,
    have = long ? model.length : model.height;
  return have > 1e-6 && want > 0 ? (want * k) / have : undefined;
}
