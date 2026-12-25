/**
 * The maths of a tank's bubbles in the Dewdrop look (art plan section 3, step 5): which atlas
 * colour a tank uses, which size class a bubble takes, and where the body and film sprites of one
 * bubble go. No Pixi, no DOM: a test can run all of it. Render only; nothing in core may import it.
 * Decisions 147, 153, 157, 159, 160.
 */
import {
  DEWDROP_SIZE_CLASSES,
  bucketLight,
  lightBucket,
  sizeClassFor,
  type DewdropAtlas,
} from './dewdrop-atlas';
import { dewdropPalette, type BubbleSide } from './dewdrop-palette';

/** A 2D affine matrix in Pixi's layout: x' = a x + c y + tx, y' = b x + d y + ty. */
export type Affine = { a: number; b: number; c: number; d: number; tx: number; ty: number };

/**
 * Which branch of the drawing code a view, shot or effect takes (decision 275: only `new` is left
 * in the game).
 */
export type Look = 'classic' | 'new';

/** What a TankView needs to draw bubbles in the new look. */
export interface TankLook {
  look: Look;
  atlas: DewdropAtlas;
  /** The world light now (1 where there is no field). */
  light(): number;
  /** The stage's pixels per CSS pixel; the size class follows what the screen really shows. */
  resolution(): number;
}

export { isWeaponPart } from './dewdrop-weapon';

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

/**
 * The body half of `bubbleSpritePlacement`: writes the body sprite's matrix into `body` and returns
 * the film's size (the geometric mean of the body's two axes), so a caller that places the film
 * with plain position, rotation and scale needs no second matrix.
 */
export function bubbleBodyPlacement(
  m: Affine,
  circle: { x: number; y: number; rx: number; ry: number },
  bake: number,
  body: Affine,
): number {
  const kx = circle.rx / bake,
    ky = circle.ry / bake;
  body.a = m.a * kx;
  body.b = m.b * kx;
  body.c = m.c * ky;
  body.d = m.d * ky;
  body.tx = m.a * circle.x + m.c * circle.y + m.tx;
  body.ty = m.b * circle.x + m.d * circle.y + m.ty;
  return Math.sqrt(Math.abs(body.a * body.d - body.b * body.c));
}

/**
 * Where the two sprites of one bubble go, in tank space. `m` takes the leaf's space into the
 * tank's; the circle is `(x, y, rx, ry)` in the leaf's space; sprites are centred (anchor 0.5) and
 * baked at `bake` px radius. `tankRotation` is the tank's rotation in radians in the world.
 *  - body: the full matrix, so the ellipse, rotation and skew of the leaf all show.
 *  - film: the same centre and size, but turned back by the tank's rotation, so the light stays up
 *    and to the left in the world whatever the tank or the part does. The size is the geometric
 *    mean of the two axes: the film is a round reflection, not an ellipse of its own.
 */
export function bubbleSpritePlacement(
  m: Affine,
  circle: { x: number; y: number; rx: number; ry: number },
  bake: number,
  tankRotation: number,
  body: Affine,
  film: Affine,
) {
  const s = bubbleBodyPlacement(m, circle, bake, body),
    cos = Math.cos(-tankRotation) * s,
    sin = Math.sin(-tankRotation) * s;
  film.a = cos;
  film.b = sin;
  film.c = -sin;
  film.d = cos;
  film.tx = body.tx;
  film.ty = body.ty;
}

/** The radius in screen pixels of a leaf circle under `m`, given the screen's pixels per tank unit. */
export function bubbleScreenRadius(
  m: Affine,
  circle: { rx: number; ry: number },
  screenScale: number,
): number {
  return Math.sqrt(Math.abs((m.a * m.d - m.b * m.c) * circle.rx * circle.ry)) * screenScale;
}
