import { expect, type Page } from '@playwright/test';

/**
 * From a page that was just opened (or loaded again) into the game: until the loading screen has
 * gone. Nothing is pressed (decision 292): the game opens by itself, on home or on the area the
 * address names. As patient as software graphics need.
 *
 * `tap` then touches an empty edge of the window, for the specs in which the first touch matters
 * (touch, audio).
 */
export async function passStartScreen(page: Page, options: { tap?: boolean } = {}) {
  await expect(page.locator('.stage-frame')).toBeAttached();
  await expect(page.locator('.asset-gate')).toHaveCount(0, { timeout: 60000 });
  if (options.tap) await page.touchscreen.tap(4, page.viewportSize()!.height / 2);
}

/**
 * Before a page is opened: it stays on its loading screen until `releaseStart`, also after a reload.
 * The page is told that it is in a hidden tab, where the game waits for the player to get there.
 */
export function holdStart(page: Page) {
  return page.addInitScript(() => {
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => ((window as any).tabShown ? 'visible' : 'hidden'),
    });
  });
}

/** The player gets to the tab that `holdStart` keeps hidden: the game opens. */
export function releaseStart(page: Page) {
  return page.evaluate(() => {
    (window as any).tabShown = true;
    document.dispatchEvent(new Event('visibilitychange'));
  });
}

/** The loading screen of a held page, with everything loaded. */
export async function expectHeld(page: Page) {
  await expect
    .poll(
      () =>
        page.locator('.asset-gate progress').evaluate((bar) => (bar as HTMLProgressElement).value),
      { timeout: 90000 },
    )
    .toBe(1);
}
