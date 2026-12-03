import { expect, test, type Browser } from '@playwright/test';
import { openGame, watchForPageErrors } from './helpers/journey/app';
import { startNewGame } from './helpers/journey/play';

// The game canvas is drawn at the resolution it is shown at: its backing width covers the device
// pixels it takes on screen, and is at most one 0.25 step above that.
const STEP = 0.25;
const STAGE_WIDTH = 550;
const STAGE_HEIGHT = 450;
const cases = [
  { name: 'a small window at device scale 1', viewport: { width: 700, height: 700 }, scale: 1 },
  { name: 'a large window at device scale 1', viewport: { width: 1500, height: 1000 }, scale: 1 },
  { name: 'a small window at device scale 2', viewport: { width: 700, height: 700 }, scale: 2 },
  { name: 'a large window at device scale 2', viewport: { width: 1500, height: 1000 }, scale: 2 },
];

async function measure(
  browser: Browser,
  viewport: { width: number; height: number },
  scale: number,
) {
  const context = await browser.newContext({
    baseURL: 'http://localhost:3101',
    viewport,
    deviceScaleFactor: scale,
  });
  try {
    const page = await context.newPage();
    const errors = watchForPageErrors(page);
    await openGame(page);
    await startNewGame(page);
    const canvas = page.locator('.game-canvas canvas');
    // The scale reaches the renderer on a frame after the layout settles.
    await expect
      .poll(
        async () =>
          canvas.evaluate((node) => {
            const el = node as HTMLCanvasElement;
            const shown = el.getBoundingClientRect().width * window.devicePixelRatio;
            return el.width - shown;
          }),
        { timeout: 20000 },
      )
      .toBeGreaterThanOrEqual(-1);
    const result = await canvas.evaluate((node) => {
      const el = node as HTMLCanvasElement;
      return {
        backing: el.width,
        shown: el.getBoundingClientRect().width * window.devicePixelRatio,
        cssWidth: el.getBoundingClientRect().width,
        ratio: window.devicePixelRatio,
        style: el.style.width,
      };
    });
    expect(errors).toEqual([]);
    return result;
  } finally {
    await context.close();
  }
}

for (const { name, viewport, scale } of cases)
  test(`the game canvas is sharp in ${name}`, async ({ browser }) => {
    test.slow();
    const { backing, shown, cssWidth, ratio, style } = await measure(browser, viewport, scale);
    expect(ratio).toBe(scale);
    // The stage is shown at min(draw size 2, the scale at which it fits the window).
    const shownScale = Math.min(2, viewport.width / STAGE_WIDTH, viewport.height / STAGE_HEIGHT);
    expect(cssWidth).toBeCloseTo(STAGE_WIDTH * shownScale, 0);
    // The canvas keeps its stage size inside the scaled stage.
    expect(style).toBe(`${STAGE_WIDTH}px`);
    expect(backing).toBeGreaterThanOrEqual(shown - 1);
    // At most one step above what is shown (a step is 0.25 backing pixels per stage pixel).
    expect(backing).toBeLessThanOrEqual(shown + STEP * STAGE_WIDTH + 1);
  });
