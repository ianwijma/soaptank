// The Core gun's collar (decision 175): the gun sits inside its bubble and the barrel comes out
// through a sealed collar, a small wet ring on the bubble's rim where the barrel leaves. It is a
// sprite from the bubble atlas over the film, so a gun's bubble is a weapon part's bubble:
// `FILM_TYPE` 2000 and up in the tank's circle list.
//
// Where the barrel leaves: the rules fire a gun along the tank's angle plus the gun's angle (plus
// the centre barrel's offset of a spread), whatever its emitter points are (decision 234). The
// collar frame is the bubble's own frame with the ring on the +x side of the rim, so the sprite is
// put on the bubble's centre and turned to the barrel's heading.

import { Container, Sprite } from 'pixi.js';
import { WEAPONS } from '../../data/weapons';
import {
  FILM_ALPHA,
  FILM_ANGLE,
  FILM_FIRST_GUN_TYPE,
  FILM_OWN,
  FILM_PART,
  FILM_R,
  FILM_STRIDE,
  FILM_TYPE,
  FILM_X,
  FILM_Y,
  type FilmMatrix,
} from '../tank-film-hook';
import { filmClass, type FilmAtlas } from './film-atlas';

/** How much larger than its bubble's frame the collar is drawn. */
export const COLLAR_SCALE = 2;
/** Where the collar's pill sits in its frame, as a share of the bubble's radius, on the +x side. */
export const COLLAR_AT = 0.94;

/**
 * Where a gun's barrel points, in the part's frame: the direction the rules fire it
 * (`spawnVolley`: tank angle + gun angle + the volley's offset). The emitters are where shots are
 * born, not where they go: a spread's first emitter sits on its rim, a Ricochet Gun's behind it.
 * A spread or multi-barrel volley (`angles`) points along its centre barrel, the offset nearest 0.
 */
export function barrelHeading(partType: number): number {
  const angles = (WEAPONS as Record<number, { angles?: number[] }>)[partType]?.angles;
  if (!angles?.length) return 0;
  let centre = angles[0]!;
  for (const a of angles) if (Math.abs(a) < Math.abs(centre)) centre = a;
  return (centre * Math.PI) / 180;
}

/** One collar: where its bubble is in the film layer, how big, and which way the barrel points. */
export interface CollarPlace {
  x: number;
  y: number;
  radius: number;
  heading: number;
  /** The weapon part's index in the tank's design and its type, and the alpha it is drawn with. */
  part: number;
  type: number;
  alpha: number;
}

/** The end of the run of circles that belong to the same part as circle `from`. */
function partEnd(circles: Float64Array, from: number, count: number): number {
  const part = circles[from * FILM_STRIDE + FILM_PART];
  let end = from + 1;
  while (end < count && circles[end * FILM_STRIDE + FILM_PART] === part) end++;
  return end;
}

/**
 * Which circle of a weapon part (`from` up to `end`) holds its gun: the one that is marked
 * (`FILM_OWN`), so the gun never moves to another bubble when the art breathes, or adds and takes
 * away bubbles (decision 235, the Massive Cannon's charge). The biggest one in a list without marks.
 */
function gunCircle(circles: Float64Array, from: number, end: number): number {
  let biggest = from;
  for (let i = from; i < end; i++) {
    const o = i * FILM_STRIDE;
    if (circles[o + FILM_OWN]) return i;
    if (circles[o + FILM_R]! > circles[biggest * FILM_STRIDE + FILM_R]!) biggest = i;
  }
  return biggest;
}

/**
 * The collars of one tank's circle list: one for each weapon part, on the bubble that holds its
 * gun. Calls `put` for each. `matrix` takes the tank's space into the film layer's. `base` is the
 * same list before the wobble (same order): a collar's size is its radius there, so a steel gun
 * keeps a constant size while the bubble breathes; the position still follows `circles`.
 */
