// Which shots the photoreal test draws itself (decision 205, "Steel tracers"), and the small pure
// parts of that: the mapping table, side and band colours, the drawn size, and the bounded wake
// history. Render only; pure numbers, no Pixi, no import from the simulation.

import type { ProjectileKind, Status } from '../../core/types';

/**
 * `slug`: steel slug with a tracer; `torpedo`: small finned torpedo; `special`: "Steel and glass"
 * (decision 206), one metal and glass object per kind; `today`: the shot's own look (no kind has it
 * now, it stays for a kind that is added later and not drawn yet).
 */
export type ShotLook = 'slug' | 'torpedo' | 'special' | 'today';

/** The 14 special kinds of decision 206. */
export type SpecialKind =
  | 'sapper'
  | 'mine'
  | 'seekerMine'
  | 'grow'
  | 'push'
  | 'beam'
  | 'healBeam'
  | 'whip'
  | 'buster'
  | 'flak'
  | 'apocalypse'
  | 'singularity'
  | 'turret'
  | 'builder';

/**
 * THE mapping table, one entry per kind (the type makes a missing kind a compile error). The two
 * judgement calls, `rocket` and `infect`, may flip to `slug` here and nowhere else.
 */
export const SHOT_LOOK: Record<ProjectileKind, ShotLook> = {
  shell: 'slug',
  pierce: 'slug',
  ricochet: 'slug',
  leech: 'slug',
  star: 'slug',
  spin: 'slug',
  cluster: 'slug',
  seeker: 'torpedo',
  orbital: 'torpedo',
  rocket: 'torpedo',
  infect: 'torpedo',
  grow: 'special',
  push: 'special',
  mine: 'special',
  seekerMine: 'special',
  singularity: 'special',
  apocalypse: 'special',
  beam: 'special',
  healBeam: 'special',
  whip: 'special',
  buster: 'special',
  flak: 'special',
  sapper: 'special',
  turret: 'special',
  builder: 'special',
};

/**
 * The object number each special kind has in the shader, and its drawn size: the radius of its
 * body in screen pixels at 1x (it reads on a phone; hit sizes are not touched). Numbers 14 and 15
 * are the pieces that are not a kind: the turret's tether and a whip's cable link.
 */
export const SPECIAL_LOOK: Record<SpecialKind, { id: number; radius: number }> = {
  mine: { id: 0, radius: 9.5 },
  seekerMine: { id: 1, radius: 10 },
  sapper: { id: 2, radius: 9.5 },
  grow: { id: 3, radius: 6.5 },
  push: { id: 4, radius: 10 },
  beam: { id: 5, radius: 6 },
  healBeam: { id: 6, radius: 6 },
  whip: { id: 7, radius: 4.4 },
  buster: { id: 8, radius: 10.5 },
  flak: { id: 9, radius: 8.5 },
  apocalypse: { id: 10, radius: 26 },
  singularity: { id: 11, radius: 11.5 },
  turret: { id: 12, radius: 10 },
  builder: { id: 13, radius: 9 },
};
export const SPECIAL_TETHER = 14;
export const SPECIAL_CABLE = 15;

/** The special kind of a shot, or undefined when its look is not `special`. */
export function specialKind(kind: ProjectileKind): SpecialKind | undefined {
  return SHOT_LOOK[kind] === 'special' ? (kind as SpecialKind) : undefined;
}

/**
 * Status shells are slugs with the side-colour tracer and a small band of the effect's colour on
 * the body (packed 0xRRGGBB). One entry per status; flip or remove an entry to change it.
 */
export const STATUS_BAND: Partial<Record<Status, number>> = {
  sticky: 0x8fd84a,
  ink: 0x7a3fc8,
  jam: 0xffe033,
};

/** The look of a shot of this kind. */
export const shotLook = (kind: ProjectileKind): ShotLook => SHOT_LOOK[kind];

/** The side: 0 player (and ally), 1 enemy (decision 211: player blue, enemy pink). */
export const shotSide = (b: { enemy: boolean }): 0 | 1 => (b.enemy ? 1 : 0);

