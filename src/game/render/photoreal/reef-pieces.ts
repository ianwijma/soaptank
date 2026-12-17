// Reef round 6: where the reef's pieces lie. Each piece is a whole mound (or a loose group of
// coral and rubble) rendered on its own with its ragged edge, contact shadow and camera blur
// (`reef-piece-<name>.webp`, made by design/photoreal-lab/ingame/reef_pieces.py); nothing is ever
// cut. They lie on a triangle lattice in the reef's own coordinates, one site per sand cell, each
// site with its own piece, jitter, slight turn, size and tint from a hash of its index. The index
// is taken modulo the reef's hash period, so the pieces repeat with the sand and the origin can be
// wrapped (`wrapReefOrigin`) without a jump.
//
// Outside the arenas every site shows its piece. Inside, a site shows only if its strength is
// above the threshold at its distance from the centre (`reefThreshold`), small pieces more readily
// than large ones, and the middle third takes small pieces only. A site that stops showing fades
// out whole.

import {
  REEF_CELL_PIXELS,
  REEF_HASH_PERIOD,
  REEF_THRESHOLD_STOPS,
  reefThreshold,
} from './reef-keys';
import type { Point } from './reef-keys';

/** One piece as reef_pieces.py wrote it, smallest first. */
export interface ReefPieceInfo {
  name: string;
  file: string;
  /** The piece's centre in its picture (texels from the top left). */
  centre: [number, number];
  /** The side of its solid core, texels. */
  core: number;
}

export interface ReefPieceSet {
  pxPerMetre: number;
  pieces: ReefPieceInfo[];
}

/** Stage pixels per texel of a piece: rendered at 232 px per metre, drawn at 116 per metre. */
export const REEF_PIECE_SCALE = 0.5;
/** The lattice's spacing, stage pixels: one site per sand cell. */
const SPACING = REEF_CELL_PIXELS;
const ROW = (SPACING * Math.sqrt(3)) / 2;
/** How far a site's piece may lie from its lattice point, as a share of the spacing. */
const JITTER = 0.9;
/** How much readier a small piece is to show than a large one inside an arena. */
const SMALL_BONUS = 0.3;
/** The middle third holds small pieces only: the largest piece rank allowed by distance. */
const SMALL_RANK = 0.3;
/** How much a site's tint may darken each colour channel. */
const TINT = 0.16;
/** The largest turn either way, radians: more would show the sun coming from different sides. */
const TURN = 0.45;
/** How much larger pieces are drawn well outside the arenas. */
export const OUTSIDE_GROWTH = 0.3;
const OUTSIDE = REEF_THRESHOLD_STOPS[REEF_THRESHOLD_STOPS.length - 1]![1];

/** An arena as the reef sees it: centre and radius in the reef layer's pixels, fade 0..1. */
export interface PieceArena {
  x: number;
  y: number;
  radius: number;
  alpha: number;
}

export interface PlacedPiece {
  /** Index into the set's pieces. */
  kind: number;
  /** A stable number per site, for ordering. */
  key: number;
  x: number;
  y: number;
  rotation: number;
  scale: number;
  alpha: number;
  /** Straight RGB multiplier (each at most 1). */
  tint: [number, number, number];
}

const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Four numbers in [0, 1) from a site's index (taken modulo the hash period) and a salt. */
export function siteHash(i: number, j: number, salt: number): [number, number, number, number] {
  const p = REEF_HASH_PERIOD;
  const a = ((i % p) + p) % p,
    b = ((j % p) + p) % p;
  let h = (Math.imul(a, 0x27d4eb2d) ^ Math.imul(b, 0x165667b1) ^ Math.imul(salt, 0x9e3779b9)) >>> 0;
  const out: number[] = [];
  for (let k = 0; k < 4; k++) {
    h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d) >>> 0;
    h = Math.imul(h ^ (h >>> 12), 0x297a2d39) >>> 0;
    h = (h ^ (h >>> 15)) >>> 0;
    out.push(h / 0x100000000);
    h = (h + 0x6d2b79f5) >>> 0;
  }
  return out as [number, number, number, number];
}

/** The colours of the lattice's sites: two sites within three steps never share one. */
export const REEF_PIECE_COLOURS = 37;

