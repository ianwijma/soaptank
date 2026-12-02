import { expect, test, type Page } from '@playwright/test';
import { openGame } from './helpers/journey/app';
import { leaveEditor, openEditor, openMyTanks } from './helpers/journey/editor';
import { dismissCreatorGuide, waitForMainMenu } from './helpers/main-menu';

// The game frame loads once; moving between areas only changes the address (docs/v2-plan.md,
// section 4, "One app frame"). A marker on `window` does not survive a page load.
const markPage = (page: Page) => page.evaluate(() => ((window as any).frameMarker = 'same frame'));
const marker = (page: Page) => page.evaluate(() => (window as any).frameMarker);
const path = (page: Page) => new URL(page.url()).pathname;

async function pressPlay(page: Page) {
  await expect(page.getByRole('heading', { name: 'Build a tank out of bubbles.' })).toBeVisible();
  await page.getByRole('button', { name: 'Play' }).click();
}

test('the editor has its own address and Back returns to the menu without a reload', async ({
  page,
}) => {
  await openGame(page);
  expect(path(page)).toBe('/');
  await markPage(page);
  await openEditor(page);
  expect(path(page)).toBe('/editor');
  expect(await marker(page)).toBe('same frame');
  await page.goBack();
  await waitForMainMenu(page);
  expect(path(page)).toBe('/');
  await expect(page.locator('.creator')).toHaveCount(0);
  expect(await marker(page)).toBe('same frame');
  await page.goForward();
  await expect(page.locator('.creator')).toBeVisible();
  expect(path(page)).toBe('/editor');
  expect(await marker(page)).toBe('same frame');
});

test('My tanks has its own address and Back returns to the menu without a reload', async ({
  page,
}) => {
  await openGame(page);
  await markPage(page);
  await openMyTanks(page);
  expect(path(page)).toBe('/library');
  expect(await marker(page)).toBe('same frame');
  await page.goBack();
  await waitForMainMenu(page);
  expect(path(page)).toBe('/');
  expect(await marker(page)).toBe('same frame');
  await page.goForward();
  await expect(page.getByRole('heading', { name: 'MY TANKS' })).toBeVisible();
  expect(path(page)).toBe('/library');
  expect(await marker(page)).toBe('same frame');
});

test('the My tanks button leaves for the menu and the address follows', async ({ page }) => {
  await openGame(page);
  await openMyTanks(page);
  await page.getByRole('button', { name: 'Back to main menu' }).click();
  await waitForMainMenu(page);
  expect(path(page)).toBe('/');
});

test('loading /editor shows the start screen, then a new tank in the editor', async ({ page }) => {
  await page.goto('/editor');
  await pressPlay(page);
  await expect(page.locator('.creator')).toBeVisible();
  expect(path(page)).toBe('/editor');
  // Leaving a directly loaded editor goes to the menu.
  await dismissCreatorGuide(page);
  await leaveEditor(page);
  await waitForMainMenu(page);
  expect(path(page)).toBe('/');
});

test('loading /library shows the start screen, then My tanks', async ({ page }) => {
  await page.goto('/library');
  await pressPlay(page);
  await expect(page.getByRole('heading', { name: 'MY TANKS' })).toBeVisible();
  expect(path(page)).toBe('/library');
  await page.getByRole('button', { name: 'Back to main menu' }).click();
  await waitForMainMenu(page);
  expect(path(page)).toBe('/');
});

test('the header link moves to the menu without a reload', async ({ page }) => {
  await openGame(page);
  await markPage(page);
  await openMyTanks(page);
  await page.getByRole('link', { name: 'Soap Tank home' }).click();
  await waitForMainMenu(page);
  expect(path(page)).toBe('/');
  expect(await marker(page)).toBe('same frame');
  await openEditor(page);
  await page.getByRole('link', { name: 'Soap Tank home' }).click();
  await waitForMainMenu(page);
  expect(path(page)).toBe('/');
  expect(await marker(page)).toBe('same frame');
});

test('the header link keeps its address for a new tab', async ({ page }) => {
  await page.goto('/library');
  await expect(page.getByRole('link', { name: 'Soap Tank home' })).toHaveAttribute('href', '/');
});
