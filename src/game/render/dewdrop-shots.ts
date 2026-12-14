/**
 * The maths of shots and pickups in the Dewdrop look (art plan step 6): which shots are drawn as
 * drops, the ellipse of each piece of a shot's classic art, how big a shot is, and the trail it
 * leaves along its real past positions. No Pixi, no DOM: a test can run all of it. Render only;
 * nothing in core may import it. Decisions 157 (one atlas, colour baked in), 159 (enemy orange),
 * 162 (pierce and leech stay ellipses), 163 (shaped shots in the Dewdrop look too), 164
 * (pickups are green drops) and 168 (the pierce shot 3008 is fully heavy).
 */
import { projectilePolygons } from '../core/art/projectile-art';
import { isHeavyShot } from '../core/heavy-shot';
import type { Projectile } from '../core/types';
import type { BubbleSide } from './dewdrop-palette';

/** Shots from this radius up are big: they keep the classic drawing, as before step 9. */
const BIG_SHOT_RADIUS = 5;

/** Kinds drawn by the beam view, never as drops. */
const BEAM_KINDS: ReadonlySet<Projectile['kind']> = new Set(['beam', 'healBeam']);

type ShotId = Pick<Projectile, 'radius' | 'kind' | 'partType'>;

/**
 * Whether the new look draws this shot as Dewdrop drops of its classic silhouette (an ellipse for a
 * pierce shot, #164): every shot under radius 5. Big shots that are not heavy (turret, apocalypse,
 * cluster, singularity, grow) and the beams keep the classic drawing. Heavy shots (2002 and 3008)
 * are drawn by `drawsAsHeavyDrop` instead. Shaped shots keep their classic silhouette (#165), made
 * of drops.
 */
export function drawsAsDrops(b: ShotId): boolean {
  if (BEAM_KINDS.has(b.kind)) return false;
  return b.radius < BIG_SHOT_RADIUS;
}

/**
 * Whether the new look draws this shot as one big wobbling round drop (step 9, #168): a heavy
 * shot, the pierce shot 3008 included. The core rule `isHeavyShot` decides which shots are heavy.
 */
export function drawsAsHeavyDrop(b: Pick<Projectile, 'kind' | 'partType'>): boolean {
  return isHeavyShot(b);
}

/** The wobble of a heavy shot. Tune here. */
export const HEAVY_WOBBLE = {
  /** Squash and stretch as a share of the size: x grows as y shrinks. */
  amplitude: 0.07,
  /** One full squash and stretch, in ms. */
  periodMs: 420,
} as const;

/**
 * The squash of a heavy shot at render time `timeMs`, `k`: x scales by `1 + k` and y by `1 - k`.
 * A sine by the shot's id (so shots do not pulse in step), x and y in counter-phase. Render clock
 * only, never a rule. A number, so a draw allocates nothing.
 */
export function heavyWobble(id: number, timeMs: number): number {
  const phase = id * 2.399963 + (timeMs / HEAVY_WOBBLE.periodMs) * Math.PI * 2;
  return HEAVY_WOBBLE.amplitude * Math.sin(phase);
}

/** Kinds that leave a trail: the plain flying shots and the seekers. */
const TRAIL_KINDS: ReadonlySet<Projectile['kind']> = new Set([
  'shell',
  'pierce',
  'ricochet',
  'leech',
  'seeker',
  'star',
]);

/** Whether a shot leaves a trail of drops behind it. */
export function hasTrail(b: ShotId): boolean {
  return drawsAsDrops(b) && TRAIL_KINDS.has(b.kind);
}

/** The side whose baked colour a shot takes (#159): enemy shots orange, all others the player's. */
export function shotSide(b: Pick<Projectile, 'enemy'>): BubbleSide {
  return b.enemy ? 'enemy' : 'player';
}

/** An ellipse as `centre + u cos t + v sin t`: the two half axes, with any turn and skew in them. */
export type Ellipse = { cx: number; cy: number; ux: number; uy: number; vx: number; vy: number };

