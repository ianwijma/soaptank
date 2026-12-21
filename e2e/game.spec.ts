import { waitForMainMenu } from './helpers/main-menu';
import { test, expect } from '@playwright/test';
import { openEditor, placePart, saveTank } from './helpers/journey/editor';
import { useDropLook } from './helpers/photoreal';

// The drop-style New look: these checks time the first picture (spec 12.4).
test.beforeEach(({ page }) => useDropLook(page));
test('smoke path: menu, local enemy creator, settings, exploration and pause', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Build a tank out of bubbles.' })).toBeVisible();
  await page.getByRole('button', { name: 'Play' }).click();
  await waitForMainMenu(page);
  await openEditor(page);
  await placePart(page, 'Small Bubble');
  await page.screenshot();
  await saveTank(page, 'Test Minnow');
  await page.getByRole('button', { name: 'My tanks', exact: true }).click();
  await expect(page.getByText('Test Minnow', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Back to main menu' }).click();
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('slider', { name: 'Sound volume' }).fill('0');
  await page.screenshot();
  await page.getByRole('button', { name: 'DONE' }).click();
  await page.getByRole('button', { name: 'Enemy sources', exact: true }).click();
  await page
    .getByRole('dialog', { name: 'Enemy sources' })
    .getByRole('button', { name: 'PLAY', exact: true })
    .click();
  await expect(page.locator('.game-canvas canvas')).toBeVisible();
  await page.locator('.game-canvas').focus();
  await page.screenshot();
  await page.keyboard.down('KeyD');
  await page.waitForTimeout(4000);
  await page.keyboard.up('KeyD');
  await page.getByRole('button', { name: 'Pause game' }).click();
  await expect(page.getByRole('dialog', { name: 'Paused', exact: true })).toBeVisible();
  await page.screenshot();
  await page.getByRole('button', { name: 'PLAY', exact: true }).click();
  await page.keyboard.press('KeyP');
  await expect(page.getByRole('dialog', { name: 'Paused', exact: true })).toBeVisible();
  await page.keyboard.press('KeyP');
  await expect(page.getByRole('dialog', { name: 'Paused', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Change map size' }).click();
  await expect(page.getByRole('button', { name: 'Change map size' })).toHaveAttribute(
    'aria-expanded',
    'true',
  );
  await expect(page.locator('#map-description')).not.toContainText('Position (0, 0)');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.locator('.stage-frame').getByRole('alert')).toHaveCount(0);
  expect(errors).toEqual([]);
});
test('small viewport keeps the complete stage inside the page', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto('/');
  await page.screenshot();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375);
  await page.getByRole('button', { name: 'Play' }).click();
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeVisible();
});
