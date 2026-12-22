import { expect, type Page } from '@playwright/test';
import { waitForMainMenu } from '../main-menu';
import { useDropLook } from '../photoreal';
import { DEFAULT_SETTINGS } from '../../../src/game/core/constants';
import { PROFILE_VERSION } from '../../../src/game/core/profile-version';

/**
 * Show the classic look to a new visitor: a profile that holds only the look setting, stored before
 * the page loads (never over one that is there). For specs that read pixels of the classic picture.
 */
export async function useClassicLook(page: Page) {
  await page.addInitScript(
    ({ settings, version }) => {
      if (!localStorage.getItem('soaptank.profile.v1'))
        localStorage.setItem(
          'soaptank.profile.v1',
          JSON.stringify({
            version,
            tanks: [],
            achievements: [],
            nextTankId: 10000001,
            settings,
          }),
        );
    },
    // The current version: an older one would move the classic look to the new one (decision 171).
    { settings: { ...DEFAULT_SETTINGS, look: 'classic' }, version: PROFILE_VERSION },
  );
}

/** Collect uncaught page errors; a journey ends by expecting none. */
export function watchForPageErrors(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  return errors;
}

/**
 * Open the site and press Play on the landing page, as a new visitor does. The run is the quiet
 * drop-style picture (`useDropLook`): the photoreal start is slow on software GL and these journeys
 * are not about it. A spec about the photoreal look passes `{ photoreal: true }`.
 */
export async function openGame(page: Page, options: { photoreal?: boolean } = {}) {
  if (!options.photoreal) await useDropLook(page);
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
