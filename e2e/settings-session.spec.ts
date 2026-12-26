import { waitForMainMenu } from './helpers/main-menu';
import {
  chooseSetting,
  chooseVolume,
  closeSettings,
  expectSetting,
  expectVolume,
  openSettings,
} from './helpers/journey/settings';
import { passStartScreen } from './helpers/start-screen';
import { expect, test, type Page } from '@playwright/test';
async function load(page: Page) {
  await passStartScreen(page);
  await waitForMainMenu(page);
  // After a run the main button reads Continue.
  await expect(page.getByRole('button', { name: /^(Play|Continue)$/ })).toBeVisible({
    timeout: 60000,
  });
}
/** A pair of buttons of the pause screen's settings. */
const paused = (page: Page, setting: string, value: 'On' | 'Off') =>
  page
    .getByRole('group', { name: setting, exact: true })
    .getByRole('radio', { name: value, exact: true });
const EFFICIENCY = 'Efficiency Mode (Slow Computers)';
async function pauseRun(page: Page) {
  await page.getByRole('button', { name: 'Enemy sources', exact: true }).click();
  await page
    .getByRole('dialog', { name: 'Enemy sources' })
    .getByRole('button', { name: 'PLAY', exact: true })
    .click();
  await expect(page.locator('.game-canvas canvas')).toBeVisible();
  await page.getByRole('button', { name: 'Pause game' }).click();
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
}
test(`efficiency lasts for the session and its coupled settings are saved`, async ({ page }) => {
  test.setTimeout(90000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await load(page);
  await openSettings(page);
  await chooseVolume(page, 'Music', 40);
  await chooseSetting(page, 'Efficiency mode', true);
  // It mutes without moving the player's sliders.
  await expectVolume(page, 'Music', 40);
  const backgroundBitmap = () =>
    page
      .locator('.main-background canvas')
      .evaluate((node) => (node as HTMLCanvasElement).toDataURL());
  const efficientBackground = await backgroundBitmap();
  const saved = () =>
    page.evaluate(() => JSON.parse(localStorage.getItem('soaptank.profile.v1')!).settings);
  expect((await saved()).efficient).toBe(false);
  expect(await saved()).not.toHaveProperty('fps');
  await closeSettings(page);
  await openSettings(page);
  await expectSetting(page, 'Efficiency mode', true);
  await closeSettings(page);
  await pauseRun(page);
  await expect(paused(page, EFFICIENCY, 'On')).toBeChecked();
  expect(await backgroundBitmap()).toBe(efficientBackground);
  await paused(page, EFFICIENCY, 'Off').check();
  // Forced efficiency Off resumes particles while the existing pause layer stays mounted.
  await expect.poll(backgroundBitmap).not.toBe(efficientBackground);
  await expect(page.locator('.pause-button-layer')).toHaveCount(1);
  await page.getByRole('button', { name: 'DONE' }).click();
  await page.getByRole('button', { name: 'Main menu', exact: true }).click();
  await waitForMainMenu(page);
  await openSettings(page);
  await chooseSetting(page, 'Efficiency mode', true);
  await page.getByRole('dialog', { name: 'Settings' }).screenshot();
  await page.reload();
  await load(page);
  await openSettings(page);
  await expectSetting(page, 'Efficiency mode', false);
  await expectSetting(page, 'Screen shake', false);
  await expectVolume(page, 'Music', 40);
  await expectVolume(page, 'Sound', 100);
  expect(errors).toEqual([]);
});
test(`efficiency takes the screen shake along, and leaves the volumes`, async ({ page }) => {
  await page.goto('/');
  await load(page);
  await openSettings(page);
  await chooseVolume(page, 'Music', 40);
  await expectSetting(page, 'Screen shake', true);
  await chooseSetting(page, 'Efficiency mode', true);
  await expectSetting(page, 'Screen shake', false);
  await chooseSetting(page, 'Efficiency mode', false);
  await expectSetting(page, 'Screen shake', true);
  await expectVolume(page, 'Music', 40);
  await closeSettings(page);
  // On the pause screen a press on the chosen button does its work again.
  await pauseRun(page);
  await paused(page, 'Screen Shake', 'Off').check();
  await paused(page, EFFICIENCY, 'Off').click();
  await expect(paused(page, 'Screen Shake', 'On')).toBeChecked();
  await paused(page, 'Screen Shake', 'On').focus();
  await page.keyboard.press('ArrowLeft');
  await expect(paused(page, 'Screen Shake', 'Off')).toBeChecked();
});
