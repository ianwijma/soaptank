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

/** Directions from the tank in degrees, nearest first, and where the starter tank faces. */
const bearings = (page: Page) =>
  page.evaluate(() => {
    type Place = { x: number; y: number };
    type World = {
      player: Place & { rotation: number };
      currentWrapper: { enemies: (Place & { dead: boolean })[] };
      transit: unknown;
    };
    type Fiber = { memoizedProps?: { world?: World }; return?: Fiber };
    const host = document.querySelector('.game-canvas')!;
    const key = Object.keys(host).find((name) => name.startsWith('__reactFiber$'))!;
    let fiber = (host as unknown as Record<string, Fiber | undefined>)[key];
    for (; fiber; fiber = fiber.return) {
      const found = fiber.memoizedProps?.world;
      if (found?.player) {
        const { x, y, rotation } = found.player;
        return {
          rotation,
          arrived: !found.transit,
          enemies: found.currentWrapper.enemies
            .filter((enemy) => !enemy.dead)
            .map((enemy) => ({
              distance: Math.hypot(enemy.x - x, enemy.y - y),
              degrees: (Math.atan2(enemy.y - y, enemy.x - x) * 180) / Math.PI,
            }))
            .sort((a, b) => a.distance - b.distance),
        };
      }
    }
    throw new Error('No World found.');
  });

const turn = (from: number, to: number) => ((((to - from) % 360) + 540) % 360) - 180;

/** The right stick pushed 8 degrees beside the nearest enemy; what the tank then faces. */
async function aimBeside(page: Page) {
  const nearest = (await bearings(page)).enemies[0]!;
  const stick = nearest.degrees + 8,
    radians = (stick * Math.PI) / 180;
  await sticks(page, 0, 0, Math.cos(radians), Math.sin(radians));
  await page.waitForTimeout(100);
  const { rotation, enemies } = await bearings(page);
  const inCone = enemies.find(
    (enemy) => Math.abs(turn(stick, enemy.degrees)) <= AIM_ASSIST_CONE_DEGREES,
  );
  return {
    /** How far the tank faces from where the stick points. */
    bent: turn(stick, rotation),
    /** How far the nearest enemy in the cone is from where the stick points. */
    off: inCone ? turn(stick, inCone.degrees) : 0,
  };
}

test("a gamepad's aim bends toward an enemy, and not with aim assist off", async ({ page }) => {
  test.setTimeout(120000);
  const errors = watchForPageErrors(page);
  await stubGamepad(page);
  await openGame(page);
  await startNewGame(page);
  // Right, into the next field, which holds enemies.
  await sticks(page, 1, 0, 0, 0);
  await expect(page.locator('#map-description')).toContainText('Position (1, 0)', {
    timeout: 30000,
  });
  await expect
    .poll(async () => {
      const { arrived, enemies } = await bearings(page);
      return arrived && enemies.length > 0;
    })
    .toBe(true);
  await sticks(page, 0, 0, 0, 0);

  // The tank faces between the stick and the enemy: turned its way, but not all the way. The
  // enemy moves, so the exact angle is left to the unit tests.
  await expect
    .poll(async () => {
      const { bent, off } = await aimBeside(page),
        toward = bent * Math.sign(off);
      return Math.abs(off) > 4 && toward > 1 && toward < Math.abs(off) - 1;
    })
    .toBe(true);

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
  await expect
    .poll(async () => {
      const { bent } = await aimBeside(page);
      return Math.abs(bent) < 0.01;
    })
    .toBe(true);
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
    start = async () => {
      await button(page, 9, true);
      // Held long enough to be read by a step.
      await page.waitForTimeout(200);
      await button(page, 9, false);
      await page.waitForTimeout(200);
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
