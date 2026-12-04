import { expect, test, type Page } from '@playwright/test';
import { openGame, reloadGame, watchForPageErrors } from './helpers/journey/app';
import { waitForMainMenu } from './helpers/main-menu';

/** A checkpoint of slot 1, or null while there is none. */
const checkpoint = (page: Page, which = 'current') =>
  page.evaluate(async (name) => {
    const database = await new Promise<IDBDatabase | null>((resolve) => {
      const open = indexedDB.open('soaptank.runs');
      // Only the game may make it.
      open.onupgradeneeded = () => open.transaction!.abort();
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => resolve(null);
    });
    if (!database) return null;
    const text = await new Promise<string | undefined>((resolve, reject) => {
      const get = database.transaction('runs').objectStore('runs').get(`1.${name}`);
      get.onsuccess = () => resolve(get.result);
      get.onerror = () => reject(get.error);
    });
    database.close();
    return text === undefined ? null : JSON.parse(text).checkpoint;
  }, which);

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const map = (page: Page) => page.locator('#map-description');

/** The run is on screen and takes input. */
async function expectRunStarted(page: Page) {
  await expect(page.locator('.game-canvas canvas')).toBeVisible({ timeout: 30000 });
  await expect(page.getByLabel('Tank health')).toBeAttached();
}

async function startRun(page: Page) {
  await button(page, 'PLAY').click();
  await expectRunStarted(page);
}

async function pause(page: Page) {
  await button(page, 'Pause game').click();
  await expect(page.getByRole('dialog', { name: 'Paused', exact: true })).toBeVisible();
}

async function quit(page: Page) {
  await page
    .getByRole('dialog', { name: 'Paused', exact: true })
    .getByRole('button', { name: 'Main menu', exact: true })
    .click();
  await waitForMainMenu(page);
}

test('Continue goes back to the saved field, level and place after a reload', async ({ page }) => {
  test.slow();
  const errors = watchForPageErrors(page);
  await openGame(page);
  await expect(button(page, 'New game')).toHaveCount(0);
  await button(page, 'Play').click();
  await startRun(page);
  // Drive out of the start field: arriving in the next one is a save moment.
  await page.locator('.game-canvas').focus();
  await page.keyboard.down('KeyD');
  await expect(map(page)).toContainText('Position (1, 0)', { timeout: 45000 });
  await page.keyboard.up('KeyD');
  await expect.poll(async () => (await checkpoint(page))?.map.position.col).toBe(1);
  await pause(page);
  // The pause saves once more, with the tank where it stopped.
  await expect.poll(async () => (await checkpoint(page))?.stats.frames).toBeGreaterThan(0);
  await quit(page);
  const saved = await checkpoint(page);

  await reloadGame(page);
  await expect(button(page, 'New game')).toBeVisible();
  await expect(button(page, 'Play')).toHaveCount(0);
  await button(page, 'Continue').click();
  await expectRunStarted(page);
  await expect(map(page)).toContainText('Position (1, 0)', { timeout: 30000 });
  await pause(page);
  // The pause saves the continued run, which has stood still since: the same field and place.
  await expect
    .poll(async () => (await checkpoint(page)).stats.frames)
    .toBeGreaterThan(saved.stats.frames);
  const resumed = await checkpoint(page);
  expect(resumed.map.position).toEqual(saved.map.position);
  expect(resumed.level).toBe(saved.level);
  // The tank may coast a little between the click and the pause.
  expect(Math.abs(resumed.tank.x - saved.tank.x)).toBeLessThan(5);
  expect(Math.abs(resumed.tank.y - saved.tank.y)).toBeLessThan(5);
  expect(resumed.tank.rotation).toBeCloseTo(saved.tank.rotation, 0);
  expect(errors).toEqual([]);
});

test('New game asks first; cancel keeps the save and confirming replaces it', async ({ page }) => {
  const errors = watchForPageErrors(page);
  await openGame(page);
  await button(page, 'Play').click();
  await startRun(page);
  await page.waitForTimeout(1000);
  await pause(page);
  await expect.poll(async () => (await checkpoint(page))?.stats.frames).toBeGreaterThan(0);
  await quit(page);
  const saved = await checkpoint(page);

  const ask = page.getByRole('dialog', { name: 'Start a new game?', exact: true });
  await button(page, 'New game').click();
  await ask.getByRole('button', { name: 'CANCEL' }).click();
  await expect(ask).toHaveCount(0);
  await waitForMainMenu(page);
  expect(await checkpoint(page)).toEqual(saved);

  // Backing out after the confirmation, at the choice of tanks, keeps it too.
  await button(page, 'New game').click();
  await ask.getByRole('button', { name: 'NEW GAME' }).click();
  const sources = page.getByRole('dialog', { name: 'Choose your tanks' });
  await sources.getByRole('button', { name: 'Close' }).click();
  await waitForMainMenu(page);
  expect(await checkpoint(page)).toEqual(saved);
  await expect(button(page, 'Continue')).toBeVisible();

  await button(page, 'New game').click();
  await ask.getByRole('button', { name: 'NEW GAME' }).click();
  await startRun(page);
  // The new run's first save, with nothing of the old one behind it.
  await expect
    .poll(async () => (await checkpoint(page))?.stats.frames ?? Infinity)
    .toBeLessThan(saved.stats.frames);
  expect(await checkpoint(page, 'backup')).toBeNull();
  expect(errors).toEqual([]);
});
