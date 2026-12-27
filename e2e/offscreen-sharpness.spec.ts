import { expect, test, type CDPSession, type Locator, type Page } from '@playwright/test';
import { openGame, watchForPageErrors } from './helpers/journey/app';
import { pauseGame, startNewGame } from './helpers/journey/play';

// The live tank of "My tank" is painted at the size it is shown at, whatever the draw size. (The
// upgrade screen's tank pictures come from the shared card renderer, not from a canvas of their own.)

/** The backing width of a canvas over the device pixels its width takes on screen. */
const sharpness = (canvas: Locator) =>
  canvas.evaluate(
    (node) =>
      (node as HTMLCanvasElement).width /
      (node.getBoundingClientRect().width * window.devicePixelRatio),
  );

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
      await startNewGame(page);
      await pauseGame(page);
      await page.getByRole('button', { name: 'My tank', exact: true }).click();
      const portrait = page.locator('.tank-portrait canvas');
      await expect(portrait).toHaveAttribute('data-picture', 'ready', { timeout: 30000 });
      await expect.poll(() => sharpness(portrait)).toBeCloseTo(1, 2);
      await deviceScale(await page.context().newCDPSession(page), page, to!);
      await expect.poll(() => page.evaluate(() => window.devicePixelRatio)).toBe(to!);
      await expect.poll(() => sharpness(portrait)).toBeCloseTo(1, 2);
      expect(errors).toEqual([]);
    });
  });
