import { expect, test, type Page } from '@playwright/test';
import { openGame, watchForPageErrors } from './helpers/journey/app';
import { startNewGame } from './helpers/journey/play';
import { AIM_ASSIST_CONE_DEGREES } from '../src/game/services/aim-assist';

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

/** Whether the run is in a field it has arrived in, with enemies. */
const amongEnemies = (page: Page) =>
  page.evaluate(() => {
    type World = { transit: unknown; currentWrapper: { enemies: { dead: boolean }[] } };
    type Fiber = { memoizedProps?: { world?: World }; return?: Fiber };
    const host = document.querySelector('.game-canvas')!;
    const key = Object.keys(host).find((name) => name.startsWith('__reactFiber$'))!;
    let fiber = (host as unknown as Record<string, Fiber | undefined>)[key];
    for (; fiber; fiber = fiber.return) {
      const world = fiber.memoizedProps?.world;
      if (world?.currentWrapper)
        return !world.transit && world.currentWrapper.enemies.some((enemy) => !enemy.dead);
    }
    return false;
  });

/**
 * Holds the right stick 8 degrees beside the nearest enemy, a few frames at a time, until the
 * starter tank, which faces its aim, faces as asked with an enemy in the cone: turned part of the
 * way to it with aim assist, exactly where the stick points without. All inside the page, so that
 * a slow machine does not let the enemy move far between looking and aiming. Gives 'seen', or the
 * last reading.
 */
const aimBeside = (page: Page, assisted: boolean) =>
  page.evaluate(
    async ({ assisted, cone }) => {
      type Place = { x: number; y: number };
      type World = {
        player: Place & { rotation: number };
        currentWrapper: { enemies: (Place & { dead: boolean })[] };
      };
      type Fiber = { memoizedProps?: { world?: World }; return?: Fiber };
      const find = () => {
        const host = document.querySelector('.game-canvas')!;
        const key = Object.keys(host).find((name) => name.startsWith('__reactFiber$'))!;
        let fiber = (host as unknown as Record<string, Fiber | undefined>)[key];
        for (; fiber; fiber = fiber.return)
          if (fiber.memoizedProps?.world?.player) return fiber.memoizedProps.world;
        throw new Error('No World found.');
      };
      /** Directions from the tank to the living enemies in degrees, nearest first. */
      const bearings = () => {
        const { player, currentWrapper } = find();
        return currentWrapper.enemies
          .filter((enemy) => !enemy.dead)
          .map((enemy) => ({ x: enemy.x - player.x, y: enemy.y - player.y }))
          .sort((a, b) => Math.hypot(a.x, a.y) - Math.hypot(b.x, b.y))
          .map(({ x, y }) => (Math.atan2(y, x) * 180) / Math.PI);
      };
      const turn = (from: number, to: number) => ((((to - from) % 360) + 540) % 360) - 180;
      const { __pad } = window as unknown as { __pad: { axes: number[] } };
      let last = 'no enemy';
      for (const deadline = Date.now() + 30000; Date.now() < deadline;) {
        const nearest = bearings()[0],
          stick = (nearest ?? 0) + 8;
        __pad.axes[2] = Math.cos((stick * Math.PI) / 180);
        __pad.axes[3] = Math.sin((stick * Math.PI) / 180);
        for (let frame = 0; frame < 4; frame++) await new Promise(requestAnimationFrame);
        const inCone = bearings().find((degrees) => Math.abs(turn(stick, degrees)) <= cone);
        if (inCone === undefined) continue;
        const bent = turn(stick, find().player.rotation),
          off = turn(stick, inCone),
          toward = bent * Math.sign(off);
        const asAsked = assisted ? toward > 1 && toward < Math.abs(off) - 1 : Math.abs(bent) < 0.01;
        if (Math.abs(off) > 4 && asAsked) return 'seen';
        last = `bent ${bent.toFixed(2)}, enemy ${off.toFixed(2)}`;
      }
      return last;
    },
    { assisted, cone: AIM_ASSIST_CONE_DEGREES },
  );

