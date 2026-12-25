import { expect, test, type CDPSession, type Locator, type Page } from '@playwright/test';
import { passStartScreen } from './helpers/start-screen';
import type { Insets, Rect } from '../src/game/core/hud-layout';
import { watchForPageErrors } from './helpers/journey/app';
import { waitForMainMenu } from './helpers/main-menu';
import { SHIELDED, touch } from './helpers/touch';
import { useRealRenderer } from './helpers/photoreal';
import { beginRun, boxOf, paintedHud, waitForHud, withWorld } from './helpers/wide-window';

// Touch twin sticks (docs/v2-plan.md, section 6, workstream B, "Touch") on an emulated phone.

// Each test is its own group, so CI's slices (cut by group) can cut inside this file.
test.describe.configure({ mode: 'parallel' });

const PHONE = { width: 844, height: 390 };
test.use({ viewport: PHONE, screen: PHONE, isMobile: true, hasTouch: true });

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

/** The starter has no secondary weapon, and then the button is not there (decision 181). */
const giveSecondary = (page: Page) =>
  withWorld(
    page,
    (world, design) => {
      world.secondaryHelpSeen = true;
      world.install(design);
    },
    SHIELDED,
  );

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

test('a third touch on the button beside the aim thumb fires the secondary, and so does the resting button', async ({
  page,
}) => {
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
  const where = async () => {
    const circle = await boxOf(page, '.touch-sticks .touch-button');
    return { x: circle.x + circle.width / 2, y: circle.y + circle.height / 2 };
  };
  // The move thumb is the first touch: touch takes over and the button shows, resting.
  const move = { x: 150, y: 300, id: 1 };
  await touch(session, 'touchStart', move);
  await expect(button).toBeVisible();
  const resting = await where();
  expect(resting.x).toBeGreaterThan(PHONE.width / 2);
  // The aim thumb lands just right of the middle, so the button stands in the move half.
  const aim = { x: PHONE.width / 2 + 40, y: 300, id: 2 };
  await touch(session, 'touchStart', move, aim);
  await expect(stick(page, 'aim')).toBeVisible();
  await expect.poll(async () => (await where()).x).toBeLessThan(PHONE.width / 2);
  await touch(session, 'touchMove', move, { ...aim, y: 200 });
  // A full push: the aim stays at its distance, a teleport goes to the view's top edge.
  const input = () =>
    page.evaluate(
      () => (window as unknown as { __input: { aim: object; teleport?: object } }).__input,
    );
  await expect
    .poll(input)
    .toMatchObject({ secondary: false, aim: { y: 75 }, teleport: { y: 225 - PHONE.height / 2 } });
  const press = { ...(await where()), id: 3 };
  const held = [move, { ...aim, y: 200 }];
  await touch(session, 'touchStart', ...held, press);
  await expect(button).toHaveAttribute('data-pressed', '');
  await expect.poll(cooldown).toBeGreaterThan(0);
  // Three touches at once: both sticks go on beside the button.
  await expect(stick(page, 'move')).toBeVisible();
  await expect(stick(page, 'aim')).toBeVisible();
  await expect.poll(input).toMatchObject({ secondary: true, fire: true });
  await touch(session, 'touchEnd', press);
  await expect(button).not.toHaveAttribute('data-pressed');
  await expect.poll(input).toMatchObject({ secondary: false, fire: true });
  // Without the move and aim thumbs the button rests where it was, and fires on its own.
  await touch(session, 'touchEnd', ...held);
  await expect(stick(page, 'aim')).toBeHidden();
  await expect.poll(where).toEqual(resting);
  const shots = (await read(page)).shots;
  await touch(session, 'touchStart', { ...resting, id: 4 });
  await expect(button).toHaveAttribute('data-pressed', '');
  await expect.poll(input).toMatchObject({ secondary: true, fire: false });
  // No stick started on it.
  await expect(page.locator('.touch-sticks [data-stick][data-held]')).toHaveCount(0);
  await touch(session, 'touchEnd');
  // The primaries stayed quiet: only the secondary's own shots, if it has any.
  expect((await read(page)).shots).toBe(shots);
  expect(errors).toEqual([]);
});

/** Opens the hot keys screen from the main menu; gives back its swap switch. */
async function openBindings(page: Page) {
  await page.goto('/');
  await passStartScreen(page);
  await waitForMainMenu(page);
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  const settings = page.getByRole('dialog', { name: 'Settings', exact: true });
  await settings.getByRole('button', { name: 'HotKey Options' }).click();
  return { settings, swap: settings.getByRole('switch', { name: 'Swap sticks' }) };
}

test('the button shows only while the tank has a secondary weapon', async ({ page }) => {
  const session = await startRun(page);
  const button = page.locator('.touch-sticks [data-button]');
  const move = { x: 150, y: 300, id: 1 };
  // The starter has none: touch is in control and there is no button.
  await touch(session, 'touchStart', move);
  await expect(stick(page, 'move')).toBeVisible();
  await expect(button).toBeHidden();
  // A tank with a secondary shows it, with no new touch.
  await giveSecondary(page);
  await expect(button).toBeVisible();
  await touch(session, 'touchEnd');
});

