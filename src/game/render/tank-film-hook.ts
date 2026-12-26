// The seam between a tank's view and the photoreal test's film (docs/photoreal-test-spec.md,
// package 8). Types and constants only: no Pixi shader code and no import of the photoreal folder,
// so this file costs the main bundle nothing. The renderer holds the hook the photoreal module
// gives it (`PhotorealHandle.film`) and puts it on each `TankView`; without the switch there is no
// hook and the tank views draw exactly as before.

import type { ShotCharge } from '../core/types';

/** The numbers per bubble in the circle list a tank view hands over. */
export const FILM_STRIDE = 8;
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
/** 1 for the bubble of a weapon part that holds its gun (`gunBubble` in `tank-shapes.ts`), else 0. */
export const FILM_OWN = 7;

/** First part type of the weapons: the bubble of such a part holds a gun. */
export const FILM_FIRST_GUN_TYPE = 2000;

/** What the film needs to know of a tank. */
export interface FilmTank {
  uid: number;
  side: 'player' | 'enemy' | 'ally';
  pinata?: boolean;
  /**
   * The tank's velocity in field units per step, when the view knows it (a `Tank` does). The
   * film's wobble reads its change as the tank's acceleration; render only, never written.
   */
  velocity?: { x: number; y: number };
  /**
   * The tank's life and its largest life (a `Tank` has both). Package 6 reads them for the player:
   * bubbles pop visually as life falls (decision 212); render only, never written.
   */
  life?: number;
  maxLife?: number;
  /**
   * The build, the guns and whether it died (a `Tank` has them): the Massive Cannon's charge
   * (`photoreal/cannon-charge-pack.ts`) reads them; render only. A card's tank has no guns, so
   * its cannon is drawn at rest.
   */
  design?: { parts: readonly { key?: string; scale?: number }[] };
  guns?: readonly {
    part: { key: string; type: number };
    charge?: ShotCharge;
  }[];
  dead?: boolean;
  /**
   * What the status colours read (`photoreal/status-mark.ts`, decision 307): the frames left of
   * each, the tank's art age and the art age at which its infection began, and whether it is the
   * game's own boss.
   * A `Tank` has them; a card's tank does not, so it is drawn healthy.
   */
  status?: { infect: number; sticky: number };
  artAge?: number;
  infectStartedAt?: number;
  boss?: boolean;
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

/** One shield circle of a tank: its radius in the tank's own units. */
export interface ShieldCircle {
  radius: number;
  alpha: number;
}

/**
 * The shield dome (decision 232): while it is `active` the tank view hands each shield circle to
 * `draw`, with the matrix that takes the tank's space into the layer above (its translation is the
 * circle's centre, its scale the field's scale). Per draw: `beginFrame`, `draw` for each tank that
 * is shown, `endFrame`.
 */
export interface TankShieldHook {
  readonly active: boolean;
  beginFrame(): void;
  draw(tank: FilmTank, circles: readonly ShieldCircle[], matrix: FilmMatrix): void;
  endFrame(): void;
}

/**
 * What the photoreal module implements. Per draw: `beginFrame`, then `drawTank` for each tank that
 * is shown, then `endFrame`.
 */
export interface TankFilmHook {
  /**
   * True once the film can draw (its pictures are in). A hook that is not active is not given
   * circles.
   */
  readonly active: boolean;
  beginFrame(): void;
  /**
   * One tank. `circles` holds `count` bubbles of `FILM_STRIDE` numbers each (the array is the
   * view's own and is reused: copy what is kept); `matrix` takes the tank's space into the film
   * layer's (it holds the tank's position, scale and rotation).
   */
  drawTank(tank: FilmTank, matrix: FilmMatrix, circles: Float64Array, count: number): void;
  endFrame(): void;
  /**
   * Package 5: the part `partIndex` of `tank` was struck by a shot that travelled `angleRad` (in
   * the tank's own frame, radians); `now` is the render clock (`render-clock.ts`). The struck
   * bubble gets a dent from that side and a wobble. Optional: a hook without it draws no dent.
   */
  noteHit?(tank: FilmTank, partIndex: number, angleRad: number, now: number): void;
  /**
   * A push on the bubbles of part `partIndex` of the tank `uid` (-1: all its bubbles), in the
   * direction `(dx, dy)` with a strength of about 1 for a hit; `swell` makes them swell (package 6
   * calls this for the neighbours of a bubble that pops).
   */
  impulse?(uid: number, partIndex: number, dx: number, dy: number, swell?: number): void;
}
