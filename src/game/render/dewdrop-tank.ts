/**
 * The maths of a tank's bubbles (art plan section 3, step 5): which atlas colour a tank uses, which
 * size class a bubble takes, and the matrices of a tank's parts. No Pixi, no DOM: a test can run
 * all of it. Render only; nothing in core may import it. Decisions 147, 153, 157, 159, 160.
 */
import { DEWDROP_SIZE_CLASSES, bucketLight, lightBucket, sizeClassFor } from './dewdrop-atlas';
import { dewdropPalette, type BubbleSide } from './dewdrop-palette';

/** A 2D affine matrix in Pixi's layout: x' = a x + c y + tx, y' = b x + d y + ty. */
export type Affine = { a: number; b: number; c: number; d: number; tx: number; ty: number };

/**
 * The baked bubble colour of a side at a light. It is evaluated at the light bucket, not at the
 * exact light, so the atlas cache keys stay stable while the light moves inside a bucket.
 */
export function bubbleColor(side: BubbleSide, light: number): number {
  return dewdropPalette(bucketLight(lightBucket(light)))[side];
}

/** Which side's colour a tank is drawn in: piñata first (#160), then enemy (#159), else player. */
export function bubbleSide(tank: { side: 'player' | 'enemy' | 'ally'; pinata?: boolean }) {
  return tank.pinata ? 'pinata' : tank.side === 'enemy' ? 'enemy' : 'player';
}

/** The size class (index) and its bake radius for a bubble of `radiusPx` on the screen. */
export function bubbleClass(radiusPx: number): { sizeClass: number; bake: number } {
  const sizeClass = sizeClassFor(radiusPx);
  return { sizeClass, bake: DEWDROP_SIZE_CLASSES[sizeClass]! };
}

/**
 * `child` placed inside `parent`: the matrix of something in the child's space, in the parent's
 * space. `out` may be the same object as `parent` or `child`.
 */
export function composeAffine(parent: Affine, child: Affine, out: Affine): Affine {
  const a = parent.a * child.a + parent.c * child.b,
    b = parent.b * child.a + parent.d * child.b,
    c = parent.a * child.c + parent.c * child.d,
    d = parent.b * child.c + parent.d * child.d,
    tx = parent.a * child.tx + parent.c * child.ty + parent.tx,
    ty = parent.b * child.tx + parent.d * child.ty + parent.ty;
  out.a = a;
  out.b = b;
  out.c = c;
  out.d = d;
  out.tx = tx;
  out.ty = ty;
  return out;
}

export const newAffine = (): Affine => ({ a: 1, b: 0, c: 0, d: 1, tx: 0, ty: 0 });

/** The alpha a colour transform leaves (multiplier, plus the 0..255 offset), as `clipShapes` reads it. */
export function transformAlpha(mult: number, add: number): number {
  return Math.max(0, Math.min(1, mult + add / 255));
}