test('swapped on the hot keys screen, the right half moves and the left half aims', async ({
  page,
}) => {
  const { settings, swap } = await openBindings(page);
  await expect(swap).toHaveAttribute('aria-checked', 'false');
  // Leaving without saving discards it, as it does a binding.
  await swap.click();
  await expect(swap).toHaveAttribute('aria-checked', 'true');
  await settings.getByRole('button', { name: 'Back without saving' }).click();
  await settings.getByRole('button', { name: 'HotKey Options' }).click();
  await expect(swap).toHaveAttribute('aria-checked', 'false');
  await swap.click();
  await settings.getByRole('button', { name: 'Back to settings' }).click();
  await settings.getByRole('button', { name: 'DONE' }).click();
  // A new load of the page reads the stored profile.
  const session = await startRun(page);
  await giveSecondary(page);
  const before = await read(page);
  const right = { x: 650, y: 250, id: 1 },
    left = { x: 200, y: 250, id: 2 };
  await touch(session, 'touchStart', right);
  await expect(stick(page, 'move')).toBeVisible();
  await expect(stick(page, 'aim')).toBeHidden();
  // The button rests on the aim side, which is the left now.
  const resting = await boxOf(page, '.touch-sticks .touch-button');
  expect(resting.x + resting.width).toBeLessThan(PHONE.width / 2);
  await touch(session, 'touchMove', { ...right, y: 320 });
  await expect.poll(async () => (await read(page)).speed.y).not.toBe(0);
  expect((await read(page)).shots).toBe(before.shots);
  await touch(session, 'touchStart', { ...right, y: 320 }, left);
  await expect(stick(page, 'aim')).toBeVisible();
  await expect.poll(async () => (await read(page)).shots).toBeGreaterThan(before.shots);
  await touch(session, 'touchEnd');
});

const apart = (a: Rect, b: Rect) =>
  a.x + a.width <= b.x || a.x >= b.x + b.width || a.y + a.height <= b.y || a.y >= b.y + b.height;

/** Makes `env(safe-area-inset-*)` report these insets. */
async function emulateInsets(page: Page, insets: Insets) {
  const session = await page.context().newCDPSession(page);
  await session.send('Emulation.setSafeAreaInsetsOverride', { insets });
}

for (const phone of [
  {
    name: 'upright',
    width: 390,
    height: 844,
    insets: { top: 59, right: 0, bottom: 34, left: 0 },
  },
  {
    name: 'sideways',
    width: 844,
    height: 390,
    insets: { top: 0, right: 59, bottom: 21, left: 59 },
  },
]) {
  const { width, height, insets } = phone;
  test.describe(phone.name, () => {
    test.use({ viewport: { width, height }, screen: { width, height } });

    test('the button keeps inside the safe areas, and at rest clear of the HUD', async ({
      page,
    }) => {
      await useRealRenderer(page, { unpainted: true });
      await emulateInsets(page, insets);
      const session = await startRun(page);
      await giveSecondary(page);
      await waitForHud(page);
      // The ring's line, 2 pixels wide, reaches 1 pixel past the button's radius.
      const stroke = 1;
      const inside = (box: Rect) => {
        expect(box.x).toBeGreaterThanOrEqual(insets.left - stroke);
        expect(box.y).toBeGreaterThanOrEqual(insets.top - stroke);
        expect(box.x + box.width).toBeLessThanOrEqual(width - insets.right + stroke);
        expect(box.y + box.height).toBeLessThanOrEqual(height - insets.bottom + stroke);
      };
      const button = () => boxOf(page, '.touch-sticks .touch-button');
      await touch(session, 'touchStart', { x: 100, y: height / 2, id: 1 });
      await expect(page.locator('.touch-sticks [data-button]')).toBeVisible();
      await touch(session, 'touchEnd');
      const resting = await button();
      inside(resting);
      const { minimap, bars, weapons } = await paintedHud(page);
      for (const [name, group] of Object.entries({
        minimap: minimap!,
        bars: bars!,
        weapons: weapons!,
        pause: await boxOf(page, '.pause-hit'),
        map: await boxOf(page, '.map-hit'),
      }))
        expect(apart(resting, group), `${name} is clear of the resting button`).toBe(true);
      // An aim thumb near the top and near each side: the button stays inside the insets.
      for (const [x, y] of [
        [width - insets.right - 5, insets.top + 70],
        [width / 2 + 5, insets.top + 90],
        [width - 5, height - 5],
      ]) {
        await touch(session, 'touchStart', { x: x!, y: y!, id: 2 });
        await expect(stick(page, 'aim')).toBeVisible();
        await expect.poll(async () => (await button()).y).not.toBe(resting.y);
        inside(await button());
        await touch(session, 'touchEnd');
        await expect(stick(page, 'aim')).toBeHidden();
      }
    });

    test('the swap switch is on the hot keys screen, whole and clear of the boxes', async ({
      page,
    }) => {
      await emulateInsets(page, insets);
      const { settings, swap } = await openBindings(page);
      const field = swap.locator('.settings-field');
      await expect(field).toHaveText('OFF');
      // The screen slides in; a trial tap waits for it to stand still.
      await swap.click({ trial: true });
      const box = (await swap.boundingBox())!,
        shown = (await settings.boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(width);
      expect(box.y + box.height).toBeLessThanOrEqual(shown.y + shown.height);
      for (const other of await settings.getByRole('button', { name: /^Change |Save|Back/ }).all())
        expect(apart(box, (await other.boundingBox())!)).toBe(true);
      await swap.tap();
      await expect(field).toHaveText('ON');
    });
  });
}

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
  await expect(page.locator('.touch-sticks [data-stick][data-held]')).toHaveCount(0);
  // Cancelled, so that holding is not also a click.
  await touch(session, 'touchCancel');
}

test('a touch in the play area makes a stick, one on a button makes none and taps it', async ({
  page,
}) => {
  const session = await startRun(page);
  await giveSecondary(page);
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
  await expect(page.locator('.touch-sticks [data-stick][data-held]')).toHaveCount(0);
  // The resting button is back with the run; under the pause panel it was not.
  await expect(page.locator('.touch-sticks [data-button]')).toBeVisible();
  await pause.tap();
  await expect(page.locator('.touch-sticks [data-button]')).toBeHidden();
});