/**
 * The ellipse behind a flat list of polygon points `[x0, y0, x1, y1, ...]` of the classic art, or
 * null when the polygon is not a whole ellipse (clipped by a mask, or a rectangle). The art builds
 * its ellipses from equal steps of the angle, so four of the points give the axes and the rest
 * are checked against them.
 */
export function fitEllipse(points: readonly number[]): Ellipse | null {
  const n = points.length / 2;
  if (n < 8 || n % 4 !== 0) return null;
  const at = (k: number) => [points[2 * k]!, points[2 * k + 1]!] as const;
  const [x0, y0] = at(0),
    [x1, y1] = at(n / 4),
    [x2, y2] = at(n / 2),
    [x3, y3] = at((3 * n) / 4);
  const e: Ellipse = {
    cx: (x0 + x2) / 2,
    cy: (y0 + y2) / 2,
    ux: (x0 - x2) / 2,
    uy: (y0 - y2) / 2,
    vx: (x1 - x3) / 2,
    vy: (y1 - y3) / 2,
  };
  const tolerance = 0.02 * Math.max(Math.hypot(e.ux, e.uy), Math.hypot(e.vx, e.vy)) + 1e-6;
  for (let k = 0; k < n; k++) {
    const t = (k * Math.PI * 2) / n,
      c = Math.cos(t),
      s = Math.sin(t);
    const [x, y] = at(k);
    if (
      Math.abs(x - (e.cx + e.ux * c + e.vx * s)) > tolerance ||
      Math.abs(y - (e.cy + e.uy * c + e.vy * s)) > tolerance
    )
      return null;
  }
  return e;
}

/** The radius of the round drop of the same area: the geometric mean of the two half axes. */
export function ellipseRadius(e: Ellipse): number {
  return Math.sqrt(Math.abs(e.ux * e.vy - e.uy * e.vx));
}

/** The classic fallback circle's radius, also the size of a shot without art. */
const fallbackRadius = (b: Pick<Projectile, 'radius'>) => Math.max(0.9, b.radius * 0.65);

const radii = new Map<string, number>();
const NO_ART = -1;

/**
 * The radius of a shot in field units: that of the biggest ellipse of its classic art, which is
 * the same at every heading (the ellipse's own axes, not the bounding box of the turned polygon).
 * Cached per symbol and art scale. Without art it is the classic fallback circle's.
 */
export function shotRadius(b: Projectile): number {
  const key = `${b.symbol}|${b.artScale ?? 1}`;
  let r = radii.get(key);
  if (r === undefined) {
    r = 0;
    for (const polygon of projectilePolygons(b) ?? []) {
      const e = fitEllipse(polygon.points);
      if (e) r = Math.max(r, ellipseRadius(e));
    }
    // A shot without art is sized by its own radius, which the symbol does not fix: cache it as
    // "no art" (NO_ART) and read the radius of each shot.
    radii.set(key, r === 0 ? NO_ART : r);
    if (r === 0) return fallbackRadius(b);
  }
  return r === NO_ART ? fallbackRadius(b) : r;
}

/** One droplet of a trail: a point of the shot's path, its radius and its alpha. */
export type ShotDroplet = { x: number; y: number; r: number; alpha: number };

/**
 * The trail: the droplets sit on the last recorded points of the path, the newest first, each
 * smaller and fainter than the one before. The radius is a share of the shot's radius. Tune here.
 */
export const SHOT_TRAIL = {
  points: 6,
  /** A point is recorded once the shot has moved this many radii from the last one. */
  spacing: 0.9,
  /** Droplets closer than this many radii to the shot lie under it and are not drawn. */
  hidden: 1.2,
  radius: [0.7, 0.6, 0.5, 0.4, 0.3, 0.22],
  alpha: [0.5, 0.4, 0.3, 0.22, 0.14, 0.08],
} as const;

/** The shape of a trail: what `SHOT_TRAIL` and `HEAVY_TRAIL` both are. */
export type TrailSpec = {
  points: number;
  spacing: number;
  hidden: number;
  radius: readonly number[];
  alpha: readonly number[];
};

