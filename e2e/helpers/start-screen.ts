import { expect, type Page } from '@playwright/test';

/**
 * From a page that was just opened (or loaded again) into the game: past the start screen, whose Play
 * comes when everything is loaded. A spec that only wants to be in the game goes in through here, so
 * that this helper alone knows how the game starts. Specs about the start screen itself press it
 * themselves (`shipped/load-progress`, `shipped/stuck-update`, `one-profile`, `window-shell`).
 *
 * `tap` presses with a finger, for the specs in which the first touch matters (touch, audio).
 */
export async function passStartScreen(page: Page, options: { tap?: boolean } = {}) {
  // (As patient as the press below, which waits for the loading.)
  await expect(page.getByRole('heading', { name: 'Build a tank out of bubbles.' })).toBeVisible({
    timeout: 60000,
  });
  const play = page.getByRole('button', { name: 'Play', exact: true });
  await (options.tap ? play.tap() : play.click());
}
