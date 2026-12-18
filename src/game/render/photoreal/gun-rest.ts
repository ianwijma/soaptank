// A steel gun keeps one size. The old weapon art's bubbles are animated (the fire clip scales them
// by up to a quarter about once a shot), and a cluster weapon is drawn by many small bubbles, so
// neither the live circle nor the biggest bubble of the layout is a size to build a gun on. Its
// size comes from the part's New-look radius (`part-radius.json`, the whole weapon's reach) times
// one share and the part's design scale, so a bigger weapon is a bigger gun, as in the New look
// (decision 227). Render only; nothing here touches the simulation.

import partRadius from '../../data/part-radius.json';

const RADIUS = partRadius as Record<string, number>;

/**
 * The share of the part's New-look radius that is one model unit. 0.63 keeps the Machine Gun 2003
 * at the size it had (10.1 of 16.05); every other gun keeps its New-look ratio to it.
 */
export const GUN_UNIT_SHARE = 0.63;

/**
 * The gun's size in tank pixels: the part's New-look radius times `GUN_UNIT_SHARE` and the part's
 * design scale (`designScale`), or `animated` (the circle's own radius) when the part has no
 * radius or the design scale is unknown.
 */
export function fixedGunRadius(type: number, designScale: number | undefined, animated: number) {
  const radius = RADIUS[type];
  return radius !== undefined && radius > 0 && designScale !== undefined && designScale > 0
    ? radius * GUN_UNIT_SHARE * designScale
    : animated;
}
