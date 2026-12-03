import { expect, type Page } from '@playwright/test';
import { VISIBLE_AREA } from '../../src/game/core/constants';
import { stageResolution } from '../../src/game/render/sharpness';

/** The stage's CSS scale as laid out now: the first number of its computed transform matrix. */
export function stageScale(page: Page): Promise<number> {
  return page
    .locator('.stage-space')
    .evaluate((element) => new DOMMatrixReadOnly(getComputedStyle(element).transform).a);
}

/**
 * Shows the stage at exactly `scale` CSS pixels per stage pixel, for tests whose numbers are easier
 * to read at a round scale (or that check several scales). The page fits the stage at
 * min(draw size, fit); this sets the draw size through the stylesheet (`!important`, so it also
 * wins over the inline style of a draw size chosen in the settings), and makes the window big enough for the stage to fit at that size. The window keeps the
 * shape it has when it is already big enough. Call it after the page has loaded: a reload drops it.
 */
export async function setStageScale(page: Page, scale: number) {
  await page.addStyleTag({ content: `.site-shell{--draw-size:${scale}!important}` });
  const size = page.viewportSize();
  const width = Math.ceil(550 * scale),
    height = Math.ceil(450 * scale);
  if (size && (size.width < width || size.height < height))
    await page.setViewportSize({
      width: Math.max(size.width, width),
      height: Math.max(size.height, height),
    });
  await expect.poll(() => stageScale(page)).toBeCloseTo(scale, 5);
  // A running game redraws its canvas for the new scale a frame or so later (not in Efficiency
  // Mode, where it stays at the stage size: no caller uses that).
  const canvas = page.locator('.game-canvas canvas');
  if (!(await canvas.count())) return;
  const backing =
    VISIBLE_AREA.width *
    stageResolution({
      cssScale: scale,
      devicePixelRatio: await page.evaluate(() => window.devicePixelRatio),
      stageWidth: VISIBLE_AREA.width,
      stageHeight: VISIBLE_AREA.height,
      efficient: false,
    });
  await expect
    .poll(() => canvas.evaluate((node) => (node as HTMLCanvasElement).width))
    .toBe(Math.round(backing));
}