export function forEachCollar(
  matrix: FilmMatrix,
  circles: Float64Array,
  count: number,
  put: (place: CollarPlace) => void,
  base: Float64Array = circles,
): void {
  const scale = Math.sqrt(Math.abs(matrix.a * matrix.d - matrix.b * matrix.c)),
    turn = Math.atan2(matrix.b, matrix.a),
    place: CollarPlace = { x: 0, y: 0, radius: 0, heading: 0, part: 0, type: 0, alpha: 1 };
  for (let i = 0, end = 0; i < count; i = end) {
    end = partEnd(circles, i, count);
    const type = circles[i * FILM_STRIDE + FILM_TYPE]!;
    if (type < FILM_FIRST_GUN_TYPE) continue;
    // The collar and the gun sit on this bubble, and the gun's unit is its radius.
    const o = gunCircle(base, i, end) * FILM_STRIDE,
      part = circles[o + FILM_PART]!;
    const x = circles[o + FILM_X]!,
      y = circles[o + FILM_Y]!;
    place.x = matrix.a * x + matrix.c * y + matrix.tx;
    place.y = matrix.b * x + matrix.d * y + matrix.ty;
    place.radius = base[o + FILM_R]! * scale;
    place.heading = turn + circles[o + FILM_ANGLE]! + barrelHeading(type);
    place.part = part;
    place.type = type;
    place.alpha = circles[o + FILM_ALPHA]!;
    put(place);
  }
}

/**
 * Leaves out, wherever a gun model is drawn, the old gun art's small bubbles of a weapon part: a
 * part's circles are the outline of its old drawing, and the model replaces that. The bubble that
 * holds the gun (`gunCircle`) stays round it, and so does every circle of every other part (the body's
 * real bubbles). Drawing only: the tank's hit areas are not touched, and the view's own list is
 * not changed (a copy is made when something is left out). A circle belongs to the part named in
 * its `FILM_PART`, so a separate part (one that can be hit or lost) is never dropped.
 */
export class GunArtFilter {
  private buffer = new Float64Array(0);
  private readonly result: { circles: Float64Array; count: number } = {
    circles: new Float64Array(0),
    count: 0,
  };

  apply(
    circles: Float64Array,
    count: number,
    drawn: (partType: number) => boolean,
  ): { circles: Float64Array; count: number } {
    if (this.buffer.length < count * FILM_STRIDE)
      this.buffer = new Float64Array(Math.max(count, 16) * FILM_STRIDE * 2);
    let kept = 0;
    for (let i = 0, end = 0; i < count; i = end) {
      end = partEnd(circles, i, count);
      const type = circles[i * FILM_STRIDE + FILM_TYPE]!,
        gun = type >= FILM_FIRST_GUN_TYPE && drawn(type),
        from = gun ? gunCircle(circles, i, end) : i,
        to = gun ? from + 1 : end;
      this.buffer.set(circles.subarray(from * FILM_STRIDE, to * FILM_STRIDE), kept * FILM_STRIDE);
      kept += to - from;
    }
    this.result.circles = kept === count ? circles : this.buffer;
    this.result.count = kept;
    return this.result;
  }
}

/** The collar sprites of one frame, pooled; they sit above the film in the film layer. */
export class CollarLayer {
  readonly root = new Container();
  private readonly pool: Sprite[] = [];
  private used = 0;

  constructor(private resolution: () => number) {}

  begin() {
    this.used = 0;
  }

  /** Adds the collars of one tank. Nothing is drawn until the atlas is in. */
  addTank(atlas: FilmAtlas | null, matrix: FilmMatrix, circles: Float64Array, count: number) {
    if (!atlas) return;
    forEachCollar(
      matrix,
      circles,
      count,
      (place) => {
        const frame = atlas.frame(`collar-${filmClass(place.radius * this.resolution())}`);
        if (!frame) return;
        const sprite = (this.pool[this.used] ??= this.newSprite());
        this.used++;
        sprite.texture = frame.texture;
        // Larger than the bubble's frame so the pill reads at phone size, grown about the pill itself
        // (it sits at 0.94 of the radius along the heading), not about the bubble's centre.
        const back = (COLLAR_SCALE - 1) * COLLAR_AT * place.radius;
        sprite.position.set(
          place.x - Math.cos(place.heading) * back,
          place.y - Math.sin(place.heading) * back,
        );
        sprite.rotation = place.heading;
        sprite.scale.set((place.radius / frame.r) * COLLAR_SCALE);
        // The part's alpha (below 0 when a tank has phased out): the collar fades with its gun.
        sprite.alpha = Math.max(0, place.alpha);
        sprite.visible = true;
      },
      circles,
    );
  }

  end() {
    for (let i = this.used; i < this.pool.length; i++) this.pool[i]!.visible = false;
  }

  private newSprite() {
    const sprite = new Sprite();
    sprite.anchor.set(0.5);
    this.root.addChild(sprite);
    return sprite;
  }

  destroy() {
    this.root.destroy({ children: true });
    this.pool.length = 0;
  }
}
