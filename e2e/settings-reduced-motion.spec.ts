import { expect, test, type Page } from '@playwright/test';
import { passStartScreen } from './helpers/start-screen';
import { waitForMainMenu } from './helpers/main-menu';

// Decisions 169 to 172: "Reduced motion" (Device / Off / On) is a row of the Settings page. A choice
// applies at once, is saved at once, and a reload keeps it.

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
