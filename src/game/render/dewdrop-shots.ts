/**
 * How big a shot and a growth bubble are. No Pixi, no DOM: a test can run all of it. Render only;
 * nothing in core may import it.
 */
import { projectilePolygons } from '../core/art/projectile-art';
import type { Projectile } from '../core/types';

/** An ellipse as `centre + u cos t + v sin t`: the two half axes, with any turn and skew in them. */
export type Ellipse = { cx: number; cy: number; ux: number; uy: number; vx: number; vy: number };

/**
 * The ellipse behind a flat list of polygon points `[x0, y0, x1, y1, ...]` of a shot's art, or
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

/** The size of a shot without art. */
const fallbackRadius = (b: Pick<Projectile, 'radius'>) => Math.max(0.9, b.radius * 0.65);

const radii = new Map<string, number>();
const NO_ART = -1;

/**
 * The radius of a shot in field units: that of the biggest ellipse of its art, which is the same
 * at every heading (the ellipse's own axes, not the bounding box of the turned polygon). Cached
 * per symbol and art scale. Without art it is the fallback circle's.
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

/** The radius of a growth bubble by its symbol. */
export function pickupRadius(symbol: number): number {
  return symbol === 1820 ? 8 : symbol === 1817 ? 4 : 2;
}
