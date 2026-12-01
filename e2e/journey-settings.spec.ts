import { expect, test } from '@playwright/test';
import { openGame, reloadGame, watchForPageErrors } from './helpers/journey/app';
import { expectKeyDrivesTank, startNewGame } from './helpers/journey/play';
import {
  chooseSetting,
  closeKeyBindings,
  closeSettings,
  expectSetting,
  keyBindingsShown,
  openKeyBindings,
  openSettings,
  rebindKey,
} from './helpers/journey/settings';

test('journey: change settings and key bindings, reload and find them kept', async ({ page }) => {
  const errors = watchForPageErrors(page);
  await openGame(page);
  await openSettings(page);
  await chooseSetting(page, 'Quality', 'Low');
  await chooseSetting(page, 'Music', 'Off');
  await chooseSetting(page, 'Sound effects', 'Off');
  await chooseSetting(page, 'Screen Shake', 'Off');
  await openKeyBindings(page);
  await rebindKey(page, 'move right', 'KeyL');
  expect(await keyBindingsShown(page)).toContain('L');
  await closeKeyBindings(page);
  await closeSettings(page);

  await reloadGame(page);
  await openSettings(page);
  await expectSetting(page, 'Quality', 'Low');
  await expectSetting(page, 'Music', 'Off');
  await expectSetting(page, 'Sound effects', 'Off');
  await expectSetting(page, 'Screen Shake', 'Off');
  await openKeyBindings(page);
  expect(await keyBindingsShown(page)).toContain('L');
  expect(await keyBindingsShown(page)).not.toContain('D');
  await closeKeyBindings(page);
  await closeSettings(page);

  await startNewGame(page);
  await expectKeyDrivesTank(page, 'KeyL', 'right');
  expect(errors).toEqual([]);
});
