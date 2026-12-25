import { expect, test } from './helpers/frame-paced-test';
import { photorealFiles } from './helpers/photoreal-files';

test(`Main moves canvas and interface together and flashes fade after viewport unmount`, async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const fetched = photorealFiles(page);
  await page.goto('http://127.0.0.1:3102/');
  await page.getByLabel('Fixture').selectOption('main-effects');
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  // The fixture's own output: while the run starts, the loading screen has a status region too.
  const status = page.locator('#status');
  await expect(status).toContainText('Ready', { timeout: 60000 });
  await expect(page.locator('#stage')).toHaveAttribute('data-picture', 'ready', { timeout: 30000 });
  expect(fetched()).toBeGreaterThan(0);
  await expect(page.locator('.game-canvas canvas')).toBeVisible();
  const background = page.locator('.main-background canvas');
  const bitmap = () => background.evaluate((node) => (node as HTMLCanvasElement).toDataURL());
  const pausedBackground = await bitmap();
  const read = async () => JSON.parse((await status.getAttribute('data-main-effects'))!);
  // The shake is rule state: it holds while the world is paused.
  await page.getByRole('button', { name: 'Shake 12', exact: true }).click();
  await expect.poll(async () => (await read()).samples.length).toBeGreaterThan(10);
  const held = await read();
  expect(held.remaining).toBe(12);
  expect(held.gameFrames).toBe(0);
  expect(held.mode).toBe('paused');
  expect(await bitmap()).toBe(pausedBackground);
  await page.getByRole('button', { name: 'Resume game', exact: true }).click();
  await expect.poll(async () => (await read()).remaining).toBe(0);
  const proof = await read();
  // Sampled after a step: the picture still shows the offset presented before it.
  const shifted = proof.shakeSamples.find((s: { remaining: number }) => s.remaining === 8);
  expect(shifted.position).toEqual({ x: 3.5, y: 3.5 });
  expect(shifted.main).toEqual(shifted.position);
  expect(shifted.canvas).toEqual(shifted.position);
  expect(shifted.ui).toEqual({ x: 73.5, y: 73.5 });
  expect(proof.main).toEqual({ x: 0, y: 0 });
  const box = await page.locator('.game-canvas').boundingBox();
  await page.mouse.move(box!.x + 400, box!.y + 150);
  const previousSamples = proof.shakeSamples.length;
  // Keyboard activation keeps the physical pointer stationary over the game.
  await page.getByRole('button', { name: 'Shake 12', exact: true }).press('Enter');
  await expect
    .poll(async () => (await read()).shakeSamples.length)
    .toBeGreaterThan(previousSamples);
  await expect.poll(async () => (await read()).remaining).toBe(0);
  // Input is read through the picture on screen when the step began.
  const aimSamples = (await read()).shakeSamples
    .slice(previousSamples)
    .filter((sample: { main: { x: number } }) => sample.main.x !== 0);
  expect(aimSamples.length).toBeGreaterThan(0);
  for (const sample of aimSamples) {
    const expected =
      (Math.atan2(150 - sample.main.y - 225, 400 - sample.main.x - 275) * 180) / Math.PI;
    expect(sample.rotation).toBeCloseTo(expected, 5);
  }
  // With the setting off the rules shake just the same, and nothing moves on screen.
  await page.getByRole('button', { name: 'Toggle shake setting', exact: true }).click();
  const unshaken = (await read()).shakeSamples.length;
  await page.getByRole('button', { name: 'Shake 12', exact: true }).click();
  await expect.poll(async () => (await read()).shakeSamples.length).toBeGreaterThan(unshaken);
  await expect.poll(async () => (await read()).remaining).toBe(0);
  const off = (await read()).shakeSamples.slice(unshaken);
  expect(off.some((s: { position: { x: number } }) => s.position.x !== 0)).toBe(true);
  for (const sample of off) {
    expect(sample.main).toEqual({ x: 0, y: 0 });
    expect(sample.ui).toEqual({ x: 70, y: 70 });
  }
  await page.getByRole('button', { name: 'Toggle shake setting', exact: true }).click();
  await page.getByRole('button', { name: 'Stack flashes', exact: true }).click();
  await expect
    .poll(async () => (await read()).samples.some((s: { alpha: number[] }) => s.alpha.length === 2))
    .toBe(true);
  // The prior flashes may expire during a slow automation round-trip. Start
  // fresh ones in the same fixture event that unmounts the production viewport.
  await expect.poll(async () => (await read()).alpha.length).toBe(0);
  await page.getByRole('button', { name: 'Flash into menu', exact: true }).click();
  await expect(page.locator('.game-canvas')).toHaveCount(0);
  await expect
    .poll(async () =>
      (await read()).samples.some(
        (s: { alpha: number[]; canvas: object | null }) =>
          s.alpha.length === 2 && s.canvas === null,
      ),
    )
    .toBe(true);
  await expect.poll(async () => (await read()).alpha.length).toBe(0);
  const flashed = (await read()).samples.filter((s: { alpha: number[] }) => s.alpha.length === 2);
  expect(flashed.length).toBeGreaterThan(0);
  for (const sample of flashed) {
    const alpha = Math.max(0, sample.alpha[0]);
    expect(sample.alpha[1]).toBe(sample.alpha[0]);
    const opacity = 1 - (1 - 0.2 * alpha) * (1 - 0.5 * alpha);
    expect(Math.abs(sample.pixel[3] - opacity * 255)).toBeLessThan(3);
    if (alpha > 0.1) expect(sample.pixel[2]).toBeGreaterThan(sample.pixel[0]);
  }
  expect((await read()).pixel).toEqual([0, 0, 0, 0]);
  await page.locator('#stage').screenshot();
  // Without a viewport nothing steps the world: the shake holds and none is drawn.
  await page.getByRole('button', { name: 'Shake 12', exact: true }).click();
  const inMenu = async () =>
    (await read()).samples.filter(
      (s: { remaining: number; canvas: object | null }) => s.remaining === 12 && s.canvas === null,
    );
  await expect.poll(async () => (await inMenu()).length).toBeGreaterThan(10);
  for (const sample of await inMenu()) expect(sample.main).toEqual({ x: 0, y: 0 });
  expect(errors).toEqual([]);
});

