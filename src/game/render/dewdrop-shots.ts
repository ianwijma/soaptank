/**
 * The maths of normal shots and pickups in the Dewdrop look (art plan step 6): which shots are
 * small round bubbles, which side's colour they take, how big they are and where their short
 * trail goes. No Pixi, no DOM: a test can run all of it. Render only; nothing in core may import
 * it. Decisions 157 (one atlas, colour baked in) and 160 (growth bubbles take the piñata colour).
 */
import { DEG } from '../core/math';
import { projectilePolygons } from '../core/art/projectile-art';
import type { Projectile } from '../core/types';
import type { BubbleSide } from './dewdrop-palette';

/** Shots from this radius up are heavy shots: they keep the classic drawing (weapon size 2.5). */
export const HEAVY_SHOT_RADIUS = 5;

/** Kinds that are never a plain round shot, whatever their art: they keep the classic drawing. */
const SHAPED_KINDS: ReadonlySet<Projectile['kind']> = new Set([
  'beam',
  'healBeam',
  'whip',
  'turret',
  'mine',
  'seekerMine',
  'orbital',
  'sapper',
  'flak',
  'grow',
  'infect',
  'apocalypse',
]);

/**
 * The trail behind a shot: three body-only droplets along its heading, each as a multiple of the
 * shot's radius. Stateless on purpose: the renderer keeps no past positions. Tune here.
 */
export const SHOT_TRAIL = [
  { distance: 1.8, radius: 0.6, alpha: 0.45 },
  { distance: 3.2, radius: 0.45, alpha: 0.28 },
  { distance: 4.4, radius: 0.3, alpha: 0.14 },
] as const;

export type ShotDroplet = { x: number; y: number; r: number; alpha: number };

/** Whether the classic art of a symbol is one round shape; asked once per symbol. */
const round = new Map<number, boolean>();
const radii = new Map<string, number>();

/** The classic fallback circle's radius, also the size of a shot without art. */
const fallbackRadius = (b: Pick<Projectile, 'radius'>) => Math.max(0.9, b.radius * 0.65);

/** Whether the classic art of this shot's symbol is a single ellipse (cached per symbol). */
function plainArt(b: Projectile): boolean {
  let plain = round.get(b.symbol);
  if (plain === undefined) {
    const polygons = projectilePolygons(b);
    // No art: classic draws the fallback line and circle, which is a round shot too.
    plain = polygons === undefined || polygons.length === 1;
    round.set(b.symbol, plain);
  }
  return plain;
}

/**
 * Whether this shot is drawn as a Dewdrop bubble: not heavy, not one of the shaped kinds, and its
 * classic art is a plain round shot (one ellipse, or none). Shaped art keeps the classic drawing.
 */
export function isDewdropShot(b: Projectile): boolean {
  if (b.radius >= HEAVY_SHOT_RADIUS || SHAPED_KINDS.has(b.kind)) return false;
  // A shot with a hidden art pose draws nothing in classic; one with several placements is not round.
  if (b.artPose && b.artPose.placements.length !== 1) return false;
  return plainArt(b);
}

/** The side whose baked colour a shot takes (#159): enemy shots pink, all others the player's. */
export function shotSide(b: Pick<Projectile, 'enemy'>): BubbleSide {
  return b.enemy ? 'enemy' : 'player';
}

/**
 * The body radius of a shot in field units: that of its classic ellipse after `artScale` (read
 * once from the polygon's bounding box, cached per symbol and scale), else the classic fallback
 * circle's. Call only for a shot `isDewdropShot` accepts.
 */
export function shotRadius(b: Projectile): number {
  const key = `${b.symbol}|${b.artScale ?? 1}`;
  let r = radii.get(key);
  if (r === undefined) {
    const polygon = projectilePolygons(b)?.[0];
    // The geometric mean of the two axes: the bubble is round whatever the shot's turn.
    r = polygon ? Math.sqrt(polygon.bounds.width * polygon.bounds.height) / 2 : fallbackRadius(b);
    radii.set(key, r);
  }
  return r;
}

/** The trail droplets of a shot of radius `r` at (x, y) heading `angleDeg`, nearest first. */
export function shotTrail(x: number, y: number, angleDeg: number, r: number): ShotDroplet[] {
  const dx = Math.cos(angleDeg * DEG),
    dy = Math.sin(angleDeg * DEG);
  return SHOT_TRAIL.map((t) => ({
    x: x - dx * t.distance * r,
    y: y - dy * t.distance * r,
    r: t.radius * r,
    alpha: t.alpha,
  }));
}

/** The radius of a growth bubble by its symbol, as the classic pickup draws it. */
export function pickupRadius(symbol: number): number {
  return symbol === 1820 ? 8 : symbol === 1817 ? 4 : 2;
}