/**
 * The trail of a heavy shot: more points, droplets from 0.45 of the shot's radius shrinking to
 * 0.15 and fading. The newest point lies under the shot and is not drawn, so a full trail shows
 * `points - 1` droplets. Tune here.
 */
export const HEAVY_TRAIL: TrailSpec = {
  points: 10,
  spacing: 0.8,
  hidden: 1.1,
  radius: [0.45, 0.41, 0.37, 0.33, 0.29, 0.25, 0.21, 0.18, 0.15],
  alpha: [0.5, 0.43, 0.37, 0.31, 0.25, 0.19, 0.14, 0.09, 0.05],
};

type Path = {
  owner: object;
  x: Float64Array;
  y: Float64Array;
  count: number;
  head: number;
  seen: number;
};

/**
 * The past positions of every shot, for its trail. Render only: kept by the renderer, never read
 * by the rules. A path belongs to a shot's uid and to the field it is in (points are field-local);
 * a shot that changes field starts a new one, and a shot not recorded in a frame is forgotten.
 */
export class ShotTrails {
  private readonly paths = new Map<number, Path>();
  private frame = 0;

  /** Starts a drawn frame. */
  begin() {
    this.frame++;
  }

  /** Records where shot `uid` of radius `r` is now, once per drawn frame. */
  record(
    uid: number,
    owner: object,
    x: number,
    y: number,
    r: number,
    trail: TrailSpec = SHOT_TRAIL,
  ) {
    let path = this.paths.get(uid);
    if (!path || path.owner !== owner) {
      const n = trail.points;
      path = { owner, x: new Float64Array(n), y: new Float64Array(n), count: 0, head: 0, seen: 0 };
      this.paths.set(uid, path);
    } else if (path.seen !== this.frame - 1 && path.seen !== this.frame) {
      // Frames went by without this shot being recorded: the history is stale, start again.
      path.count = 0;
      path.head = 0;
    }
    path.seen = this.frame;
    const n = path.x.length;
    if (path.count > 0) {
      const last = (path.head + n - 1) % n;
      if (Math.hypot(x - path.x[last]!, y - path.y[last]!) < trail.spacing * r) return;
    }
    path.x[path.head] = x;
    path.y[path.head] = y;
    path.head = (path.head + 1) % n;
    path.count = Math.min(n, path.count + 1);
  }

  /**
   * Writes the droplets of shot `uid` (now at (x, y), radius `r`) into `out`, reusing its
   * objects; returns how many. They lie on the recorded path, so a bent path gives a bent trail.
   */
  droplets(
    uid: number,
    x: number,
    y: number,
    r: number,
    out: ShotDroplet[],
    trail: TrailSpec = SHOT_TRAIL,
  ): number {
    const path = this.paths.get(uid);
    if (!path) return 0;
    const n = path.x.length;
    let used = 0;
    for (let age = 0; age < path.count; age++) {
      const k = (path.head + n - 1 - age) % n;
      const px = path.x[k]!,
        py = path.y[k]!;
      if (Math.hypot(px - x, py - y) < trail.hidden * r) continue;
      const d = (out[used] ??= { x: 0, y: 0, r: 0, alpha: 0 });
      d.x = px;
      d.y = py;
      d.r = trail.radius[used]! * r;
      d.alpha = trail.alpha[used]!;
      used++;
    }
    return used;
  }

  /** Forgets every path, as when the look goes back to classic. */
  clear() {
    this.paths.clear();
  }

  /** Forgets the shots not recorded in the frame that just ended. */
  end() {
    for (const [uid, path] of this.paths) if (path.seen !== this.frame) this.paths.delete(uid);
  }

  get size() {
    return this.paths.size;
  }
}

/** The radius of a growth bubble by its symbol, as the classic pickup draws it. */
export function pickupRadius(symbol: number): number {
  return symbol === 1820 ? 8 : symbol === 1817 ? 4 : 2;
}
