import { expect, test, type Page } from '@playwright/test';
import { openGame, watchForPageErrors } from './helpers/journey/app';
import { startNewGame } from './helpers/journey/play';

/** Stands in for one gamepad with the standard mapping, which a headless browser does not have. */
const stubGamepad = (page: Page) =>
  page.addInitScript(() => {
    const pad = {
      id: 'stub',
      index: 0,
      connected: true,
      mapping: 'standard',
      axes: [0, 0, 0, 0],
      buttons: Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 })),
    };
    (window as unknown as { __pad: typeof pad }).__pad = pad;
    navigator.getGamepads = () => [pad as unknown as Gamepad];
  });

type PadWindow = { __pad: { axes: number[]; buttons: { pressed: boolean }[] } };
const sticks = (page: Page, ...axes: [number, number, number, number]) =>
  page.evaluate((axes) => {
    (window as unknown as PadWindow).__pad.axes.splice(0, 4, ...axes);
  }, axes);
/** `index` in the standard mapping: 7 right trigger, 8 back, 9 start. */
const button = (page: Page, index: number, pressed: boolean) =>
  page.evaluate(
    ([index, pressed]) => {
      (window as unknown as PadWindow).__pad.buttons[index as number]!.pressed = !!pressed;
    },
    [index, Number(pressed)],
  );

/** The running World, read from the props the game screen was given (the app has no debug hook). */
const world = (page: Page) =>
  page.evaluate(() => {
    type World = {
      stats: { shots: number };
      player: { velocity: { x: number; y: number }; rotation: number };
      mapMode: number;
    };
    type Fiber = { memoizedProps?: { world?: World }; return?: Fiber };
    const host = document.querySelector('.game-canvas')!;
    const key = Object.keys(host).find((name) => name.startsWith('__reactFiber$'))!;
    let fiber = (host as unknown as Record<string, Fiber | undefined>)[key];
    for (; fiber; fiber = fiber.return) {
      const found = fiber.memoizedProps?.world;
      if (found?.player)
        return {
          shots: found.stats.shots,
          velocity: { ...found.player.velocity },
          rotation: found.player.rotation,
          mapMode: found.mapMode,
        };
    }
    throw new Error('No World found.');
  });

test('a gamepad moves, aims, fires, changes the map and pauses the game', async ({ page }) => {
  test.setTimeout(90000);
  const errors = watchForPageErrors(page);
  await stubGamepad(page);
  await openGame(page);
  await startNewGame(page);
  // A stick resting a little off centre leaves the tank where it is.
  await sticks(page, 0.1, -0.1, 0.1, 0.1);
  await page.waitForTimeout(500);
  expect((await world(page)).velocity).toEqual({ x: 0, y: 0 });

  // Left stick right, right stick up, right trigger.
  await sticks(page, 1, 0, 0, -1);
  const { shots } = await world(page);
  await button(page, 7, true);
  await expect.poll(async () => (await world(page)).velocity.x).toBeGreaterThan(1);
  await expect.poll(async () => (await world(page)).shots).toBeGreaterThan(shots);
  const moving = await world(page);
  expect(moving.velocity.y).toBe(0);
  // The starter tank faces its aim: straight up.
  expect(moving.rotation).toBeCloseTo(-90, 5);
  await button(page, 7, false);
  await sticks(page, 0, 0, 0, 0);

  const { mapMode } = await world(page);
  await button(page, 8, true);
  await expect.poll(async () => (await world(page)).mapMode).not.toBe(mapMode);
  await button(page, 8, false);

  const paused = page.getByRole('dialog', { name: 'Paused', exact: true });
  await button(page, 9, true);
  await expect(paused).toBeVisible();
  await button(page, 9, false);
  expect(errors).toEqual([]);
});
