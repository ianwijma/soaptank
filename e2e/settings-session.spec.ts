import { waitForMainMenu } from './helpers/main-menu';
import { expect, test, type Page } from '@playwright/test';
async function load(page: Page) {
  await page.getByRole('button', { name: 'Play' }).click();
  await waitForMainMenu(page);
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeVisible({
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
  await efficiency(page, true).check();
  const backgroundBitmap = () =>
    page
      .locator('.main-background canvas')
      .evaluate((node) => (node as HTMLCanvasElement).toDataURL());
  const efficientBackground = await backgroundBitmap();
  const saved = () =>
    page.evaluate(() => JSON.parse(localStorage.getItem('soaptank.profile.v1.1')!).settings);
  expect((await saved()).efficient).toBe(false);
  expect(await saved()).not.toHaveProperty('fps');
  await page.getByRole('button', { name: 'DONE' }).click();
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await expect(efficiency(page, true)).toBeChecked();
  await page.getByRole('button', { name: 'DONE' }).click();
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await page
    .getByRole('dialog', { name: 'Choose your tanks' })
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
  for (const label of ['Music', 'Sound effects', 'Screen Shake'])
    await expect(
      page
        .getByRole('group', { name: label, exact: true })
        .getByRole('radio', { name: 'Off', exact: true }),
    ).toBeChecked();
  await expect(
    page
      .getByRole('group', { name: 'Quality', exact: true })
      .getByRole('radio', { name: 'Low', exact: true }),
  ).toBeChecked();
  expect(errors).toEqual([]);
});
test(`clicking the already-selected control still performs its action`, async ({ page }) => {
  await page.goto('/');
  await load(page);
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  const quality = (name: string) =>
    page.getByRole('group', { name: 'Quality', exact: true }).getByRole('radio', {
      name,
      exact: true,
    });
  await efficiency(page, true).check();
  await efficiency(page, false).check();
  await quality('Low').check();
  await efficiency(page, false).click(); // The Off action resets coupled settings on every click.
  await expect(quality('High')).toBeChecked();
  await quality('Low').focus();
  await page.keyboard.press('ArrowRight');
  await expect(quality('Medium')).toBeChecked();
});
