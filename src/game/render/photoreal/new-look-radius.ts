// The radius the New look draws a shot at, in field units (decision 228), for the photoreal shots to
// match. `shotRadius` (`dewdrop-shots.ts`) keys its own cache by a string per call; this one is
// cached per symbol and art scale in nested maps, so a frame allocates nothing per shot. Render only.

import type { Projectile } from '../../core/types';
import { shotRadius } from '../dewdrop-shots';

/** What the radius needs of a shot (a `Projectile` fits). */
export interface RadiusInput {
  radius?: number;
  /** The art symbol: with `artScale` it decides the New look's drawn size. */
  symbol?: number;
  artScale?: number;
}

const bySymbol = new Map<number, Map<number, number>>();

/**
 * The New look's radius of this shot. A shot without art is sized by its own hit radius, which the
 * symbol does not fix: it is read each time and not cached.
 */
export function newLookRadius(b: RadiusInput): number {
  const fallback = Math.max(0.9, (b.radius ?? 2) * 0.65);
  if (b.symbol === undefined) return fallback;
  const scale = b.artScale ?? 1;
  let byScale = bySymbol.get(b.symbol);
  const known = byScale?.get(scale);
  if (known !== undefined) return known;
  const r = shotRadius(b as unknown as Projectile);
  // A shot that lacks fields the art needs gives no number: size it as one without art, uncached.
  if (!Number.isFinite(r)) return fallback;
  if (r !== fallback) {
    if (!byScale) bySymbol.set(b.symbol, (byScale = new Map()));
    byScale.set(scale, r);
  }
  return r;
}