test("a gamepad's aim bends toward an enemy, and not with aim assist off", async ({ page }) => {
  test.setTimeout(120000);
  const errors = watchForPageErrors(page);
  await stubGamepad(page);
  await openGame(page);
  // Right, into the next field, which holds enemies. Held from before the run is there, so that
  // the frames of the start-up see the push first: it steers all the same.
  await sticks(page, 1, 0, 0, 0);
  await startNewGame(page);
  await expect(page.locator('#map-description')).toContainText('Position (1, 0)', {
    timeout: 30000,
  });
  await expect.poll(() => amongEnemies(page)).toBe(true);
  await sticks(page, 0, 0, 0, 0);

  // Turned toward the enemy, but not all the way. The enemy moves, so the exact angle is left to
  // the unit tests.
  expect(await aimBeside(page, true)).toBe('seen');

  await sticks(page, 0, 0, 0, 0);
  await button(page, 9, true);
  const paused = page.getByRole('dialog', { name: 'Paused', exact: true });
  await expect(paused).toBeVisible();
  await button(page, 9, false);
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  const settings = page.getByRole('dialog', { name: 'Settings', exact: true });
  await settings.getByRole('button', { name: 'HotKey Options' }).click();
  const assist = settings.getByRole('switch', { name: 'Aim assist' });
  await expect(assist).toBeChecked();
  await assist.click();
  await expect(assist).not.toBeChecked();
  await settings.getByRole('button', { name: 'Back to settings' }).click();
  await settings.getByRole('button', { name: 'DONE' }).click();
  await page.getByRole('button', { name: 'PLAY', exact: true }).click();
  await expect(paused).toHaveCount(0);
  expect(await aimBeside(page, false)).toBe('seen');
  expect(errors).toEqual([]);
});

test('a pad button is rebound on the settings screen, a held one refused, and used', async ({
  page,
}) => {
  test.setTimeout(90000);
  const errors = watchForPageErrors(page);
  await stubGamepad(page);
  await openGame(page);
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Settings', exact: true });
  await dialog.getByRole('button', { name: 'HotKey Options' }).click();
  const box = (action: string) =>
      dialog.getByRole('button', { name: `Change ${action} gamepad button` }),
    // The screen looks once a frame: waiting frames, not milliseconds, so that a slow page
    // still sees the button go down and come up again.
    frames = () =>
      page.evaluate(async () => {
        for (let i = 0; i < 3; i++) await new Promise(requestAnimationFrame);
      }),
    press = async (index: number) => {
      await frames();
      await button(page, index, true);
      await frames();
      await button(page, index, false);
      await frames();
    };
  await expect(box('fire')).toContainText('RT');
  await box('fire').click();
  await press(0);
  await expect(box('fire')).toHaveText('A');
  // Another action's button is refused, and that action keeps it.
  await box('map').click();
  await press(0);
  await expect(dialog.getByRole('alert')).toHaveText('A stays with Fire. Pick another for Map.');
  await expect(box('map')).toHaveText('BACK');
  // Escape stops the listening: a button pressed afterwards binds nothing.
  await page.keyboard.press('Escape');
  await expect(box('map')).toHaveAttribute('aria-pressed', 'false');
  await press(3);
  await expect(box('map')).toHaveText('BACK');

  await dialog.getByRole('button', { name: 'Back to settings' }).click();
  await dialog.getByRole('button', { name: 'DONE' }).click();
  const saved = await page.evaluate(
    () => JSON.parse(localStorage.getItem('soaptank.profile.v1')!).settings,
  );
  expect([saved.g7, saved.g9]).toEqual(['Pad0', 'Pad8']);

  await startNewGame(page);
  const { shots } = await world(page);
  // The right trigger fires no longer; the new button does.
  await button(page, 7, true);
  await page.waitForTimeout(500);
  expect((await world(page)).shots).toBe(shots);
  await button(page, 7, false);
  await button(page, 0, true);
  await expect.poll(async () => (await world(page)).shots).toBeGreaterThan(shots);
  expect(errors).toEqual([]);
});

test('a gamepad moves, aims, fires, changes the map, pauses and resumes', async ({ page }) => {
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

  // Start opens the pause menu and closes it again.
  const paused = page.getByRole('dialog', { name: 'Paused', exact: true }),
    // Held for frames, not milliseconds: a slow page (the new look's frames cost more on CI) still
    // has to see the button down and then up again, or the press is lost.
    frames = () =>
      page.evaluate(async () => {
        for (let i = 0; i < 6; i++) await new Promise(requestAnimationFrame);
      }),
    start = async () => {
      await button(page, 9, true);
      await frames();
      await button(page, 9, false);
      await frames();
    };
  await start();
  await expect(paused).toBeVisible();
  await start();
  await expect(paused).toHaveCount(0);

  // It closes nothing else: with the settings in front it does nothing.
  await start();
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  const settings = page.getByRole('dialog', { name: 'Settings', exact: true });
  await expect(settings).toBeVisible();
  await start();
  await page.waitForTimeout(1500);
  await expect(settings).toBeVisible();
  expect(errors).toEqual([]);
});
