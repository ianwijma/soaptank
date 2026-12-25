import type { Page } from '@playwright/test';
import { withWorld } from './wide-window';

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
export function gamePicture(page: Page, scale: 'css' | 'device' = 'device') {
  return page.locator('.game-canvas canvas').first().screenshot({ style: ONLY_THE_GAME, scale });
}

/**
 * The same with the player's tank left out: what differs from `gamePicture` round the middle is the
 * tank. The renderer hides the parts as it does in play; they are shown again before this returns.
 */
export async function pictureWithoutTank(page: Page, scale: 'css' | 'device' = 'device') {
  const hide = (on: boolean) =>
    withWorld(
      page,
      async (world, on) => {
        const { design, hiddenParts } = world.player;
        for (const { key } of design.parts)
          if (on) hiddenParts.add(key);
          else hiddenParts.delete(key);
        const from = world.stats.frames;
        while (world.stats.frames < from + 3) await new Promise(requestAnimationFrame);
        await new Promise(requestAnimationFrame);
      },
      on,
    );
  await hide(true);
  const picture = await gamePicture(page, scale);
  await hide(false);
  return picture;
}
