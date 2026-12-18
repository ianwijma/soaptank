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
 * The object number each special kind has in the shader, and the radius of its visible body in
 * units (what `special-shader-source.ts` draws: the disc of the ball, the lens, the emitter capsule;
 * not the spikes, claws, arcs or rings). The unit is chosen so that this body is as big as the New
 * look draws the shot (`specialUnit`). Numbers 14 and 15 are the pieces that are not a kind: the
 * turret's tether and a whip's cable link.
 */
export const SPECIAL_LOOK: Record<SpecialKind, { id: number; body: number }> = {
  mine: { id: 0, body: 0.66 },
  seekerMine: { id: 1, body: 0.62 },
  sapper: { id: 2, body: 0.68 },
  grow: { id: 3, body: 0.9 },
  push: { id: 4, body: 0.8 },
  beam: { id: 5, body: 0.6 },
  healBeam: { id: 6, body: 0.6 },
  whip: { id: 7, body: 0.8 },
  buster: { id: 8, body: 0.92 },
  flak: { id: 9, body: 0.92 },
  apocalypse: { id: 10, body: 0.9 },
  singularity: { id: 11, body: 0.82 },
  turret: { id: 12, body: 0.82 },
  builder: { id: 13, body: 0.72 },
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
 * The half thickness of the steel body of a slug and of a torpedo, in units (`shot-shader-source.ts`
 * draws the body at exactly these: its `hw`). The glow, the tracer and the fins are outside it.
 */
export const SLUG_HALF_WIDTH = 0.4;
export const TORPEDO_HALF_WIDTH = 0.33;

/**
 * The drawn size unit of a shot, in screen pixels (decision 228): the body is as thick as the New
 * look's round bullet, `2 * newRadius * fieldScale` (`newRadius` is `shotRadius`, field units), so
 * the unit is that radius over the body's half thickness. Hit size is not changed by this.
 */
export function shotUnit(newRadius: number, fieldScale: number, torpedo = false): number {
  return (newRadius * fieldScale) / (torpedo ? TORPEDO_HALF_WIDTH : SLUG_HALF_WIDTH);
}

/** The New look's beam sheath is `BEAM_W` (17) wide: a beam's emitter (its head) is half of it. */
export const BEAM_HEAD_RADIUS = 8.5;

/** The unit of a special kind: its visible body radius is the New look's radius for it (decision 228). */
export function specialUnit(kind: SpecialKind, newRadius: number, fieldScale: number): number {
  const radius = kind === 'beam' || kind === 'healBeam' ? BEAM_HEAD_RADIUS : newRadius;
  return (radius * fieldScale) / SPECIAL_LOOK[kind].body;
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
