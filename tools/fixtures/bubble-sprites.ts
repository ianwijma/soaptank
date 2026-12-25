import type { Container } from 'pixi.js';

/**
 * How many bubble sprites of the looks before photoreal a tank view shows (its two sprite layers).
 * 0 while the film draws the tank. Fixture bundle only; goes with step 14.
 */
export function visibleBubbleSprites(view: object): number {
  const { bodyLayer, filmLayer } = view as { bodyLayer: Container; filmLayer: Container };
  let count = 0;
  for (const layer of [bodyLayer, filmLayer])
    if (layer.visible) for (const sprite of layer.children) if (sprite.visible) count++;
  return count;
}
