import { expect, test } from '@playwright/test';
import { backToMainMenu, openGame, reloadGame, watchForPageErrors } from './helpers/journey/app';
import {
  expectEditorHolds,
  expectTankInLibrary,
  leaveEditor,
  loadTankFromLibrary,
  openEditor,
  openMyTanks,
  placePart,
  saveTank,
} from './helpers/journey/editor';

test('journey: build a tank in the editor, save it and load it', async ({ page }) => {
  const errors = watchForPageErrors(page);
  await openGame(page);
  await openEditor(page);
  await placePart(page, 'Small Bubble');
  await placePart(page, 'Small Bubble');
  const tank = await saveTank(page, 'Journey Minnow');

  await openMyTanks(page);
  await expectTankInLibrary(page, tank.name);
  await backToMainMenu(page);

  await reloadGame(page);
  await openMyTanks(page);
  await expectTankInLibrary(page, tank.name);
  await loadTankFromLibrary(page, tank.name);
  await expectEditorHolds(page, tank);
  await leaveEditor(page);
  await expectTankInLibrary(page, tank.name);
  await backToMainMenu(page);
  expect(errors).toEqual([]);
});
