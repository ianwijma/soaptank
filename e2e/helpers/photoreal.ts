import { expect, type Page } from '@playwright/test';
import { waitForMainMenu } from './main-menu';

/**
 * Opens an address, goes through the landing page and the menu as a new visitor does, and presses
 * PLAY: the run is on screen when this returns. `url` is where the page is opened, with or
 * without the photoreal switch.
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
