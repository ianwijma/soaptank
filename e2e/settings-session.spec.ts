import { waitForMainMenu } from './helpers/main-menu';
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
const efficiency = (page: Page, on: boolean) =>
  page
    .getByRole('group', { name: 'Efficiency Mode (Slow Computers)', exact: true })
    .getByRole('radio', { name: on ? 'On' : 'Off', exact: true });
test(`efficiency lasts for the session and its coupled settings are saved`, async ({ page }) => {
  test.setTimeout(90000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await load(page);
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('slider', { name: 'Music volume' }).fill('40');
  await efficiency(page, true).check();
  // It mutes without moving the player's sliders.
  await expect(page.getByRole('slider', { name: 'Music volume' })).toHaveValue('40');
  const backgroundBitmap = () =>
    page
      .locator('.main-background canvas')
      .evaluate((node) => (node as HTMLCanvasElement).toDataURL());
  const efficientBackground = await backgroundBitmap();
  const saved = () =>
    page.evaluate(() => JSON.parse(localStorage.getItem('soaptank.profile.v1')!).settings);
  expect((await saved()).efficient).toBe(false);
  expect(await saved()).not.toHaveProperty('fps');
  await page.getByRole('button', { name: 'DONE' }).click();
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await expect(efficiency(page, true)).toBeChecked();
  await page.getByRole('button', { name: 'DONE' }).click();
  await page.getByRole('button', { name: 'Enemy sources', exact: true }).click();
  await page
    .getByRole('dialog', { name: 'Enemy sources' })
    .getByRole('button', { name: 'PLAY', exact: true })
    .click();
  await expect(page.locator('.game-canvas canvas')).toBeVisible();
  await page.getByRole('button', { name: 'Pause game' }).click();
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await expect(efficiency(page, true)).toBeChecked();
  expect(await backgroundBitmap()).toBe(efficientBackground);
  await efficiency(page, false).check();
  // Forced efficiency Off resumes particles while the existing pause layer stays mounted.
  await expect.poll(backgroundBitmap).not.toBe(efficientBackground);
  await expect(page.locator('.pause-button-layer')).toHaveCount(1);
  await page.getByRole('button', { name: 'DONE' }).click();
  await page.getByRole('button', { name: 'Main menu', exact: true }).click();
  await waitForMainMenu(page);
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await efficiency(page, true).check();
  await page.getByRole('dialog', { name: 'Settings' }).screenshot();
  await page.reload();
  await load(page);
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await expect(efficiency(page, false)).toBeChecked();
  await expect(page.getByRole('slider', { name: 'Music volume' })).toHaveValue('40');
  await expect(page.getByRole('slider', { name: 'Sound volume' })).toHaveValue('100');
  await expect(
    page
      .getByRole('group', { name: 'Screen Shake', exact: true })
      .getByRole('radio', { name: 'Off', exact: true }),
  ).toBeChecked();
  expect(errors).toEqual([]);
});
test(`clicking the already-selected control still performs its action`, async ({ page }) => {
  await page.goto('/');
  await load(page);
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  const music = page.getByRole('slider', { name: 'Music volume' });
  const shake = (name: string) =>
    page.getByRole('group', { name: 'Screen Shake', exact: true }).getByRole('radio', {
      name,
      exact: true,
    });
  await music.fill('40');
  await efficiency(page, true).check();
  await expect(music).toHaveValue('40');
  await efficiency(page, false).check();
  await expect(music).toHaveValue('40');
  await shake('Off').check();
  await efficiency(page, false).click(); // The Off action resets coupled settings on every click.
  await expect(shake('On')).toBeChecked();
  await expect(music).toHaveValue('40'); // A volume is not one of them.
  await shake('On').focus();
  await page.keyboard.press('ArrowLeft');
  await expect(shake('Off')).toBeChecked();
});
