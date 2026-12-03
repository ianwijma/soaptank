import { expect, test } from '@playwright/test';
import { openGame, reloadGame, watchForPageErrors } from './helpers/journey/app';
import { expectKeyDrivesTank, startNewGame } from './helpers/journey/play';
import { stageScale } from './helpers/stage-scale';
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
  await chooseSetting(page, 'Music', 'Off');
  await chooseSetting(page, 'Sound effects', 'Off');
  await chooseSetting(page, 'Screen Shake', 'Off');
  // Nothing chosen yet: the desktop's default. A choice rescales the stage at once.
  const drawSize = page.getByRole('slider', { name: 'Draw size' });
  await expect(drawSize).toHaveValue('2');
  await expect.poll(() => stageScale(page)).toBeCloseTo(2, 5);
  await drawSize.focus();
  await page.keyboard.press('ArrowLeft');
  await expect(drawSize).toHaveAttribute('aria-valuetext', '1.75×');
  await expect.poll(() => stageScale(page)).toBeCloseTo(1.75, 5);
  await drawSize.fill('1.25');
  await expect.poll(() => stageScale(page)).toBeCloseTo(1.25, 5);
  await openKeyBindings(page);
  await rebindKey(page, 'move right', 'KeyL');
  expect(await keyBindingsShown(page)).toContain('L');
  await closeKeyBindings(page);
  await closeSettings(page);

  await reloadGame(page);
  await expect.poll(() => stageScale(page)).toBeCloseTo(1.25, 5);
  await openSettings(page);
  await expect(page.getByRole('slider', { name: 'Draw size' })).toHaveValue('1.25');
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
