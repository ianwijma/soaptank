import { expect, test } from '@playwright/test';
import { photorealFiles } from './helpers/photoreal-files';

test(`production viewport releases a paused beam and holds the launcher's volley`, async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const fetched = photorealFiles(page);
  await page.goto('http://127.0.0.1:3102/');
  await page.getByLabel('Fixture').selectOption('player-clocks');
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  // The fixture's own output: while the run starts, the loading screen has a status region too.
  const status = page.locator('#status');
  await expect(status).toContainText('Ready', { timeout: 60000 });
  const read = async () => JSON.parse((await status.getAttribute('data-player-clocks'))!);
  await expect(page.locator('#stage')).toHaveAttribute('data-picture', 'ready', { timeout: 30000 });
  expect(fetched()).toBeGreaterThan(0);
  await expect(page.locator('.game-canvas canvas')).toBeVisible();
  const stage = page.locator('.game-canvas');
  await stage.focus();
  const box = await stage.boundingBox();
  await page.mouse.move(box!.x + 400, box!.y + 225);
  await page.mouse.down();
  await expect.poll(async () => (await read()).beams).toBe(1);
  await page.keyboard.press('KeyP');
  await expect.poll(async () => (await read()).mode).toBe('paused');
  expect((await read()).beams).toBe(1);
  await page.mouse.up();
  await expect.poll(async () => (await read()).beams).toBe(0);
  await page.getByRole('button', { name: 'Resume fixture' }).click();
  await expect.poll(async () => (await read()).mode).toBe('playing');
  await stage.focus();
  const before = (await read()).shots;
  await page.keyboard.down('Space');
  // The 50-step volley lasts a second, so look often and pause as soon as its first rocket flies.
  await expect
    .poll(async () => (await read()).shots - before, { intervals: [20] })
    .toBeGreaterThan(0);
  await page.keyboard.up('Space');
  await page.keyboard.press('KeyP');
  await expect.poll(async () => (await read()).mode).toBe('paused');
  const paused = await read();
  // The pause caught the volley half way: rockets in flight, and more still to come.
  expect(paused.shots - before).toBeLessThan(10);
  expect(paused.rocketAges.length).toBeGreaterThan(0);
  // Longer than the whole volley: nothing may fire while paused.
  await page.waitForTimeout(2000);
  const held = await read();
  expect(held.frames).toBe(paused.frames);
  expect(held.shots).toBe(paused.shots);
  expect(held.rocketAges).toEqual(paused.rocketAges);
  await page.locator('#stage').screenshot();
  await page.getByRole('button', { name: 'Resume fixture' }).click();
  await expect.poll(async () => (await read()).shots - before, { timeout: 5000 }).toBe(10);
  await expect.poll(async () => (await read()).trailSegments).toBeGreaterThan(0);
  await stage.focus();
  await page.keyboard.press('KeyP');
  await expect.poll(async () => (await read()).mode).toBe('paused');
  expect(errors).toEqual([]);
});