test(`upgrade menu is born on the birth frame, then the world holds and only artwork runs`, async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const fetched = photorealFiles(page);
  await page.goto('http://127.0.0.1:3102/');
  await page.getByLabel('Fixture').selectOption('main-effects');
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  // The fixture's own output: while the run starts, the loading screen has a status region too.
  const status = page.locator('#status');
  await expect(status).toContainText('Ready', { timeout: 60000 });
  await expect(page.locator('#stage')).toHaveAttribute('data-picture', 'ready', { timeout: 30000 });
  expect(fetched()).toBeGreaterThan(0);
  await expect(page.locator('.game-canvas canvas')).toBeVisible();
  await page.getByRole('button', { name: 'Capture next upgrade', exact: true }).click();
  const read = async () => JSON.parse((await status.getAttribute('data-main-effects'))!);
  await expect.poll(async () => (await read()).upgradeCapture).toBeTruthy();
  const proof = await read();
  expect(proof.upgradeCapture).toMatchObject({
    counterAtBirth: 0,
    avatarAgeAtCapture: 0,
    capturedHudLife: 50,
  });
  expect(proof.gameFrames).toBe(1);
  expect(proof.avatarAge).toBe(1);
  expect(proof.mode).toBe('upgrade');
  await expect.poll(async () => (await read()).avatarArtAge).toBeGreaterThan(proof.avatarArtAge);
  expect((await read()).gameFrames).toBe(1);
  expect((await read()).avatarAge).toBe(1);
  expect(errors).toEqual([]);
});
