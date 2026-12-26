import { expect, test, type Page } from '@playwright/test';
import { openSettings, openSettingsGroup } from './helpers/journey/settings';
import { expectHeld, holdStart, passStartScreen } from './helpers/start-screen';
import { waitForMainMenu } from './helpers/main-menu';

// Decisions 169 to 172: "Look" (Classic / New) and "Reduced motion" (Device / Off / On) are in the
// settings, with the picture. A choice applies at once, is saved at once, and a reload keeps it.

const html = (page: Page) => page.locator('html');
const choice = (page: Page, group: string, name: string) =>
  page
    .getByRole('dialog', { name: 'Settings', exact: true })
    .getByRole('group', { name: group, exact: true })
    .getByRole('button', { name, exact: true });
const expectChosen = (page: Page, group: string, name: string, chosen = true) =>
  expect(choice(page, group, name)).toHaveAttribute('aria-pressed', String(chosen));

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

test('switch look in settings and reload', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await openMenu(page);
  await openPicture(page);
  // The new look is the default, and the screen shows it chosen.
  await expectChosen(page, 'Look', 'New');
  await expectChosen(page, 'Look', 'Classic', false);
  await expect(html(page)).toHaveAttribute('data-look', 'new');
  // The choice applies at once and is kept over a reload.
  await choice(page, 'Look', 'Classic').click();
  await expect(html(page)).toHaveAttribute('data-look', 'classic');
  await reload(page);
  await expect(html(page)).toHaveAttribute('data-look', 'classic');
  await openPicture(page);
  await expectChosen(page, 'Look', 'Classic');
  // And back to the new look.
  await choice(page, 'Look', 'New').click();
  await expect(html(page)).toHaveAttribute('data-look', 'new');
  await reload(page);
  await expect(html(page)).toHaveAttribute('data-look', 'new');
  await openPicture(page);
  await expectChosen(page, 'Look', 'New');
  expect(errors).toEqual([]);
});

test('the stored look is on the page while it loads', async ({ page }) => {
  await openMenu(page);
  await openPicture(page);
  await choice(page, 'Look', 'Classic').click();
  await expect(html(page)).toHaveAttribute('data-look', 'classic');
  // Reloaded, the page is still on its loading screen: the stored look is already set.
  await holdStart(page);
  await page.reload();
  await expectHeld(page);
  await expect(html(page)).toHaveAttribute('data-look', 'classic');
});

test('reduced motion starts on Device, and a choice is applied and kept over a reload', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await openMenu(page);
  await openPicture(page);
  await expectChosen(page, 'Reduced motion', 'Device');
  await choice(page, 'Reduced motion', 'On').click();
  await expectChosen(page, 'Reduced motion', 'On');
  await expect(html(page)).toHaveAttribute('data-reduced-motion', 'on');
  await reload(page);
  await expect(html(page)).toHaveAttribute('data-reduced-motion', 'on');
  await openPicture(page);
  await expectChosen(page, 'Reduced motion', 'On');
  await expectChosen(page, 'Reduced motion', 'Device', false);
  expect(errors).toEqual([]);
});
