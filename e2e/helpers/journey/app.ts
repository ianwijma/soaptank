import { expect, type Page } from '@playwright/test';
import { waitForMainMenu } from '../main-menu';

/** Collect uncaught page errors; a journey ends by expecting none. */
export function watchForPageErrors(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  return errors;
}

/** Open the site and press Play on the landing page, as a new visitor does. */
export async function openGame(page: Page) {
  await page.goto('/');
  await enterMainMenu(page);
}

/** Reload the page and come back to the main menu. */
export async function reloadGame(page: Page) {
  await page.reload();
  await enterMainMenu(page);
}

async function enterMainMenu(page: Page) {
  await expect(page.getByRole('heading', { name: 'Build a tank out of bubbles.' })).toBeVisible();
  await page.getByRole('button', { name: 'Play' }).click();
  await waitForMainMenu(page);
}

/** Back to the main menu from a screen that has a back button. */
export async function backToMainMenu(page: Page) {
  await page.getByRole('button', { name: 'Back to main menu' }).click();
  await waitForMainMenu(page);
}
