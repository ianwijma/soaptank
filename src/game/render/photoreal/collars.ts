// The Core gun's collar (decision 175): the gun sits inside its bubble and the barrel comes out
// through a sealed collar, a small wet ring on the bubble's rim where the barrel leaves. Both film
// routes draw it the same way, as a sprite from the bubble atlas over the film, so a gun's bubble
// is a weapon part's bubble: `FILM_TYPE` 2000 and up in the tank's circle list.
//
// Where the barrel leaves: the rules fire a gun along the tank's angle plus the gun's angle (plus
// the centre barrel's offset of a spread), whatever its emitter points are (decision 234). The
// collar frame is the bubble's own frame with the ring on the +x side of the rim, so the sprite is
// put on the bubble's centre and turned to the barrel's heading.

import { Container, Sprite } from 'pixi.js';
import { WEAPONS } from '../../data/weapons';
import { DEWDROP_SIZE_CLASSES, sizeClassFor } from '../dewdrop-atlas';
import {
  FILM_ALPHA,
  FILM_ANGLE,
  FILM_FIRST_GUN_TYPE,
  FILM_PART,
  FILM_R,
  FILM_STRIDE,
  FILM_TYPE,
  FILM_X,
  FILM_Y,
  type FilmMatrix,
  type GunRings,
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

/**
 * The collars of one tank's circle list: one for each weapon part, on the first bubble of that
 * part. Calls `put` for each. `matrix` takes the tank's space into the film layer's. `base` is the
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
  let last = -1;
  for (let i = 0; i < count; i++) {
    let o = i * FILM_STRIDE;
    const part = circles[o + FILM_PART]!,
      type = circles[o + FILM_TYPE]!;
    if (type < FILM_FIRST_GUN_TYPE || part === last) continue;
    last = part;
    // The part's own bubble is its biggest one (a part may list small satellite bubbles first):
    // the collar and the gun sit there, and the gun's unit is that bubble's radius.
    for (let j = i + 1; j < count; j++) {
      const q = j * FILM_STRIDE;
      if (circles[q + FILM_PART] !== part) break;
      if (base[q + FILM_R]! > base[o + FILM_R]!) o = q;
    }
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
 * part's circles are the outline of its old drawing, and the model replaces that. The part's own
 * (biggest) bubble stays round the gun, and so does every circle of every other part (the body's
 * real bubbles). Drawing only: the tank's hit areas are not touched, and the view's own list is
 * not changed (a copy is made when something is left out). A circle belongs to the part named in
 * its `FILM_PART`, so a separate part (one that can be hit or lost) is never dropped.
 */
export class GunArtFilter {
  private buffer = new Float64Array(0);
  private readonly biggest = new Map<number, number>();
  private readonly result: { circles: Float64Array; count: number } = {
    circles: new Float64Array(0),
    count: 0,
  };

  apply(
    circles: Float64Array,
    count: number,
    drawn: (partType: number) => boolean,
  ): { circles: Float64Array; count: number } {
    this.biggest.clear();
    let extra = 0;
    for (let i = 0; i < count; i++) {
      const o = i * FILM_STRIDE,
        type = circles[o + FILM_TYPE]!;
      if (type < FILM_FIRST_GUN_TYPE || !drawn(type)) continue;
      const part = circles[o + FILM_PART]!,
        seen = this.biggest.get(part);
      if (seen === undefined) this.biggest.set(part, i);
      else {
        extra++;
        if (circles[o + FILM_R]! > circles[seen * FILM_STRIDE + FILM_R]!) this.biggest.set(part, i);
      }
    }
    if (extra === 0) {
      this.result.circles = circles;
      this.result.count = count;
      return this.result;
    }
    if (this.buffer.length < (count - extra) * FILM_STRIDE)
      this.buffer = new Float64Array(Math.max(count - extra, 16) * FILM_STRIDE * 2);
    let kept = 0;
    for (let i = 0; i < count; i++) {
      const o = i * FILM_STRIDE,
        type = circles[o + FILM_TYPE]!;
      if (
        type >= FILM_FIRST_GUN_TYPE &&
        drawn(type) &&
        this.biggest.get(circles[o + FILM_PART]!) !== i
      )
        continue;
      this.buffer.set(circles.subarray(o, o + FILM_STRIDE), kept++ * FILM_STRIDE);
    }
    this.result.circles = this.buffer;
    this.result.count = kept;
    return this.result;
  }
}

/**
 * The gold rings of the gun bubbles (decision 161, today's weapon art), one sprite per gun bubble
 * from the weapon set of the Dewdrop atlas (one texture source, so they batch). They sit under the
 * film in the film layer: the film then tints the ring like any other bubble, but the gun keeps
 * its gold at full strength whatever bubble of the body lies under it.
 */
export class GunRingLayer {
  readonly root = new Container();
  private readonly pool: Sprite[] = [];
  private used = 0;

  constructor(private resolution: () => number) {}

  begin() {
    this.used = 0;
  }

  /** `covered`: the weapon parts a live gun or its sprite stands in for (no ring for those). */
  addTank(
    rings: GunRings | undefined,
    matrix: FilmMatrix,
    circles: Float64Array,
    count: number,
    covered?: ReadonlySet<number> | null,
  ) {
    if (!rings) return;
    const scale = Math.sqrt(Math.abs(matrix.a * matrix.d - matrix.b * matrix.c));
    for (let i = 0; i < count; i++) {
      const o = i * FILM_STRIDE;
      if (circles[o + FILM_TYPE]! < FILM_FIRST_GUN_TYPE) continue;
      if (covered?.has(circles[o + FILM_PART]!)) continue;
      const r = circles[o + FILM_R]! * scale,
        sizeClass = sizeClassFor(r * this.resolution()),
        texture = rings.body[sizeClass];
      if (!texture) continue;
      const x = circles[o + FILM_X]!,
        y = circles[o + FILM_Y]!,
        sprite = (this.pool[this.used] ??= this.newSprite());
      this.used++;
      sprite.texture = texture;
      sprite.position.set(
        matrix.a * x + matrix.c * y + matrix.tx,
        matrix.b * x + matrix.d * y + matrix.ty,
      );
      sprite.scale.set(r / DEWDROP_SIZE_CLASSES[sizeClass]!);
      sprite.alpha = circles[o + FILM_ALPHA]!;
      sprite.visible = true;
    }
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
    forEachCollar(matrix, circles, count, (place) => {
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
      sprite.visible = true;
    });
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
