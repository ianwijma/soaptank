// Packs the shots of one frame for the steel tracers (decision 205): one body instance per shot and
// one wake instance per remembered wake point, in the root layer's pixels. Pure numbers, no Pixi, so
// a test can check it. The layer (`shot-layer.ts`) uploads these arrays and draws them.

import {
  SIDE_TRACER,
  WAKE_POINTS,
  WakeBook,
  shotAngle,
  shotBand,
  shotLook,
  shotSide,
  shotUnit,
  MAX_TRACKED,
} from './shots-map';
import { SpecialBatch, type SpecialExtras } from './special-pack';
import { shotRadius } from '../dewdrop-shots';
import type { Projectile, ProjectileKind, Status } from '../../core/types';

export type { SpecialExtras } from './special-pack';

/** Most shots drawn in one frame; one beyond this is not drawn (never in another look). */
export const MAX_SHOTS = 2 * MAX_TRACKED;
/** Floats per body instance (two texels): x, y, unit, angle | side, band, look, alpha. */
export const SHOT_FLOATS = 8;
/** Floats per wake instance (one texel): x, y, radius, alpha. */
export const WAKE_FLOATS = 4;
/** Most wake instances in one frame: only the tracked shots have a wake. */
export const MAX_WAKE = MAX_TRACKED * WAKE_POINTS;
/** The frame counter of the beam's bubbles wraps here (a float counts 65536 exactly). */
export const FRAME_WRAP = 65536;
/** The look numbers the shader reads. */
export const LOOK_SLUG = 0;
export const LOOK_TORPEDO = 1;

/** What the batch needs of a shot (a `Projectile` fits). */
export interface ShotInput {
  uid: number;
  enemy: boolean;
  kind: ProjectileKind;
  status?: Status;
  radius: number;
  angle: number;
  x: number;
  y: number;
  artAlpha?: number;
  /** The art symbol: with `artScale` it decides the New look's drawn size (decision 227). */
  symbol?: number;
  /** Only the special kinds read these (decision 206). */
  artScale?: number;
  beamLength?: number;
  build?: number;
}

/** Where a field's shots are drawn in the layer: the field transform, in the layer's pixels. */
export interface ShotPlace {
  x: number;
  y: number;
  scale: number;
  alpha?: number;
}

/** The smoothed place of a shot (a `Placement` fits). */
export interface ShotMoved {
  x: number;
  y: number;
  angles: readonly number[];
}

const radiusBySymbol = new Map<number, Map<number, number>>();

/**
 * The radius the New look draws this shot at (field units), cached per symbol and art scale in
 * nested maps, so a frame allocates nothing per shot. A shot without art is sized by its own hit
 * radius, which the symbol does not fix: it is read each time and not cached.
 */
export function newLookRadius(b: ShotInput): number {
  const fallback = Math.max(0.9, b.radius * 0.65);
  if (b.symbol === undefined) return fallback;
  const scale = b.artScale ?? 1;
  let byScale = radiusBySymbol.get(b.symbol);
  const known = byScale?.get(scale);
  if (known !== undefined) return known;
  const r = shotRadius(b as unknown as Projectile);
  if (r !== fallback) {
    if (!byScale) radiusBySymbol.set(b.symbol, (byScale = new Map()));
    byScale.set(scale, r);
  }
  return r;
}

export class ShotBatch {
  readonly body = new Float32Array(MAX_SHOTS * SHOT_FLOATS);
  readonly wake = new Float32Array(MAX_WAKE * WAKE_FLOATS);
  bodies = 0;
  wakes = 0;
  /** The depth light of this frame, 0 deep to 1 shallow. */
  light = 1;
  /** The special shots of decision 206: metal and glass objects, beams and tethers. */
  readonly special = new SpecialBatch();
  private readonly book = new WakeBook();

  /**
   * The drawn frames so far, counted once per `begin` (render only, never wall-clock time): the
   * beam's bubbles of decision 241 animate by it. It wraps, so a float keeps its steps.
   */
  frame = 0;

  private warned = false;

  /** A shot with a steel look that does not fit: its picture is left out, and said once. */
  private skip(): true {
    if (!this.warned) console.warn('photoreal: too many shots at once, some are not drawn');
    this.warned = true;
    return true;
  }

  begin() {
    this.frame = (this.frame + 1) % FRAME_WRAP;
    this.bodies = 0;
    this.wakes = 0;
    this.special.begin();
    this.book.begin();
  }

  /** Drops the wakes of the shots that were not drawn this frame. */
  end() {
    this.book.end();
  }

  /**
   * Adds one shot. True when the batch took it (the shot has a steel look; with no room it takes
   * it and draws nothing), false when the shot keeps its own look. The shot is read, never changed.
   */
  add(
    place: ShotPlace,
    b: ShotInput,
    moved: ShotMoved | undefined,
    light: number,
    extras?: SpecialExtras,
  ): boolean {
    const look = shotLook(b.kind);
    if (look === 'today') return false;
    if (look === 'special') {
      // A special kind is refused only when it does not fit.
      if (!this.special.add(place, b, moved, extras)) return this.skip();
      this.light = light;
      return true;
    }
    if (this.bodies >= MAX_SHOTS) return this.skip();
    this.light = light;
    const fx = moved ? moved.x : b.x,
      fy = moved ? moved.y : b.y,
      unit = shotUnit(newLookRadius(b), place.scale),
      alpha = (place.alpha ?? 1) * (b.artAlpha ?? 1);
    const o = this.bodies++ * SHOT_FLOATS,
      d = this.body;
    d[o] = place.x + fx * place.scale;
    d[o + 1] = place.y + fy * place.scale;
    d[o + 2] = unit;
    d[o + 3] = shotAngle(moved ? (moved.angles[0] ?? b.angle) : b.angle);
    d[o + 4] = shotSide(b);
    d[o + 5] = shotBand(b);
    d[o + 6] = look === 'slug' ? LOOK_SLUG : LOOK_TORPEDO;
    d[o + 7] = alpha;
    this.addWake(place, b.uid, fx, fy, unit, alpha);
    return true;
  }

  /** The wake: soft pale blobs along the shot's recent places, older ones smaller in alpha. */
  private addWake(place: ShotPlace, uid: number, fx: number, fy: number, unit: number, a: number) {
    const wake = this.book.note(uid, fx, fy);
    if (!wake) return;
    // The first point is where the shot is now: the body covers it, so the wake starts behind.
    for (let i = 1; i < wake.count && this.wakes < MAX_WAKE; i++) {
      const age = i / WAKE_POINTS,
        o = this.wakes++ * WAKE_FLOATS;
      this.wake[o] = place.x + wake.xs[i]! * place.scale;
      this.wake[o + 1] = place.y + wake.ys[i]! * place.scale;
      // It spreads as it ages and fades out.
      this.wake[o + 2] = unit * (0.42 + 0.5 * age);
      this.wake[o + 3] = a * 0.34 * (1 - age) * (1 - age);
    }
  }

  clear() {
    this.book.clear();
    this.bodies = 0;
    this.wakes = 0;
    this.special.clear();
  }
}

/** The side colours as 0..1 floats (for the shader's constants and for tests). */
export const SIDE_RGB = SIDE_TRACER.map((c) => [
  ((c >> 16) & 255) / 255,
  ((c >> 8) & 255) / 255,
  (c & 255) / 255,
]);
