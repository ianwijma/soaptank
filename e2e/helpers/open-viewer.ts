import { expect, type Locator, type Page } from '@playwright/test';
import { dismissCreatorGuide, waitForMainMenu } from './main-menu';

/**
 * The tank viewer, opened from the creator, its first-run guide dismissed. `press` is how this
 * test presses things: a click or a tap.
 */
export async function openViewer(page: Page, press: (target: Locator) => Promise<void>) {
  await page.goto('/');
  await press(page.getByRole('button', { name: 'Play' }));
  await waitForMainMenu(page, { creatorGuide: 'keep' });
  await press(page.getByRole('button', { name: 'Enemy tank creator', exact: true }));
  await expect(page.getByRole('dialog', { name: 'Tank creator guide' })).toBeVisible();
  await dismissCreatorGuide(page);
  await press(page.getByRole('button', { name: 'Load a Tank...', exact: true }));
  const next = page.getByRole('button', { name: 'Next guide page' });
  await expect(next).toBeEnabled({ timeout: 30000 });
  await expect(async () => {
    if (await next.count()) await press(next);
    await expect(next).toHaveCount(0, { timeout: 1000 });
  }).toPass();
  await expect(page.getByRole('button', { name: 'Sort tanks', exact: true })).toBeEnabled();
}
