import { expect, test, type CDPSession, type Locator, type Page } from '@playwright/test';
import { openGame, watchForPageErrors } from './helpers/journey/app';
import { pauseGame, startNewGame } from './helpers/journey/play';
import { setStageScale } from './helpers/stage-scale';
import { OFFSCREEN_RESOLUTION_STEP } from '../src/game/render/sharpness';

// The tank portrait is rasterised at the size it is shown at. (The upgrade screen's tank pictures
// come from the shared card renderer, not from a canvas of their own, since the screen was rebuilt.)

/** The backing width of a canvas and the device pixels its width takes on screen. */
const sizes = (canvas: Locator) =>
  canvas.evaluate((node) => ({
    backing: (node as HTMLCanvasElement).width,
    shown: node.getBoundingClientRect().width * window.devicePixelRatio,
    stage: (node as HTMLElement).offsetWidth || 550,
  }));

async function expectSharp(canvas: Locator, floor = 2) {
  await expect
    .poll(async () => {
      const { backing, shown, stage } = await sizes(canvas);
      // Never below the base of 2, otherwise at least what is shown and at most one step above.
      const most = Math.max(shown + OFFSCREEN_RESOLUTION_STEP * stage, floor * stage) + 1;
      return backing >= shown - 1 && backing <= most;
    })
    .toBe(true);
}

/** Change the device scale of a running page; the window changes with it, so the page notices. */
async function deviceScale(cdp: CDPSession, page: Page, scale: number) {
  const { width, height } = page.viewportSize()!;
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width: width + 2,
    height: height + 2,
    deviceScaleFactor: scale,
    mobile: false,
  });
}

for (const [from, to] of [
  [1, 2],
  [2, 1],
])
  test.describe(`from device scale ${from}`, () => {
    test.use({ deviceScaleFactor: from });

    test(`the portrait follows the shown size`, async ({ page }) => {
      test.slow();
      const errors = watchForPageErrors(page);
      await openGame(page);
      await setStageScale(page, 2);
      await startNewGame(page);
      await pauseGame(page);
      await page.getByRole('button', { name: 'Tank info', exact: true }).click();
      const portrait = page.locator('.tank-portrait canvas');
      await expect(portrait).toBeVisible();
      await expectSharp(portrait);
      expect((await sizes(portrait)).backing).toBe(550 * 2 * from);
      await deviceScale(await page.context().newCDPSession(page), page, to);
      await expect.poll(async () => (await sizes(portrait)).backing).toBe(550 * 2 * to);
      await expectSharp(portrait);
      expect(errors).toEqual([]);
    });
  });
