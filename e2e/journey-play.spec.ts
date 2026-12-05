import { expect, test } from '@playwright/test';
import { openGame, reloadGame, watchForPageErrors } from './helpers/journey/app';
import {
  chooseUpgrade,
  continueSavedRun,
  expectPlayerTank,
  expectTankCanBeEdited,
  pauseGame,
  playerFieldPosition,
  playUntilFieldCleared,
  playUntilNextField,
  playUntilUpgradeOffered,
  playerTankName,
  quitToMainMenu,
  replaceRunKeepingAvatars,
  resumeGame,
  startNewGame,
} from './helpers/journey/play';
import { chooseSetting, closeSettings, openSettings } from './helpers/journey/settings';

test('journey: play, pause, upgrade, clear a field, quit and continue', async ({ page }) => {
  // Playing to an upgrade and a cleared field takes a CI runner far longer than a desktop.
  test.slow();
  const errors = watchForPageErrors(page);
  await openGame(page);
  // Efficiency Mode draws cheaply, which helps a slow runner. The bot plays on a sped-up clock,
  // which keeps the journey short (see helpers/journey/pilot.ts).
  await openSettings(page);
  await chooseSetting(page, 'Efficiency Mode (Slow Computers)', 'On');
  await closeSettings(page);

  await startNewGame(page);
  const starter = await playerTankName(page);
  await playUntilNextField(page);
  await pauseGame(page);
  await resumeGame(page);

  await playUntilUpgradeOffered(page);
  const upgrade = await chooseUpgrade(page);
  expect(upgrade).not.toBe(starter);
  await expectPlayerTank(page, upgrade);

  await playUntilFieldCleared(page);
  await expectTankCanBeEdited(page);

  const position = await playerFieldPosition(page);
  await quitToMainMenu(page);
  // Reloading drops everything from memory, so Continue reads the saved run.
  await reloadGame(page);
  await continueSavedRun(page);
  await expectPlayerTank(page, upgrade);
  expect(await playerFieldPosition(page)).toBe(position);
  await quitToMainMenu(page);
  // A new game over it can still start from the saved progression.
  await replaceRunKeepingAvatars(page);
  await expectPlayerTank(page, upgrade);
  expect(await playerFieldPosition(page)).toBe('Position (0, 0)');
  expect(errors).toEqual([]);
});
