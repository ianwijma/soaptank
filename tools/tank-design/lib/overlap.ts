import bodyCircles from '../../../src/game/data/body-circles.json';
import type { TankPart } from '../../../src/game/core/types';

/*
 * Pure: how much a tank's body circles overlap each other. `overlap = 1 - union / sum`, where
 * `union` is the area of the cells covered by any body circle and `sum` is the area of the cells of
 * every circle counted on its own (0 = no two circles share a cell, 0.5 = half of the painted area
 * is painted twice or more). Measured on a raster of `cell` px, as the fit does.
 */

export interface RasterCircle {
  x: number;
  y: number;
  r: number;
}

const CIRCLES = bodyCircles as Record<string, { x: number; y: number; r: number }[]>;

/** The body circles of the parts, placed in tank space (scale, rotation and position applied). */
export function placedCircles(parts: readonly TankPart[]): RasterCircle[] {
  const out: RasterCircle[] = [];
  for (const p of parts) {
    const own = CIRCLES[p.type];
    if (!own) continue;
    const angle = (p.rotation * Math.PI) / 180,
      cos = Math.cos(angle),
      sin = Math.sin(angle);
    for (const c of own) {
      const lx = c.x * p.scale,
        ly = c.y * p.scale;
      out.push({ x: p.x + lx * cos - ly * sin, y: p.y + lx * sin + ly * cos, r: c.r * p.scale });
    }
  }
  return out;
}

/**
 * Cover an N x N raster (cell (i, j) has its centre at ((i + 0.5 - N/2) * g, (j + 0.5 - N/2) * g)).
 * `cover` is 1 where any circle reaches; `sum` counts the cells of every circle separately.
 */
export function rasterCircles(
  circles: readonly RasterCircle[],
  N: number,
  g: number,
): { cover: Uint8Array; sum: number } {
  const H = N / 2,
    cover = new Uint8Array(N * N);
  let sum = 0;
  for (const { x: cx, y: cy, r } of circles) {
    const j0 = Math.max(0, Math.ceil((cy - r) / g + H - 0.5)),
      j1 = Math.min(N - 1, Math.floor((cy + r) / g + H - 0.5));
    for (let j = j0; j <= j1; j++) {
      const dy = (j + 0.5 - H) * g - cy,
        h2 = r * r - dy * dy;
      if (h2 < 0) continue;
      const half = Math.sqrt(h2);
      const i0 = Math.max(0, Math.ceil((cx - half) / g + H - 0.5)),
        i1 = Math.min(N - 1, Math.floor((cx + half) / g + H - 0.5));
      for (let i = i0; i <= i1; i++) {
        cover[j * N + i] = 1;
        sum++;
      }
    }
  }
  return { cover, sum };
}

/** `1 - union / sum` of a raster from `rasterCircles`; 0 when nothing is covered. */
export function overlapOfRaster(raster: { cover: Uint8Array; sum: number }): number {
  if (raster.sum === 0) return 0;
  let union = 0;
  for (let i = 0; i < raster.cover.length; i++) union += raster.cover[i];
  return Math.max(0, 1 - union / raster.sum);
}

/** The overlap of a design's body circles, measured on its own raster (cell `g` px, default 1.5). */
export function overlapOfParts(parts: readonly TankPart[], g = 1.5): number {
  const circles = placedCircles(parts);
  if (!circles.length) return 0;
  const reach = Math.max(...circles.map((c) => Math.max(Math.abs(c.x), Math.abs(c.y)) + c.r));
  const N = 2 * Math.ceil((reach + 2) / g);
  return overlapOfRaster(rasterCircles(circles, N, g));
}
