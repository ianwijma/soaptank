import { expect, type Page } from '@playwright/test';
import { watchForPageErrors } from '../helpers/journey/app';
import { waitForMainMenu } from '../helpers/main-menu';
import { enterRunFromLanding } from '../helpers/photoreal';
import { photorealFileAddress, test } from '../helpers/releasing-server';

// A new version changed a photoreal file, and the version in charge lost its stored copy of the old
// one: the server cannot give it that file any more. The start screen then takes the newer version
// by itself, because the main menu, where an update is offered, cannot be reached.

test.use({ serviceWorkers: 'allow', viewport: { width: 600, height: 400 } });

const CHANGED = 'reef-pieces.json';

const play = (page: Page) => page.getByRole('button', { name: 'Play', exact: true });
const workerReady = (page: Page) =>
  page.waitForFunction(() => navigator.serviceWorker.controller?.state === 'activated');
/** A mark that a reload removes. */
const mark = (page: Page) => page.evaluate(() => ((window as any).sameLoad = true));
const marked = (page: Page) => page.evaluate(() => (window as any).sameLoad === true);
const updateWaits = (page: Page) =>
  page.waitForFunction(
    async () => !!(await navigator.serviceWorker.getRegistration())?.waiting,
    undefined,
    { timeout: 60000 },
  );

/** The browser drops the stored copy of the file that this version uses. */
async function loseStoredFile(page: Page) {
  const dropped = await page.evaluate(
    async (address) => (await caches.open('photoreal-files-1')).delete(address),
    photorealFileAddress(CHANGED),
  );
  expect(dropped).toBe(true);
}

test('a start screen that misses a file takes the version that waits; a run in another window goes on', async ({
  page,
  context,
  server,
}) => {
  test.setTimeout(240000);
  const errors = watchForPageErrors(page);
  await enterRunFromLanding(page, '/');
  await workerReady(page);
  await mark(page);

  server.release(CHANGED);
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await updateWaits(page);
  await loseStoredFile(page);

  const other = await context.newPage();
  await other.goto('/');
  await expect(play(other)).toBeVisible({ timeout: 120000 });
  // It is the new version: nothing is left to offer on the menu.
  await play(other).click();
  await waitForMainMenu(other);
  expect(
    await other.evaluate(async () => !!(await navigator.serviceWorker.getRegistration())?.waiting),
  ).toBe(false);
  await expect(other.getByText('UPDATE READY')).toHaveCount(0);

  // The run was not touched, and the files of its version are still stored.
  expect(await marked(page)).toBe(true);
  await expect(page.locator('.game-canvas canvas')).toBeVisible();
  expect(
    await page.evaluate(
      async () => (await caches.keys()).filter((name) => name.startsWith('soaptank-')).length,
    ),
  ).toBe(2);
  expect(errors).toEqual([]);
});

test('a stuck start screen finds a version released meanwhile, and does not take it over an open report', async ({
  page,
  server,
}) => {
  test.setTimeout(240000);
  await page.goto('/');
  await workerReady(page);
  await expect(play(page)).toBeVisible({ timeout: 90000 });

  server.fail(CHANGED);
  await loseStoredFile(page);
  await page.reload();
  const screen = page.locator('.loading-screen');
  await expect(screen).toHaveAttribute('data-loading-state', 'files-failing', { timeout: 60000 });
  await page.getByRole('button', { name: 'Report a problem', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Feedback', exact: true });
  await expect(dialog).toBeVisible();
  await mark(page);

  server.release(CHANGED);
  server.fail(null);
  await updateWaits(page);
  await page.waitForTimeout(1000);
  await expect(dialog).toBeVisible();
  expect(await marked(page)).toBe(true);

  // (No feedback service here: the form then offers Close instead of Cancel.)
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(play(page)).toBeVisible({ timeout: 90000 });
  expect(await marked(page)).toBe(false);
});