/** The side colours, packed 0xRRGGBB (the shader has its own, in linear light). */
export const SIDE_TRACER = [0x3d9bff, 0xff5fb0] as const;

/** The effect band of a shot, packed plus one (0: none), for slugs only. */
export function shotBand(b: { kind: ProjectileKind; status?: Status }): number {
  if (SHOT_LOOK[b.kind] !== 'slug' || !b.status) return 0;
  const colour = STATUS_BAND[b.status];
  return colour === undefined ? 0 : colour + 1;
}

/** The angle a shot is drawn at, in radians, from its velocity direction (degrees in the rules). */
export const shotAngle = (degrees: number): number => (degrees * Math.PI) / 180;

/**
 * The drawn size unit of a shot, in screen pixels (decision 227): the radius the New look draws
 * the shot at (`shotRadius`, field units) times the field's scale, times one readability lift that
 * is the same for every shot. The lift makes a plain slug (`REF_RADIUS`) at least `BASE_UNIT`
 * pixels on a phone and falls to `LIFT_MIN` at larger zoom, so every shot keeps its New-look ratio
 * to the plain slug at any zoom. Hit size is not changed by this.
 */
export const BASE_UNIT = 7;
/** The New look's radius of a plain slug, field units. */
export const REF_RADIUS = 6;
/** The least lift, and the least and most drawn unit, in screen pixels. */
export const LIFT_MIN = 7 / 6;
export const MIN_UNIT = 5;
export const MAX_UNIT = 48;
export function shotUnit(newRadius: number, fieldScale: number): number {
  const lift = Math.max(LIFT_MIN, BASE_UNIT / (REF_RADIUS * fieldScale));
  return Math.min(MAX_UNIT, Math.max(MIN_UNIT, newRadius * fieldScale * lift));
}

/** Most points of wake one shot remembers, and the spacing between them (field pixels). */
export const WAKE_POINTS = 8;
export const WAKE_STEP = 5;
/** Most shots the history tracks at once; a shot beyond this has no wake. */
export const MAX_TRACKED = 512;

/** The recent positions of one shot, newest first, in field pixels. */
export class Wake {
  readonly xs = new Float32Array(WAKE_POINTS);
  readonly ys = new Float32Array(WAKE_POINTS);
  count = 0;
  seen = 0;

  /** Notes the shot at (x, y); a point is kept once the shot is `WAKE_STEP` from the last. */
  push(x: number, y: number) {
    if (this.count > 0) {
      const dx = x - this.xs[0]!,
        dy = y - this.ys[0]!;
      if (dx * dx + dy * dy < WAKE_STEP * WAKE_STEP) return;
    }
    const keep = Math.min(this.count, WAKE_POINTS - 1);
    for (let i = keep; i > 0; i--) {
      this.xs[i] = this.xs[i - 1]!;
      this.ys[i] = this.ys[i - 1]!;
    }
    this.xs[0] = x;
    this.ys[0] = y;
    this.count = keep + 1;
  }
}

/** The wake histories keyed by shot identity (`uid`); one that is not seen for a frame is dropped. */
export class WakeBook {
  private readonly wakes = new Map<number, Wake>();
  private frame = 0;

  begin() {
    this.frame++;
  }

  /** The wake of shot `uid` after noting its place, or undefined when the book is full. */
  note(uid: number, x: number, y: number): Wake | undefined {
    let wake = this.wakes.get(uid);
    if (!wake) {
      if (this.wakes.size >= MAX_TRACKED) return undefined;
      this.wakes.set(uid, (wake = new Wake()));
    }
    wake.seen = this.frame;
    wake.push(x, y);
    return wake;
  }

  /** Drops the wakes of shots that were not noted this frame. */
  end() {
    for (const [uid, wake] of this.wakes) if (wake.seen !== this.frame) this.wakes.delete(uid);
  }

  get size() {
    return this.wakes.size;
  }

  clear() {
    this.wakes.clear();
  }
}
