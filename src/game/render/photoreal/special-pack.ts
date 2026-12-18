// Packs the special shots of one frame for "Steel and glass" (decision 206): one oriented quad
// instance per object, in the root layer's pixels. A beam is one instance (emitter and light beam),
// a turret is two (its tether and its body), a whip is a cable link and a bead per sample. Pure
// numbers, no Pixi and no simulation, so a test can check it. `shot-layer.ts` uploads and draws.

import {
  SPECIAL_CABLE,
  SPECIAL_LOOK,
  SPECIAL_TETHER,
  shotAngle,
  shotSide,
  specialKind,
  specialUnit,
  type SpecialKind,
} from './shots-map';
import { newLookRadius } from './new-look-radius';
import type { ProjectileKind } from '../../core/types';

/** Floats per instance (three texels). */
export const SPECIAL_FLOATS = 12;
/** Most instances in one frame; a shot that does not fit keeps today's look. */
export const MAX_SPECIAL = 1024;
/** Most samples of one whip that are drawn. */
export const MAX_WHIP_SAMPLES = 40;

/** What the batch needs of a special shot (a `Projectile` fits). */
export interface SpecialInput {
  enemy: boolean;
  kind: ProjectileKind;
  angle: number;
  x: number;
  y: number;
  radius?: number;
  /** The art symbol: with `artScale` it decides the New look's drawn size. */
  symbol?: number;
  artAlpha?: number;
  artScale?: number;
  beamLength?: number;
  build?: number;
}

/** What only some kinds need, worked out by the caller: a turret's tether and a whip's samples. */
export interface SpecialExtras {
  tether?: { x: number; y: number };
  whip?: readonly { x: number; y: number }[];
}

/** Where a field's shots are drawn (the field transform, in the layer's pixels). */
export interface SpecialPlace {
  x: number;
  y: number;
  scale: number;
  alpha?: number;
}

export interface SpecialMoved {
  x: number;
  y: number;
  angles: readonly number[];
}

/** The kinds drawn upright, whatever way they fly: their light stays top left. */
const UPRIGHT: ReadonlySet<SpecialKind> = new Set([
  'mine',
  'grow',
  'flak',
  'apocalypse',
  'singularity',
]);

/** Half sizes of the quad of a kind, in units of its radius: behind, ahead, across. */
function extent(kind: SpecialKind): [number, number, number] {
  switch (kind) {
    case 'push':
      return [1.35, 1.35, 1.35];
    case 'apocalypse':
    case 'singularity':
      return [1.55, 1.55, 1.55];
    case 'turret':
      return [1.3, 2.3, 1.3];
    case 'beam':
    case 'healBeam':
      return [1.6, 0.6, 1.0];
    default:
      return [1.25, 1.25, 1.25];
  }
}

export class SpecialBatch {
  readonly data = new Float32Array(MAX_SPECIAL * SPECIAL_FLOATS);
  count = 0;

  begin() {
    this.count = 0;
  }

  clear() {
    this.count = 0;
  }

  /** Instances this shot needs, so that it is taken whole or not at all. */
  private need(kind: SpecialKind, extras: SpecialExtras | undefined): number {
    if (kind === 'turret') return extras?.tether ? 2 : 1;
    if (kind === 'whip') return Math.min(extras?.whip?.length ?? 0, MAX_WHIP_SAMPLES) * 2;
    return 1;
  }

  private put(v: readonly number[]) {
    this.data.set(v, this.count++ * SPECIAL_FLOATS);
  }

  /** Adds one special shot. False when it is not special or does not fit. The shot is only read. */
  add(
    place: SpecialPlace,
    b: SpecialInput,
    moved: SpecialMoved | undefined,
    extras?: SpecialExtras,
  ): boolean {
    const kind = specialKind(b.kind);
    if (!kind) return false;
    if (this.count + this.need(kind, extras) > MAX_SPECIAL) return false;
    const fx = moved ? moved.x : b.x,
      fy = moved ? moved.y : b.y,
      sx = place.x + fx * place.scale,
      sy = place.y + fy * place.scale,
      side = shotSide(b),
      alpha = (place.alpha ?? 1) * (b.artAlpha ?? 1),
      look = SPECIAL_LOOK[kind];
    // The body is as big as the New look draws the shot (decision 228); a growing bubble's art
    // scale, which is what it has grown to, is part of that radius.
    const grown = kind === 'grow' ? Math.max(0.5, b.artScale ?? 1) : 1,
      unit = specialUnit(kind, newLookRadius(b), place.scale),
      angle = UPRIGHT.has(kind) ? 0 : shotAngle(moved ? (moved.angles[0] ?? b.angle) : b.angle),
      [back, ahead, across] = extent(kind);
    if (kind === 'whip') {
      this.addWhip(place, side, alpha, unit, extras?.whip ?? []);
      return true;
    }
    if (kind === 'turret' && extras?.tether) {
      const tx = place.x + extras.tether.x * place.scale,
        ty = place.y + extras.tether.y * place.scale,
        dx = tx - sx,
        dy = ty - sy;
      this.put([
        sx,
        sy,
        1,
        Math.atan2(dy, dx),
        side,
        SPECIAL_TETHER,
        alpha,
        0,
        0,
        Math.hypot(dx, dy),
        1,
        0,
      ]);
    }
    // A beam reaches `beamLength` field pixels from its emitter.
    const reach =
      kind === 'beam' || kind === 'healBeam'
        ? (Math.max(0, b.beamLength ?? 0) * place.scale) / unit
        : 0;
    const p1 = kind === 'turret' ? (b.build ?? 1) : kind === 'grow' ? grown : 0;
    this.put([sx, sy, unit, angle, side, look.id, alpha, p1, back, ahead + reach, across, reach]);
    return true;
  }

  /** The whip: a steel cable between neighbouring samples and a bead on each sample. */
  private addWhip(
    place: SpecialPlace,
    side: number,
    alpha: number,
    bead: number,
    samples: readonly { x: number; y: number }[],
  ) {
    const n = Math.min(samples.length, MAX_WHIP_SAMPLES),
      px = (i: number) => place.x + samples[i]!.x * place.scale,
      py = (i: number) => place.y + samples[i]!.y * place.scale;
    const cable = 1.7;
    for (let i = 0; i + 1 < n; i++) {
      const dx = px(i + 1) - px(i),
        dy = py(i + 1) - py(i);
      this.put([
        px(i),
        py(i),
        cable,
        Math.atan2(dy, dx),
        side,
        SPECIAL_CABLE,
        alpha,
        0,
        0,
        Math.hypot(dx, dy) / cable,
        1,
        0,
      ]);
    }
    const ahead = 1.25;
    for (let i = 0; i < n; i++) {
      // The bead at the tip glows in the side colour.
      const tip = i === n - 1 ? 1 : 0;
      this.put([
        px(i),
        py(i),
        bead * (tip ? 1.25 : 1),
        0,
        side,
        SPECIAL_LOOK.whip.id,
        alpha,
        tip,
        ahead,
        ahead,
        ahead,
        0,
      ]);
    }
  }
}