/**
 * A site's colour: (i + 7 j) mod 37 is different for every pair of sites less than four lattice
 * steps apart. Taken from the indices modulo the hash period, so it repeats with the lattice (at
 * the period's seam, once every 64 rows and columns, two near sites may share a colour).
 */
export function pieceColour(i: number, j: number): number {
  const p = REEF_HASH_PERIOD;
  const a = ((i % p) + p) % p,
    b = ((j % p) + p) % p;
  return (a + 7 * b) % REEF_PIECE_COLOURS;
}

/**
 * The pieces seen in a view of `width` x `height` pixels whose reef origin lies at `origin`
 * (a site at reef point q is drawn at origin + q). `reach` is the largest piece's half-diagonal
 * in stage pixels, so pieces whose middle is off screen but whose edge shows are kept.
 */
export function placeReefPieces(
  count: number,
  view: { width: number; height: number },
  origin: Point,
  arenas: readonly PieceArena[],
  reach: number,
): PlacedPiece[] {
  if (count === 0) return [];
  const placed: PlacedPiece[] = [];
  const margin = reach + SPACING;
  const y0 = -origin.y - margin,
    y1 = -origin.y + view.height + margin;
  for (let j = Math.floor(y0 / ROW); j <= Math.ceil(y1 / ROW); j++) {
    const shift = (j * SPACING) / 2;
    const x0 = -origin.x - margin - shift,
      x1 = -origin.x + view.width + margin - shift;
    for (let i = Math.floor(x0 / SPACING); i <= Math.ceil(x1 / SPACING); i++) {
      const h = siteHash(i, j, 1);
      const g = siteHash(i, j, 2);
      const x = origin.x + i * SPACING + shift + (h[0] - 0.5) * JITTER * SPACING;
      const y = origin.y + j * ROW + (h[1] - 0.5) * JITTER * SPACING;
      // No piece twice close together: the lattice is coloured with 37 colours so that every
      // site within three steps has its own (a perfect hexagonal code), one piece per colour.
      const kind = pieceColour(i, j) % count;
      const rank = count > 1 ? kind / (count - 1) : 0;
      const strength = h[3] + SMALL_BONUS * (1 - rank);
      let threshold = OUTSIDE;
      let largest = 1;
      // how far outside every arena the site lies (0 inside, 1 well outside)
      let away = 1;
      for (const arena of arenas) {
        if (arena.radius <= 0) continue;
        const share = Math.hypot(x - arena.x, y - arena.y) / arena.radius;
        away = Math.min(away, 1 + (smoothstep(1, 1.5, share) - 1) * arena.alpha);
        const t = reefThreshold(share) + SMALL_BONUS * smoothstep(0.6, 0.2, share);
        threshold = Math.max(threshold, OUTSIDE + (t - OUTSIDE) * arena.alpha);
        const allowed = SMALL_RANK + (1 - SMALL_RANK) * smoothstep(0.33, 0.75, share);
        largest = Math.min(largest, 1 + (allowed - 1) * arena.alpha);
      }
      const alpha =
        smoothstep(threshold - 0.04, threshold + 0.04, strength) *
        (1 - smoothstep(largest - 0.04, largest + 0.04, rank));
      if (alpha <= 0.004) continue;
      if (x < -reach || y < -reach || x > view.width + reach || y > view.height + reach) continue;
      placed.push({
        kind,
        key: ((((i % 4096) + 4096) % 4096) << 12) | (((j % 4096) + 4096) % 4096),
        x,
        y,
        // a limited turn: the pieces' light and shadow come from one sun
        rotation: (g[0] - 0.5) * TURN * 2,
        // up to OUTSIDE_GROWTH larger away from the arenas
        scale: REEF_PIECE_SCALE * (0.82 + 0.36 * g[1]) * (1 + OUTSIDE_GROWTH * away),
        alpha,
        tint: [1 - TINT * g[2], 1 - TINT * g[3], 1 - TINT * ((g[2] + g[3]) % 1)],
      });
    }
  }
  // the larger pieces over the smaller ones (they stand taller)
  placed.sort((p, q) => p.kind - q.kind || p.key - q.key);
  return placed;
}
