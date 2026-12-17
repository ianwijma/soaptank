// The seam between a tank's view and the photoreal test's film (docs/photoreal-test-spec.md,
// package 8). Types and constants only: no Pixi shader code and no import of the photoreal folder,
// so this file costs the main bundle nothing. The renderer holds the hook the photoreal module
// gives it (`PhotorealHandle.film`) and puts it on each `TankView`; without the switch there is no
// hook and the tank views draw exactly as before.

import type { Texture } from 'pixi.js';

/** The numbers per bubble in the circle list a tank view hands over. */
export const FILM_STRIDE = 7;
/** Offsets inside one bubble's numbers. */
export const FILM_X = 0;
export const FILM_Y = 1;
/** The radius, in the tank's own units (its scale and rotation are in the matrix). */
export const FILM_R = 2;
/** The index of the part the bubble belongs to in the tank's design. */
export const FILM_PART = 3;
/** The part's type id: 2000 and up is a weapon (the bubble that holds a gun). */
export const FILM_TYPE = 4;
/** The part's own rotation inside the tank in radians: for a gun, where its barrel points. */
export const FILM_ANGLE = 5;
/** The alpha the part is drawn with (0..1). */
export const FILM_ALPHA = 6;

/** First part type of the weapons: the bubble of such a part holds a gun. */
export const FILM_FIRST_GUN_TYPE = 2000;

/**
 * Today's gold ring of the weapon bubbles (decision 161): the body textures of the weapon set of
 * the Dewdrop atlas by size class, baked for the world light now. The film draws them under the
 * gun bubbles' film, so the gun reads as it does without the film.
 */
export interface GunRings {
  body: Record<number, Texture>;
}

/** What the film needs to know of a tank. */
export interface FilmTank {
  uid: number;
  side: 'player' | 'enemy' | 'ally';
  pinata?: boolean;
}

/** A 2D matrix in Pixi's layout: x' = a x + c y + tx, y' = b x + d y + ty. */
export interface FilmMatrix {
  a: number;
  b: number;
  c: number;
  d: number;
  tx: number;
  ty: number;
}

/**
 * What the photoreal module implements. Per draw: `beginFrame`, then `drawTank` for each tank that
 * is shown, then `endFrame`.
 */
export interface TankFilmHook {
  /**
   * True once the film can draw (its pictures are in). Until then the tank views draw today's
   * bubbles; a hook that is not active is not given circles.
   */
  readonly active: boolean;
  beginFrame(): void;
  /**
   * One tank. `circles` holds `count` bubbles of `FILM_STRIDE` numbers each (the array is the
   * view's own and is reused: copy what is kept); `matrix` takes the tank's space into the film
   * layer's (it holds the tank's position, scale and rotation).
   */
  drawTank(
    tank: FilmTank,
    matrix: FilmMatrix,
    circles: Float64Array,
    count: number,
    rings?: GunRings,
  ): void;
  endFrame(): void;
}
