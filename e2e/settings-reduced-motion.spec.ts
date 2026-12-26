import { expect, test, type Page } from '@playwright/test';
import { openSettings, openSettingsGroup } from './helpers/journey/settings';
import { passStartScreen } from './helpers/start-screen';
import { waitForMainMenu } from './helpers/main-menu';

// Decisions 169 to 172: "Reduced motion" (Device / Off / On) is in the settings, with the picture. A
// choice applies at once, is saved at once, and a reload keeps it.

const html = (page: Page) => page.locator('html');
const choice = (page: Page, name: string) =>
  page
    .getByRole('dialog', { name: 'Settings', exact: true })
    .getByRole('group', { name: 'Reduced motion', exact: true })
    .getByRole('button', { name, exact: true });
const expectChosen = (page: Page, name: string, chosen = true) =>
  expect(choice(page, name)).toHaveAttribute('aria-pressed', String(chosen));

async function openPicture(page: Page) {
  await openSettings(page);
  await openSettingsGroup(page, 'Picture');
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
  await openPicture(page);
  await expectChosen(page, 'Device');
  await choice(page, 'On').click();
  await expectChosen(page, 'On');
  await expect(html(page)).toHaveAttribute('data-reduced-motion', 'on');
  await reload(page);
  await expect(html(page)).toHaveAttribute('data-reduced-motion', 'on');
  await openPicture(page);
  await expectChosen(page, 'On');
  await expectChosen(page, 'Device', false);
  expect(errors).toEqual([]);
});
