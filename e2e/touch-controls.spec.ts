import { expect, test, type CDPSession, type Locator, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { TankDesign } from '../src/game/core/types';
import { watchForPageErrors } from './helpers/journey/app';
import { waitForMainMenu } from './helpers/main-menu';
import { beginRun, boxOf, withWorld } from './helpers/wide-window';

const STARTER: TankDesign = JSON.parse(readFileSync(resolve('src/game/data/tanks.json'), 'utf8'))
  .avatar_defaults[0];
/** The starter with a secondary weapon, a shield. */
const SHIELDED: TankDesign = {
  ...STARTER,
  parts: [...STARTER.parts, { ...STARTER.parts[1]!, key: 'shield', type: 3010, x: 0, y: 0 }],
};

// Touch twin sticks (docs/v2-plan.md, section 6, workstream B, "Touch") on an emulated phone.

// Each test is its own group, so CI's slices (cut by group) can cut inside this file.
test.describe.configure({ mode: 'parallel' });

const PHONE = { width: 844, height: 390 };
test.use({ viewport: PHONE, screen: PHONE, isMobile: true, hasTouch: true });

type Finger = { x: number; y: number; id: number };
/**
 * Raw touch events: `fingers` are the ones on the screen for a start or a move, and the ones that
 * lift for an end (none lifts them all). A cancel takes none.
 */
const touch = (
  session: CDPSession,
  type: 'touchStart' | 'touchMove' | 'touchEnd' | 'touchCancel',
  ...fingers: Finger[]
) => session.send('Input.dispatchTouchEvent', { type, touchPoints: fingers });

const read = (page: Page) =>
  withWorld(page, (world) => ({
    shots: world.stats.shots as number,
    speed: { x: world.player.velocity.x as number, y: world.player.velocity.y as number },
    rotation: world.player.rotation as number,
    mode: world.mode as string,
  }));

const stick = (page: Page, side: 'move' | 'aim') =>
  page.locator(`.touch-sticks [data-stick="${side}"]`);

async function startRun(page: Page) {
  await beginRun(page);
  return page.context().newCDPSession(page);
}

test('two floating sticks move, aim and fire, and lifting a thumb releases its stick', async ({
  page,
}) => {
  const errors = watchForPageErrors(page);
  const session = await startRun(page);
  await expect(stick(page, 'move')).toBeHidden();
  const left = { x: 200, y: 250, id: 1 },
    right = { x: 650, y: 250, id: 2 };
  await touch(session, 'touchStart', left);
  await touch(session, 'touchStart', left, right);
  // Each stick appears where its thumb landed.
  for (const [side, finger] of [
    ['move', left],
    ['aim', right],
  ] as const) {
    await expect(stick(page, side)).toBeVisible();
    const ring = await boxOf(page, `.touch-sticks [data-stick="${side}"] .touch-stick-ring`);
    expect(ring.x + ring.width / 2).toBeCloseTo(finger.x, 0);
    expect(ring.y + ring.height / 2).toBeCloseTo(finger.y, 0);
  }
  // Left thumb down the screen, right thumb up the screen: the tank drives down and aims up.
  const before = await read(page);
  await touch(session, 'touchMove', { ...left, y: 320 }, { ...right, y: 180 });
  await expect.poll(async () => (await read(page)).speed.y).not.toBe(0);
  await expect.poll(async () => (await read(page)).shots).toBeGreaterThan(before.shots);
  // The starter faces its aim; up is -90 degrees.
  await expect.poll(async () => (await read(page)).rotation).toBeCloseTo(-90, 0);
  // The right thumb lifts: the fire stops, the movement stays.
  await touch(session, 'touchEnd', { ...right, y: 180 });
  await expect(stick(page, 'aim')).toBeHidden();
  await expect(stick(page, 'move')).toBeVisible();
  await page.waitForTimeout(500);
  const stopped = (await read(page)).shots;
  await page.waitForTimeout(1000);
  expect((await read(page)).shots).toBe(stopped);
  expect((await read(page)).speed.y).not.toBe(0);
  await touch(session, 'touchEnd');
  await expect(stick(page, 'move')).toBeHidden();
  await expect.poll(async () => (await read(page)).speed.y).toBe(0);
  expect(errors).toEqual([]);
});

test('a cancelled touch releases both sticks, and another device hides them', async ({ page }) => {
  const session = await startRun(page);
  const left = { x: 200, y: 250, id: 1 },
    right = { x: 650, y: 250, id: 2 };
  await touch(session, 'touchStart', left);
  await touch(session, 'touchStart', left, right);
  await expect(stick(page, 'aim')).toBeVisible();
  await touch(session, 'touchCancel');
  await expect(stick(page, 'move')).toBeHidden();
  await expect(stick(page, 'aim')).toBeHidden();
  // The keyboard takes over while a thumb is down.
  await touch(session, 'touchStart', left);
  await expect(stick(page, 'move')).toBeVisible();
  // In one step the device in control keeps it, so let the thumb's step pass before the key.
  const frames = () => withWorld(page, (world) => world.stats.frames as number);
  const landed = await frames();
  await expect.poll(frames).toBeGreaterThan(landed + 1);
  await page.keyboard.down('KeyD');
  await expect(stick(page, 'move')).toBeHidden();
  await expect.poll(async () => (await read(page)).speed.x).not.toBe(0);
  await page.keyboard.up('KeyD');
  await touch(session, 'touchEnd');
});

test('a third touch on the button beside the aim thumb fires the secondary', async ({ page }) => {
  const errors = watchForPageErrors(page);
  const session = await startRun(page);
  // The starter has no secondary weapon; and the run's input records are kept to look at.
  await withWorld(
    page,
    (world, design) => {
      world.secondaryHelpSeen = true;
      world.install(design);
      const step = world.step;
      world.step = (input: unknown, commands: unknown) => {
        (window as unknown as { __input: unknown }).__input = input;
        return step.call(world, input, commands);
      };
    },
    SHIELDED,
  );
  const cooldown = () => withWorld(page, (world) => world.secondaryCounter as number);
  await expect.poll(cooldown).toBe(-1);
  const button = page.locator('.touch-sticks [data-button]');
  await expect(button).toBeHidden();
  // The aim thumb lands just right of the middle, so the button stands in the move half.
  const aim = { x: PHONE.width / 2 + 40, y: 300, id: 2 };
  await touch(session, 'touchStart', aim);
  await expect(button).toBeVisible();
  await touch(session, 'touchMove', { ...aim, y: 200 });
  // A full push: the aim stays at its distance, a teleport goes to the view's top edge.
  const input = () =>
    page.evaluate(
      () => (window as unknown as { __input: { aim: object; teleport?: object } }).__input,
    );
  await expect
    .poll(input)
    .toMatchObject({ secondary: false, aim: { y: 75 }, teleport: { y: 225 - PHONE.height / 2 } });
  const circle = await boxOf(page, '.touch-sticks .touch-button');
  const press = { x: circle.x + circle.width / 2, y: circle.y + circle.height / 2, id: 3 };
  expect(press.x).toBeLessThan(PHONE.width / 2);
  await touch(session, 'touchStart', { ...aim, y: 200 }, press);
  await expect(button).toHaveAttribute('data-pressed', '');
  await expect.poll(cooldown).toBeGreaterThan(0);
  // No stick started on the button, and the aim stick goes on.
  await expect(stick(page, 'move')).toBeHidden();
  await expect(stick(page, 'aim')).toBeVisible();
  await expect.poll(input).toMatchObject({ secondary: true, fire: true });
  await touch(session, 'touchEnd', press);
  await expect(button).not.toHaveAttribute('data-pressed');
  await expect.poll(input).toMatchObject({ secondary: false, fire: true });
  await touch(session, 'touchEnd');
  await expect(button).toBeHidden();
  expect(errors).toEqual([]);
});

test('swapped in the settings, the right half moves and the left half aims', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Play' }).click();
  await waitForMainMenu(page);
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  const swap = page.getByRole('group', { name: 'Swap sticks' });
  await expect(swap.getByRole('radio', { name: 'Off' })).toBeChecked();
  await swap.getByText('On').click();
  await expect(swap.getByRole('radio', { name: 'On' })).toBeChecked();
  await page.getByRole('button', { name: 'DONE' }).click();
  // A new load of the page reads the stored profile.
  const session = await startRun(page);
  const before = await read(page);
  const right = { x: 650, y: 250, id: 1 },
    left = { x: 200, y: 250, id: 2 };
  await touch(session, 'touchStart', right);
  await expect(stick(page, 'move')).toBeVisible();
  await expect(stick(page, 'aim')).toBeHidden();
  await touch(session, 'touchMove', { ...right, y: 320 });
  await expect.poll(async () => (await read(page)).speed.y).not.toBe(0);
  expect((await read(page)).shots).toBe(before.shots);
  await touch(session, 'touchStart', { ...right, y: 320 }, left);
  await expect(stick(page, 'aim')).toBeVisible();
  await expect.poll(async () => (await read(page)).shots).toBeGreaterThan(before.shots);
  await touch(session, 'touchEnd');
});

