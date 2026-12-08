import { expect, test, type Page } from '@playwright/test';
import { backToMainMenu, openGame, reloadGame, watchForPageErrors } from './helpers/journey/app';
import {
  leaveEditor,
  loadTankFromLibrary,
  openEditor,
  openMyTanks,
  placePart,
  placePartAt,
  readEditorParts,
  saveTank,
  waitForEditorView,
} from './helpers/journey/editor';
import { waitForMainMenu } from './helpers/main-menu';

// The editor session (docs/v2-plan.md, E2 and E3) in the new editor: what a build keeps when the
// editor is left or the page is reloaded. The old creator's test that its "Load a Tank..." picker
// gives back a new tank was retired with the picker (decision 45); the rest moved here.
const parts = (page: Page) => readEditorParts(page);
const undo = (page: Page) => page.getByRole('button', { name: 'Undo', exact: true });
/** A part on the spot `placePart` starts with, for an editor that was not freshly opened. */
const placePartAgain = (page: Page) => placePartAt(page, 'Small Bubble', 5, -10);
/** Reload the editor's own address: Play on the start screen comes back to the editor. */
const reloadIntoEditor = async (page: Page) => {
  await page.reload();
  await page.getByRole('button', { name: 'Play' }).click();
  await expect(page.locator('.editor-screen')).toBeVisible();
  await waitForEditorView(page);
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

  // After an undo to nothing, a new part is the session: it is what comes back (the old creator's
  // "Load a Tank..." picker step that stood here is gone, decision 45).
  await placePartAgain(page);
  const again = await parts(page);
  await leaveToMenu(page);
  await openEditor(page);
  expect(await parts(page)).toEqual(again);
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

test('the role boxes ticked are kept with the draft, on leaving and on a reload', async ({
  page,
}) => {
  const errors = watchForPageErrors(page);
  await openGame(page);
  await openEditor(page);
  await placePart(page, 'Small Bubble');
  const boxes = page.getByTestId('editor-roles');
  const asEnemy = boxes.getByRole('checkbox', { name: 'as an enemy' });
  const byPlayer = boxes.getByRole('checkbox', { name: 'by the player' });
  // A new tank is an enemy: tick the player's box too, and both are kept on leaving.
  await expect(asEnemy).toBeChecked();
  await expect(byPlayer).not.toBeChecked();
  await byPlayer.check();
  await expect(byPlayer).toBeChecked();
  await leaveToMenu(page);
  await openEditor(page);
  await expect(asEnemy).toBeChecked();
  await expect(byPlayer).toBeChecked();
  // The other way: the player only, kept over a reload.
  await asEnemy.uncheck();
  await expect(asEnemy).not.toBeChecked();
  await expect(byPlayer).toBeChecked();
  await reloadIntoEditor(page);
  await expect(asEnemy).not.toBeChecked();
  await expect(byPlayer).toBeChecked();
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
