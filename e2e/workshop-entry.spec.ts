import { expect, test, type Page } from '@playwright/test';
import { passStartScreen } from './helpers/start-screen';
import { waitForMainMenu } from './helpers/main-menu';
import { fakeCards, fakeWorkshop } from './helpers/workshop-fake';

// The ways into the workshop from the game (step 9, decision 150): a Workshop button in the main
// menu and a Browse workshop button in My tanks. The API is a stand-in (`helpers/workshop-fake.ts`).
// Each test is its own group, so CI's slices can cut here.
test.describe.configure({ mode: 'parallel' });

const CARDS = fakeCards(12);
const path = (page: Page) => new URL(page.url()).pathname;

async function toMenu(page: Page) {
  await page.goto('/');
  await passStartScreen(page);
  await waitForMainMenu(page);
}

test('the menu’s Workshop button opens the workshop, and Back leads to the menu', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await fakeWorkshop(page, CARDS);
  await toMenu(page);
  await page.getByRole('button', { name: 'Workshop', exact: true }).click();
  await expect(page.getByTestId('workshop-screen')).toBeVisible();
  await expect(page.getByTestId('workshop-card').first()).toBeVisible();
  expect(path(page)).toBe('/workshop');
  await page.getByRole('button', { name: 'Menu', exact: true }).click();
  await waitForMainMenu(page);
  await expect(page.getByTestId('workshop-screen')).toHaveCount(0);
  expect(path(page)).toBe('/');
  expect(errors).toEqual([]);
});

test('My tanks has a Browse workshop button, and Back leads to My tanks', async ({ page }) => {
  await fakeWorkshop(page, CARDS);
  await toMenu(page);
  await page.getByRole('button', { name: 'My tanks' }).click();
  await page.getByRole('button', { name: 'Browse workshop' }).click();
  await expect(page.getByTestId('workshop-screen')).toBeVisible();
  await expect(page.getByTestId('workshop-card').first()).toBeVisible();
  expect(path(page)).toBe('/workshop');
  await page.getByRole('button', { name: 'My tanks', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'MY TANKS' })).toBeVisible();
  await expect(page.getByTestId('workshop-screen')).toHaveCount(0);
  expect(path(page)).toBe('/library');
});

test('the browser’s Back from the workshop returns to where it was opened', async ({ page }) => {
  await fakeWorkshop(page, CARDS);
  await toMenu(page);
  await page.getByRole('button', { name: 'My tanks' }).click();
  await page.getByRole('button', { name: 'Browse workshop' }).click();
  await expect(page.getByTestId('workshop-card').first()).toBeVisible();
  await page.goBack();
  await expect(page.getByRole('heading', { name: 'MY TANKS' })).toBeVisible();
  await page.goBack();
  await waitForMainMenu(page);
  expect(path(page)).toBe('/');
});

test('after the browser’s Back and Forward the workshop’s Back button leads to where that step came from', async ({
  page,
}) => {
  await fakeWorkshop(page, CARDS);
  await toMenu(page);
  // First visit from the menu, second from My tanks.
  await page.getByRole('button', { name: 'Workshop', exact: true }).click();
  await expect(page.getByTestId('workshop-card').first()).toBeVisible();
  await page.getByRole('button', { name: 'Menu', exact: true }).click();
  await waitForMainMenu(page);
  await page.getByRole('button', { name: 'My tanks' }).click();
  await page.getByRole('button', { name: 'Browse workshop' }).click();
  await expect(page.getByRole('button', { name: 'My tanks', exact: true })).toBeVisible();
  // Back to the first visit: its Back button says Menu, not My tanks.
  await page.goBack();
  await expect(page.getByRole('heading', { name: 'MY TANKS' })).toBeVisible();
  await page.goBack();
  await waitForMainMenu(page);
  await page.goBack();
  await expect(page.getByTestId('workshop-screen')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Menu', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'My tanks', exact: true })).toHaveCount(0);
  // Forward to the second visit: its Back button says My tanks again.
  await page.goForward();
  await waitForMainMenu(page);
  await page.goForward();
  await expect(page.getByRole('heading', { name: 'MY TANKS' })).toBeVisible();
  await page.goForward();
  await expect(page.getByTestId('workshop-screen')).toBeVisible();
  await expect(page.getByRole('button', { name: 'My tanks', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Menu', exact: true })).toHaveCount(0);
});

test('the workshop being unreachable leaves the menu and My tanks as they are', async ({
  page,
}) => {
  const fake = await fakeWorkshop(page, CARDS);
  fake.reachable(false);
  await toMenu(page);
  // Nothing asks the workshop until it is opened.
  expect(fake.calls).toEqual([]);
  await page.getByRole('button', { name: 'Workshop', exact: true }).click();
  await expect(page.getByTestId('workshop-failed')).toBeVisible();
  await page.getByRole('button', { name: 'Menu', exact: true }).click();
  await waitForMainMenu(page);
});
