import { expect, test } from '@playwright/test';
import { dimmedAndUndimmed, meanColor } from './helpers/brightness';
import { gamePicture } from './helpers/game-picture';
import { photorealFiles } from './helpers/photoreal-files';

test(`win holds the game picture under a dim layer and the panel, and blocks input`, async ({
  page,
}) => {
  test.setTimeout(90000);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const fetched = photorealFiles(page);
  // A pinned clock and no motion: only the world's own frames may change the picture.
  await page.goto('http://127.0.0.1:3102/?reducedMotion=1&renderTime=1000');
  await page.getByLabel('Fixture').selectOption('win-screen');
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  // The fixture's own output: while the run starts, the loading screen has a status region too.
  await expect(page.locator('#status')).toContainText('Ready', { timeout: 60000 });
  const host = page.locator('#stage'),
    canvas = host.locator('.game-canvas canvas').first(),
    dim = page.locator('.dim-layer');
  await expect(host).toHaveAttribute('data-ready', 'true', { timeout: 30000 });
  expect(fetched()).toBeGreaterThan(0);
  const canvasHandle = await canvas.elementHandle();
  const sameCanvas = () =>
    canvas.evaluate((node, original) => node === original, canvasHandle) as Promise<boolean>;
  const advance = (count: number) =>
    page.getByRole('button', { name: `Win advance ${count}`, exact: true }).click();
  const opacity = async () => Number(await dim.evaluate((node) => getComputedStyle(node).opacity));
  // A game area with no panel text, and its colour before anything flashes.
  const area = [12, 395, 120, 45];
  const unflashed = await meanColor(page, await gamePicture(page), area);
  // Count what reaches the game canvas's own element.
  await page.locator('.game-canvas').evaluate((node) => {
    const seen: string[] = ((window as unknown as { leaked: string[] }).leaked = []);
    for (const type of ['pointerdown', 'mousedown', 'click', 'keydown', 'keyup'])
      node.addEventListener(type, () => seen.push(type), true);
  });
  const leaked = () => page.evaluate(() => (window as unknown as { leaked: string[] }).leaked);

  await page.getByRole('button', { name: 'Win add burst', exact: true }).click();
  await page.getByRole('button', { name: 'Complete boss field', exact: true }).click();
  const dialog = page.getByRole('dialog', {
    name: "You've Proven Yourself The Greatest!",
    exact: true,
  });
  await expect(dialog).toBeVisible();

  // Replacement for the old frozen bitmap: no bitmap canvas, only the renderer's own canvas.
  await expect(page.locator('.win-bitmap')).toHaveCount(0);
  await expect(canvas).toBeVisible();
  expect(await sameCanvas()).toBe(true);

  // The dim and the screen cover the whole game view.
  const view = (await page.locator('.game-canvas').boundingBox())!,
    dimBox = (await dim.boundingBox())!,
    dialogBox = (await dialog.boundingBox())!;
  expect(dimBox).toEqual(view);
  expect(dialogBox).toEqual(view);
  // Its buttons take no presses yet: a shot of the last moment is no answer.
  await expect(dialog.getByRole('button')).toHaveCount(0);

  // The dim comes in over the 40-frame preparation and settles at 50%.
  expect(await opacity()).toBe(0);
  await advance(20);
  const halfway = await opacity();
  expect(halfway).toBeGreaterThan(0);
  expect(halfway).toBeLessThan(0.5);
  for (let i = 0; i < 2; i++) await advance(20);
  await advance(5);
  await expect(page.locator('[data-win-age]')).toHaveAttribute('data-win-age', '63');
  expect(await opacity()).toBeCloseTo(0.5, 5);
  expect(await sameCanvas()).toBe(true);
  await expect(page.locator('.win-bitmap')).toHaveCount(0);

  // The area is half as bright under the dim as without it, and not black.
  const { dimmed, undimmed } = await dimmedAndUndimmed(page, dim, () => host.screenshot(), area);
  expect(undimmed).toBeGreaterThan(20);
  expect(dimmed).toBeLessThan(undimmed * 0.6);
  expect(dimmed).toBeGreaterThan(undimmed * 0.4);

  // Clicks and keys on the dimmed area stop at the dialog; none reach the game canvas.
  const at = { x: view.x + 20, y: view.y + 300 };
  expect(
    await page.evaluate(
      ({ x, y }) => !!document.elementFromPoint(x, y)?.closest('.modal-scrim'),
      at,
    ),
  ).toBe(true);
  await page.mouse.click(at.x, at.y);
  for (const key of ['KeyW', 'Space', 'KeyP', 'KeyM']) await page.keyboard.press(key);
  expect(await leaked()).toEqual([]);
  await expect(host).toHaveAttribute('data-world-mode', 'won');
  await expect(dialog).toBeVisible();

  // The completion flash has faded: the settled view is the same ground under the 50% dim, and
  // nothing red is left in the held picture itself. (The reef's sand is warm by itself, so the
  // colour is compared with the one before the flash.)
  await page.mouse.move(0, 0);
  for (const [png, share] of [
    [await host.screenshot(), 0.5],
    [await gamePicture(page), 1],
  ] as const)
    (await meanColor(page, png, area)).forEach((channel, i) =>
      expect(Math.abs(channel - unflashed[i]! * share), `channel ${i}`).toBeLessThanOrEqual(3),
    );

  // The panel is settled and the picture under it holds, while the world's artwork advances.
  for (let i = 0; i < 4; i++) await advance(20);
  await expect(page.locator('[data-win-age]')).toHaveAttribute('data-content-frame', '25');
  await page.mouse.move(0, 0);
  // (The tank in the bubble is alive: only what is behind the screen is compared.)
  const behind = () =>
    host.screenshot({ style: '.win-screen, .win-screen * { visibility: hidden !important; }' });
  await expect(dialog.getByRole('button')).toHaveCount(2);
  await expect(dialog.locator('.win-foam')).toHaveAttribute('data-painted', 'true');
  const held = await gamePicture(page),
    covered = await behind(),
    artAge = Number(await host.getAttribute('data-art-age'));
  await advance(20);
  await advance(5);
  await advance(5);
  expect(Number(await host.getAttribute('data-art-age'))).toBe(artAge + 30);
  expect((await gamePicture(page)).equals(held)).toBe(true);
  expect((await behind()).equals(covered)).toBe(true);

  // Once the panel is gone the picture follows the world again.
  await dialog.getByRole('button', { name: 'Continue Your Game', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await advance(1);
  const running = await gamePicture(page);
  expect(running.equals(held)).toBe(false);
  // Control: the running world drawn again without a step is the same picture.
  await page.getByRole('button', { name: 'Win redraw', exact: true }).click();
  expect((await gamePicture(page)).equals(running)).toBe(true);
  await advance(20);
  expect((await gamePicture(page)).equals(running)).toBe(false);
  expect(errors).toEqual([]);
});
