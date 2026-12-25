import { expect, test } from '@playwright/test';
import { passStartScreen } from './helpers/start-screen';
import { waitForMainMenu } from './helpers/main-menu';
import {
  watchAudio,
  audioState,
  musicPlaying,
  interruptAudio,
  finishWaking,
  meterNewSounds,
} from './helpers/audio';

test.describe.configure({ mode: 'parallel' });
test.use({ hasTouch: true });

test('the menu is silent until the first tap, wherever it lands, starts its music', async ({
  page,
}) => {
  await watchAudio(page, { gesturesOnly: true });
  await page.goto('/');
  await passStartScreen(page);
  await waitForMainMenu(page, { creatorGuide: 'keep' });
  expect(await musicPlaying(page)).toBe(false);
  await page.touchscreen.tap(4, page.viewportSize()!.height / 2);
  await expect.poll(() => musicPlaying(page)).toBe(true);
  expect(await audioState(page)).toMatchObject({ state: 'running', contexts: 1 });
});

test('after an interruption a tap wakes audio, late effects are dropped, new ones are heard', async ({
  page,
}) => {
  await watchAudio(page, { gesturesOnly: true });
  await page.goto('/');
  await passStartScreen(page, { tap: true });
  await waitForMainMenu(page);
  await page.getByRole('button', { name: 'Enemy sources', exact: true }).tap();
  await page
    .getByRole('dialog', { name: 'Enemy sources' })
    .getByRole('button', { name: 'PLAY', exact: true })
    .tap();
  const canvas = page.locator('.game-canvas canvas');
  await expect(canvas).toBeVisible();
  const bounds = (await page.locator('.game-canvas').boundingBox())!;
  const aim = { x: bounds.x + bounds.width * 0.8, y: bounds.y + bounds.height * 0.5 };

  await interruptAudio(page);
  const before = (await audioState(page)).effects;
  // The tap asks the context to wake, and it is not ready yet.
  await page.touchscreen.tap(aim.x, aim.y);
  await expect.poll(async () => (await audioState(page)).waking).toBe(true);
  await page.mouse.move(aim.x, aim.y);
  await page.mouse.down();
  await page.waitForTimeout(1000); // Several shots are due in this time.
  await page.mouse.up();
  expect((await audioState(page)).effects).toBe(before);

  await finishWaking(page);
  await expect.poll(async () => (await audioState(page)).state).toBe('running');
  await expect.poll(() => musicPlaying(page)).toBe(true);
  // Only sounds made from here on are measured: a shot of this press, on the game's own output.
  await meterNewSounds(page);
  expect((await audioState(page)).heard).toBe(0);
  await page.mouse.down();
  await expect.poll(async () => (await audioState(page)).heard).toBeGreaterThan(0);
  await page.mouse.up();
});
