import { expect, test, type CDPSession, type Page } from '@playwright/test';
import { watchForPageErrors } from './helpers/journey/app';
import { beginRun, boxOf, withWorld } from './helpers/wide-window';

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

test('taps on the HUD and the pause panel work and start no stick', async ({ page }) => {
  await startRun(page);
  const map = page.getByRole('button', { name: 'Change map size' });
  await map.tap();
  await expect(map).toHaveAttribute('aria-expanded', 'true');
  await expect(stick(page, 'move')).toBeHidden();
  await page.getByRole('button', { name: 'Pause game' }).tap();
  const paused = page.getByRole('dialog', { name: 'Paused', exact: true });
  await expect(paused).toBeVisible();
  await expect(stick(page, 'aim')).toBeHidden();
  await paused.getByRole('button', { name: 'PLAY', exact: true }).tap();
  await expect(paused).toBeHidden();
  await expect.poll(async () => (await read(page)).mode).toBe('playing');
  await expect(stick(page, 'move')).toBeHidden();
  await expect(stick(page, 'aim')).toBeHidden();
});
