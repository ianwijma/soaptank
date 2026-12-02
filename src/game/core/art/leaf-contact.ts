import leafFacts from '../../data/part-leaves.json';
import * as exactMath from '../exact-math';

interface LeafCircles {
  circles: { x: number; y: number; rx: number; ry: number; lineWidth: number }[];
}
const leaves = leafFacts as Record<number, LeafCircles>;

/** Geometric procedural circles, including their rims, independent of paint alpha. */
export function partLeafContact(id: number, x: number, y: number): boolean | undefined {
  const facts = leaves[id];
  return facts?.circles.some((circle) => {
    const rx = circle.rx + circle.lineWidth / 2,
      ry = circle.ry + circle.lineWidth / 2;
    const u = (x - circle.x) / rx,
      v = (y - circle.y) / ry;
    return u * u + v * v <= 1;
  });
}

/** Whether a point in a leaf's own space touches it; undefined when the leaf has no contact shape. */
export function leafContact(id: number, x: number, y: number): boolean | undefined {
  const hit = partLeafContact(id, x, y);
  if (hit !== undefined) return hit;
  // Invisible green muzzle helper23 has geometry despite its zero-alpha placement.
  if (id === 23) return exactMath.hypot(x, y) <= 1.45;
  return undefined;
}
