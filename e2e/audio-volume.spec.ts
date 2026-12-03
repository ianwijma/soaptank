import { expect, test, type Page } from '@playwright/test';
import { waitForMainMenu } from './helpers/main-menu';
import { watchAudio, audioState, loudness, resetLoudness } from './helpers/audio';

/** From a running game: set both sliders in the pause menu's settings and go back to the game. */
async function setVolumes(page: Page, music: number, sounds: number) {
  await page.getByRole('button', { name: 'Pause game' }).click();
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('slider', { name: 'Music volume' }).fill(String(music));
  await page.getByRole('slider', { name: 'Sound effects volume' }).fill(String(sounds));
  await page.getByRole('button', { name: 'DONE', exact: true }).click();
  await page.getByRole('button', { name: 'PLAY', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Paused', exact: true })).toHaveCount(0);
}

/** Hold fire for a while, and answer what reached the speakers meanwhile. */
async function fire(page: Page) {
  const bounds = (await page.locator('.game-canvas').boundingBox())!;
  await page.mouse.move(bounds.x + bounds.width * 0.8, bounds.y + bounds.height * 0.5);
  await resetLoudness(page);
  const before = (await audioState(page)).effects;
  await page.mouse.down();
  await page.waitForTimeout(1500);
  await page.mouse.up();
  expect((await audioState(page)).effects).toBeGreaterThan(before);
  return loudness(page);
}

test('a volume at zero silences its own channel only, and both are kept', async ({ page }) => {
  test.setTimeout(120000);
  await watchAudio(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Play' }).click();
  await waitForMainMenu(page);
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await page
    .getByRole('dialog', { name: 'Choose your tanks' })
    .getByRole('button', { name: 'PLAY', exact: true })
    .click();
  await expect(page.locator('.game-canvas canvas')).toBeVisible();

  const full = await fire(page);
  expect(full.music).toBeGreaterThan(0);
  expect(full.sound).toBeGreaterThan(0);

  await setVolumes(page, 0, 100);
  const noMusic = await fire(page);
  expect(noMusic.music).toBe(0);
  expect(noMusic.sound).toBeGreaterThan(0);

  await setVolumes(page, 100, 0);
  const noSounds = await fire(page);
  expect(noSounds.music).toBeGreaterThan(0);
  expect(noSounds.sound).toBe(0);

  // Like the Off switches, a change made during a run is saved when the settings close on the menu.
  await page.getByRole('button', { name: 'Pause game' }).click();
  await page.getByRole('button', { name: 'Main menu', exact: true }).click();
  await waitForMainMenu(page);
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await expect(page.getByRole('slider', { name: 'Sound effects volume' })).toHaveValue('0');
  await page.getByRole('button', { name: 'DONE', exact: true }).click();
  const saved = await page.evaluate(
    () => JSON.parse(localStorage.getItem('soaptank.profile.v1')!).settings,
  );
  expect([saved.musicVolume, saved.soundVolume, saved.music, saved.sound]).toEqual([
    1,
    0,
    true,
    true,
  ]);
  // The stored volume applies to the next visit, before any slider is touched.
  await page.reload();
  await page.getByRole('button', { name: 'Play' }).click();
  await waitForMainMenu(page);
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await expect(page.getByRole('slider', { name: 'Sound effects volume' })).toHaveValue('0');
  await expect(page.getByRole('slider', { name: 'Music volume' })).toHaveValue('100');
});
