import { expect, test, type Page } from '@playwright/test';
import { dropPreview, readCreatorDesign } from './helpers/creator';
import { backToMainMenu, openGame, reloadGame, watchForPageErrors } from './helpers/journey/app';
import {
  leaveEditor,
  loadTankFromLibrary,
  openEditor,
  openMyTanks,
  placePart,
  saveTank,
} from './helpers/journey/legacy-editor';
import { waitForMainMenu } from './helpers/main-menu';

const parts = async (page: Page) => (await readCreatorDesign(page)).parts;
const undo = (page: Page) => page.getByRole('button', { name: 'Undo', exact: true });
/** `placePart` keeps count of its free spots from the editor's first opening; reopen resets it. */
const placePartAgain = async (page: Page) => {
  await page.getByRole('button', { name: 'Place Small Bubble', exact: true }).click();
  await dropPreview(page, 5, -10);
  await expect.poll(async () => (await parts(page)).length).toBeGreaterThan(0);
};
/** Reload the editor's own address: Play on the start screen comes back to the editor. */
const reloadIntoEditor = async (page: Page) => {
  await page.reload();
  await page.getByRole('button', { name: 'Play' }).click();
  await expect(page.locator('.creator')).toBeVisible();
};
const leaveToMenu = async (page: Page) => {
  await leaveEditor(page);
  await waitForMainMenu(page);
};

test('leaving the editor and coming back keeps the build and its undo history', async ({
  page,
}) => {
  const errors = watchForPageErrors(page);
  await openGame(page);
  await openEditor(page);
  await placePart(page, 'Small Bubble');
  const one = await parts(page);
  await placePart(page, 'Small Bubble');
  const two = await parts(page);

  await leaveToMenu(page);
  await openEditor(page);
  expect(await parts(page)).toEqual(two);

  await undo(page).click();
  expect(await parts(page)).toEqual(one);
  await leaveToMenu(page);
  await openEditor(page);
  expect(await parts(page)).toEqual(one);
  await undo(page).click();
  expect(await parts(page)).toEqual([]);
  await expect(undo(page)).toBeDisabled();

  // The tank picker's back gives a new tank, and the session holds what the editor shows.
  await placePartAgain(page);
  await page.getByRole('button', { name: 'Load a Tank...', exact: true }).click();
  await expect(page.locator('.tank-viewer')).toBeVisible();
  await page.goBack();
  await expect(page.locator('.creator')).toBeVisible();
  expect(await parts(page)).toEqual([]);
  await leaveToMenu(page);
  await openEditor(page);
  expect(await parts(page)).toEqual([]);
  expect(errors).toEqual([]);
});

test('saving ends the draft, and a library tank keeps a draft of its own', async ({ page }) => {
  const errors = watchForPageErrors(page);
  await openGame(page);
  await openEditor(page);
  await placePart(page, 'Small Bubble');
  const saved = await saveTank(page, 'Session Minnow');

  // Nothing was left unsaved: the menu's creator starts a new tank.
  await openEditor(page);
  expect(await parts(page)).toEqual([]);
  await expect(undo(page)).toBeDisabled();
  await placePart(page, 'Medium Bubble');
  const unsaved = await parts(page);
  await leaveToMenu(page);

  await openMyTanks(page);
  await loadTankFromLibrary(page, saved.name);
  expect(await parts(page)).toEqual(saved.parts);
  await undo(page).click();
  expect(await parts(page)).toEqual([]);
  await leaveEditor(page);
  await loadTankFromLibrary(page, saved.name);
  expect(await parts(page)).toEqual([]);
  await leaveEditor(page);

  // The new tank's draft was not touched by the library tank's.
  await backToMainMenu(page);
  await openEditor(page);
  expect(await parts(page)).toEqual(unsaved);
  expect(errors).toEqual([]);
});

test('a reload keeps the unsaved build and its undo history', async ({ page }) => {
  const errors = watchForPageErrors(page);
  await openGame(page);
  await openEditor(page);
  await placePart(page, 'Small Bubble');
  const one = await parts(page);
  await placePart(page, 'Small Bubble');
  const two = await parts(page);
  // Nothing was saved to the library; the work is only a draft. The address is the editor's, so
  // Play comes back to it.
  await reloadIntoEditor(page);
  expect(await parts(page)).toEqual(two);
  await undo(page).click();
  expect(await parts(page)).toEqual(one);
  // An undone state is a draft too, not the same as no draft: it is not empty.
  await reloadIntoEditor(page);
  expect(await parts(page)).toEqual(one);
  await undo(page).click();
  expect(await parts(page)).toEqual([]);
  await expect(undo(page)).toBeDisabled();

  // The state undone to the start is a draft too.
  await reloadIntoEditor(page);
  expect(await parts(page)).toEqual([]);
  await placePartAgain(page);
  const again = await parts(page);
  await leaveToMenu(page);
  await reloadGame(page);
  await openEditor(page);
  expect(await parts(page)).toEqual(again);
  await expect(undo(page)).toBeEnabled();

  // Saving ends the draft: after a reload the menu's editor starts a new tank.
  await saveTank(page, 'Reload Minnow');
  await reloadGame(page);
  await openEditor(page);
  expect(await parts(page)).toEqual([]);
  await expect(undo(page)).toBeDisabled();
  expect(errors).toEqual([]);
});

test('a reload keeps the draft of a library tank', async ({ page }) => {
  const errors = watchForPageErrors(page);
  await openGame(page);
  await openEditor(page);
  await placePart(page, 'Small Bubble');
  const saved = await saveTank(page, 'Reload Pike');
  await openMyTanks(page);
  await loadTankFromLibrary(page, saved.name);
  await placePartAgain(page);
  const drafted = await parts(page);
  expect(drafted.length).toBeGreaterThan(saved.parts.length);

  await leaveEditor(page);
  await backToMainMenu(page);
  await reloadGame(page);
  await openMyTanks(page);
  await loadTankFromLibrary(page, saved.name);
  expect(await parts(page)).toEqual(drafted);
  await undo(page).click();
  expect(await parts(page)).toEqual(saved.parts);
  expect(errors).toEqual([]);
});
