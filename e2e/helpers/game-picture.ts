import type { Page } from '@playwright/test';

/**
 * Hides everything but the renderer's own canvas: panels, dim, flashes, background, HUD. The
 * page behind the canvas goes flat black, since a gradient can differ by a shade between shots.
 */
const ONLY_THE_GAME = `
  html, body { background: #000 !important; }
  body * { visibility: hidden !important; }
  .game-canvas, .game-canvas * { visibility: visible !important; }
`;

/** The renderer's picture as it is under whatever covers it. */
export function gamePicture(page: Page) {
  return page.locator('.game-canvas canvas').first().screenshot({ style: ONLY_THE_GAME });
}