test.describe('upright', () => {
  test.use({ viewport: { width: 390, height: 844 }, screen: { width: 390, height: 844 } });

  test('the swap setting is on the screen, whole and clear of the other controls', async ({
    page,
  }) => {
    await page.goto('/');
    await page.getByRole('button', { name: 'Play' }).click();
    await waitForMainMenu(page);
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    const settings = page.getByRole('dialog', { name: 'Settings', exact: true });
    const swap = await boxOf(page, '.swap-sticks');
    // The dialog clips at its own edges, so inside the window is not enough.
    const shown = (await settings.boundingBox())!;
    expect(swap.x).toBeGreaterThanOrEqual(0);
    expect(swap.x + swap.width).toBeLessThanOrEqual(390);
    expect(swap.y + swap.height).toBeLessThanOrEqual(shown.y + shown.height);
    for (const other of [
      settings.getByRole('button', { name: 'HotKey Options' }),
      settings.getByRole('group', { name: 'Efficiency Mode (Slow Computers)' }).locator('input'),
    ])
      for (const control of await other.all()) {
        const box = (await control.boundingBox())!;
        const apart =
          box.x + box.width <= swap.x ||
          box.x >= swap.x + swap.width ||
          box.y + box.height <= swap.y ||
          box.y >= swap.y + swap.height;
        expect(apart, `${JSON.stringify(box)} is clear of the swap box`).toBe(true);
      }
    await settings.getByRole('group', { name: 'Swap sticks' }).getByText('On').tap();
    await expect(
      settings.getByRole('group', { name: 'Swap sticks' }).getByRole('radio', { name: 'On' }),
    ).toBeChecked();
  });
});

