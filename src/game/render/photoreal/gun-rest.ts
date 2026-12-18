// A steel gun keeps one size and place, and they are the New look's (decision 228): the gun's box
// covers the box of the weapon's New-look bubble cluster (`partLayout(type).bubbles`). Both boxes
// are measured in the gun's own frame (x along the barrel): the gun is scaled so its longer side is
// as long as the cluster's longer side, and shifted so the two box centres coincide. The size does
// not follow the animated bubble (the fire clip scales it by up to a quarter about once a shot).
// Render only; nothing here touches the simulation.

import { partLayout } from '../../assets/part-art';
import { barrelHeading } from './collars';
import extents from './gun-extents.json';

/** A box in the gun's frame: `length` along the barrel, `height` across it. */
export interface Extent {
  length: number;
  height: number;
}

/** The model's box in model units, with its centre (the pivot is the origin). */
export interface ModelBox extends Extent {
  cx: number;
  cy: number;
}

/**
 * The cluster's box in part pixels, with its centre, and the centre of the biggest bubble (the gun's
 * pivot sits there), all in the barrel's frame.
 */
export interface Cluster extends ModelBox {
  bx: number;
  by: number;
}

const clusters = new Map<number, Cluster | null>();

/**
 * The bounding box of the weapon's New-look bubble circles in part pixels, in the barrel's frame
 * (the bubbles turned by minus the barrel heading), or null when the part has no layout.
 */
export function clusterExtent(type: number): Cluster | null {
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
        y1 = -Infinity,
        bigR = -1,
        bx = 0,
        by = 0;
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
        // The first biggest bubble: the one the film's collar (and so the gun) sits on.
        if (r > bigR) {
          bigR = r;
          bx = x;
          by = y;
        }
      }
      found = { length: x1 - x0, height: y1 - y0, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, bx, by };
    }
    clusters.set(type, found);
  }
  return found;
}

/** The model box of a weapon (raw units, pivot at the origin) from the table, for the sprite route. */
export function tableExtent(type: number): ModelBox | null {
  const e = (extents as Record<string, number[]>)[type];
  return e ? { length: e[0]!, height: e[1]!, cx: e[2]!, cy: e[3]! } : null;
}

/** How a gun is drawn: layer pixels per model unit, and where its pivot moves to (layer pixels). */
export interface GunFit {
  unit: number;
  x: number;
  y: number;
}

/**
 * The size and place of a gun (decision 228). `k` is the part's design scale times the layer scale,
 * `model` the gun model's box, `heading` the barrel's heading in the layer (radians). The longer
 * side of the model's box gets the length of the longer side of the cluster's; the model's box
 * centre then sits on the cluster's, and `x`, `y` are the shift of the pivot from the biggest
 * bubble's centre that does it. Undefined when the weapon has no layout, the model has no box or
 * `k` is not positive: the caller then keeps the animated circle's radius.
 */
export function gunFit(
  type: number,
  k: number,
  model: ModelBox | null,
  heading: number,
): GunFit | undefined {
  const cluster = clusterExtent(type);
  if (!cluster || !model || !(k > 0)) return undefined;
  const want = Math.max(cluster.length, cluster.height),
    have = Math.max(model.length, model.height);
  if (!(have > 1e-6 && want > 0)) return undefined;
  const unit = (want * k) / have,
    ox = (cluster.cx - cluster.bx) * k - model.cx * unit,
    oy = (cluster.cy - cluster.by) * k - model.cy * unit,
    cos = Math.cos(heading),
    sin = Math.sin(heading);
  return { unit, x: cos * ox - sin * oy, y: sin * ox + cos * oy };
}
