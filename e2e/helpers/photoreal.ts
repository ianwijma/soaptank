import { expect, type Page } from '@playwright/test';
import { waitForMainMenu } from './main-menu';

/**
 * Keeps the New look at the drop-style picture for specs that read pixels, take screenshots or time
 * the first frame: the developer override `?photoreal=0`, set in the tab's storage before the page
 * loads (the same as opening `/?photoreal=0`, and it survives in-app navigation). The look stays
 * the one the profile holds. Without it a New-look run is the photoreal one (decision 267).
 */
export async function useDropLook(page: Page) {
  await page.addInitScript(() => {
    try {
      sessionStorage.setItem('soaptank.photoreal', '0');
    } catch {
      // No storage: the page is then in its default mode.
    }
  });
}

/**
 * The real tank pictures in the test build, whose own picture maker draws plain circles (decision
 * 288, `tools/test-look/index.ts`). For specs that check the pictures themselves.
 */
export async function useRealPictures(page: Page) {
  await page.addInitScript(() => {
    (window as unknown as { __soaptankRealPictures: boolean }).__soaptankRealPictures = true;
  });
}

/**
 * The light game renderer of the test build (plain blue circles on a 2D canvas, decision 288,
 * `tools/test-look/renderer.ts`). For specs that do not look at the game's picture.
 */
export async function useTestRenderer(page: Page) {
  await page.addInitScript(() => {
    (window as unknown as { __soaptankTestRenderer: boolean }).__soaptankTestRenderer = true;
  });
}

/**
 * Opens an address, goes through the landing page and the menu as a new visitor does, and presses
 * PLAY: the run is on screen when this returns. `url` is where the page is opened, with or
 * without the photoreal switch. The start screen loads the photoreal files before Play shows
 * (decision 277); the press waits for it, so a fresh page takes a little longer to get going.
 */
export async function enterRunFromLanding(page: Page, url: string) {
  await page.goto(url);
  const landing = page.getByRole('heading', { name: 'Build a tank out of bubbles.' });
  await expect(landing).toBeVisible();
  await page.getByRole('button', { name: 'Play' }).click();
  await waitForMainMenu(page);
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(page.locator('.game-canvas canvas')).toBeVisible({ timeout: 30000 });
  await expect(page.getByLabel('Tank health')).toBeAttached();
}