/** Holds a finger on a button long enough to be drawn, sees no stick, and takes it off again. */
async function expectNoStickUnder(page: Page, session: CDPSession, button: Locator) {
  const box = (await button.boundingBox())!;
  await touch(session, 'touchStart', {
    x: box.x + box.width / 2,
    y: box.y + box.height / 2,
    id: 3,
  });
  // A stick would be painted by the next drawn frames.
  await page.evaluate(async () => {
    for (let i = 0; i < 10; i++) await new Promise(requestAnimationFrame);
  });
  await expect(page.locator('.touch-sticks [data-stick]')).toHaveCount(2);
  await expect(page.locator('.touch-sticks [data-held]')).toHaveCount(0);
  // Cancelled, so that holding is not also a click.
  await touch(session, 'touchCancel');
}

test('a touch in the play area makes a stick, one on a button makes none and taps it', async ({
  page,
}) => {
  const session = await startRun(page);
  // The control: the same kind of touch on the play area is seen, and touch is now in control.
  await touch(session, 'touchStart', { x: 200, y: 250, id: 1 });
  await expect(stick(page, 'move')).toBeVisible();
  await touch(session, 'touchEnd');
  await expect(stick(page, 'move')).toBeHidden();
  const map = page.getByRole('button', { name: 'Change map size' });
  await expectNoStickUnder(page, session, map);
  await map.tap();
  await expect(map).toHaveAttribute('aria-expanded', 'true');
  const pause = page.getByRole('button', { name: 'Pause game' });
  await expectNoStickUnder(page, session, pause);
  await pause.tap();
  const paused = page.getByRole('dialog', { name: 'Paused', exact: true });
  await expect(paused).toBeVisible();
  const resume = paused.getByRole('button', { name: 'PLAY', exact: true });
  // The pause panel's pieces move in: wait for the button to be still before aiming at it.
  await resume.click({ trial: true });
  await expectNoStickUnder(page, session, resume);
  await resume.tap();
  await expect(paused).toBeHidden();
  await expect.poll(async () => (await read(page)).mode).toBe('playing');
  await expect(page.locator('.touch-sticks [data-held]')).toHaveCount(0);
});
