import { expect, test, type Page } from '@playwright/test';
import { passStartScreen } from './helpers/start-screen';
import { waitForMainMenu } from './helpers/main-menu';

// Decisions 169 to 172: "Look" (Classic / New) and "Reduced motion" (Device / Off / On) are rows of
// the Settings page. A choice applies at once, is saved at once, and a reload keeps it.

const dialog = (page: Page) => page.getByRole('dialog', { name: 'Settings', exact: true });
const html = (page: Page) => page.locator('html');

async function openSettings(page: Page) {
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await expect(dialog(page)).toBeVisible();
}

async function openMenu(page: Page) {
  await page.goto('/');
  await passStartScreen(page);
  await waitForMainMenu(page);
}

async function reload(page: Page) {
  await page.reload();
  await passStartScreen(page);
  await waitForMainMenu(page);
}

test('switch look in settings and reload', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await openMenu(page);
  await openSettings(page);
  const classic = dialog(page).getByRole('radio', { name: 'Classic', exact: true }),
    fresh = dialog(page).getByRole('radio', { name: 'New', exact: true });
  // The new look is the default, and the screen shows it chosen.
  await expect(fresh).toBeChecked();
  await expect(classic).not.toBeChecked();
  await expect(html(page)).toHaveAttribute('data-look', 'new');
  // The choice applies at once and is kept over a reload.
  await classic.check();
  await expect(html(page)).toHaveAttribute('data-look', 'classic');
  await reload(page);
  await expect(html(page)).toHaveAttribute('data-look', 'classic');
  await openSettings(page);
  await expect(classic).toBeChecked();
  // And back to the new look.
  await fresh.check();
  await expect(html(page)).toHaveAttribute('data-look', 'new');
  await reload(page);
  await expect(html(page)).toHaveAttribute('data-look', 'new');
  await openSettings(page);
  await expect(fresh).toBeChecked();
  expect(errors).toEqual([]);
});

test('the stored look is on the page before Play', async ({ page }) => {
  await openMenu(page);
  await openSettings(page);
  await dialog(page).getByRole('radio', { name: 'Classic', exact: true }).check();
  await expect(html(page)).toHaveAttribute('data-look', 'classic');
  // Reloaded, the page is still on its start screen: the stored look is already set.
  await page.reload();
  // The start screen now covers all loading (the files and the artwork).
  await expect(page.getByRole('button', { name: 'Play' })).toBeVisible({ timeout: 60000 });
  await expect(html(page)).toHaveAttribute('data-look', 'classic');
});

test('reduced motion starts on Device, and a choice is applied and kept over a reload', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await openMenu(page);
  await openSettings(page);
  const choice = (name: string) =>
    dialog(page)
      .getByRole('group', { name: 'Reduced motion', exact: true })
      .getByRole('radio', { name, exact: true });
  await expect(choice('Device')).toBeChecked();
  await choice('On').check();
  await expect(choice('On')).toBeChecked();
  await expect(html(page)).toHaveAttribute('data-reduced-motion', 'on');
  await reload(page);
  await expect(html(page)).toHaveAttribute('data-reduced-motion', 'on');
  await openSettings(page);
  await expect(choice('On')).toBeChecked();
  await expect(choice('Device')).not.toBeChecked();
  expect(errors).toEqual([]);
});
