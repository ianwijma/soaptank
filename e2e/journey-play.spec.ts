import { expect, test } from '@playwright/test';
import { openGame, reloadGame, watchForPageErrors } from './helpers/journey/app';
import {
  chooseUpgrade,
  continueWithSavedAvatars,
  expectPlayerTank,
  expectTankCanBeEdited,
  pauseGame,
  playUntilFieldCleared,
  playUntilNextField,
  playUntilUpgradeOffered,
  playerTankName,
  quitToMainMenu,
  resumeGame,
  startNewGame,
} from './helpers/journey/play';
import { chooseSetting, closeSettings, openSettings } from './helpers/journey/settings';

test('journey: play, pause, upgrade, clear a field, quit and continue', async ({ page }) => {
  // Playing to an upgrade and a cleared field takes a CI runner far longer than a desktop.
  test.slow();
  const errors = watchForPageErrors(page);
  await openGame(page);
  // Efficiency Mode runs the game at 90 frames per second and draws cheaply, which keeps the
  // journey short. The bot plays on a sped-up clock as well (see helpers/journey/pilot.ts).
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

  await quitToMainMenu(page);
  // Reloading drops the profile from memory, so continuing reads the saved progression.
  await reloadGame(page);
  await continueWithSavedAvatars(page);
  await expectPlayerTank(page, upgrade);
  expect(errors).toEqual([]);
});
