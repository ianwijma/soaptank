import { expect, test, type Page } from '@playwright/test';
import { dropPreview, readCreatorDesign } from './helpers/creator';
import { backToMainMenu, openGame, watchForPageErrors } from './helpers/journey/app';
import {
  leaveEditor,
  loadTankFromLibrary,
  openEditor,
  openMyTanks,
  placePart,
  saveTank,
} from './helpers/journey/editor';
import { waitForMainMenu } from './helpers/main-menu';

const parts = async (page: Page) => (await readCreatorDesign(page)).parts;
const undo = (page: Page) => page.getByRole('button', { name: 'Undo', exact: true });
/** `placePart` keeps count of its free spots from the editor's first opening; reopen resets it. */
const placePartAgain = async (page: Page) => {
  await page.getByRole('button', { name: 'Place Small Bubble', exact: true }).click();
  await dropPreview(page, 5, -10);
  await expect.poll(async () => (await parts(page)).length).toBeGreaterThan(0);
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
