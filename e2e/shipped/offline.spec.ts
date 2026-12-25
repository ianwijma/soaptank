import { expect, test, type Page } from '@playwright/test';
import { passStartScreen } from '../helpers/start-screen';
import { openGame, reloadGame, watchForPageErrors } from '../helpers/journey/app';
import { openEditor } from '../helpers/journey/editor';
import { continueSavedRun, startNewGame } from '../helpers/journey/play';

// The built game stores itself on a first visit, and does not depend on that storage.
test.use({ serviceWorkers: 'allow' });
test.describe.configure({ mode: 'parallel' });

/** Wait until the worker has stored the game and answers this page's requests. */
const workerReady = (page: Page) =>
  page.waitForFunction(() => navigator.serviceWorker.controller?.state === 'activated');

/** The paths of this site that a page asks for from now on. */
function watchRequests(page: Page) {
  const paths = new Set<string>();
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (url.protocol.startsWith('http')) paths.add(decodeURIComponent(url.pathname));
  });
  return paths;
}

/** The paths among `paths` that no cache holds. */
const notStored = (page: Page, paths: Set<string>) =>
  page.evaluate(
    async (paths) => {
      const missing = [];
      for (const path of paths)
        if (!(await caches.match(path, { ignoreVary: true }))) missing.push(path);
      return missing;
    },
    [...paths],
  );

const clearCaches = (page: Page) =>
  page.evaluate(async () => {
    for (const name of await caches.keys()) await caches.delete(name);
  });

test('no cache may keep the worker itself', async ({ request }) => {
  const response = await request.get('/sw.js');
  expect(response.headers()['cache-control']).toBe('no-cache, no-store, must-revalidate');
});

test('after a first visit the game loads and plays offline', async ({ page, context }) => {
  test.setTimeout(180000);
  const errors = watchForPageErrors(page);
  await page.goto('/');
  await workerReady(page);
  // The photoreal look's files are not stored at install (a Classic player never asks for them):
  // the worker stores them when a New-look run first asks for them online (decision 267).
  await reloadGame(page);
  await startNewGame(page);
  await expect
    .poll(() => page.evaluate(() => window.__soaptankPhotoreal), { timeout: 30000 })
    .toBe(true);

  await context.setOffline(true);
  const requested = watchRequests(page);
  await reloadGame(page);
  // The online run saved: offline it goes on, in the photoreal look again.
  await continueSavedRun(page);
  await expect
    .poll(() => page.evaluate(() => window.__soaptankPhotoreal), { timeout: 30000 })
    .toBe(true);
  await page.goto('/editor');
  // Play shows when all of the loading is done (device check, every file from the cache, the
  // artwork), which software graphics make slow: not the default 5 s.
  await expect(page.getByRole('button', { name: 'Play' })).toBeVisible({ timeout: 60000 });
  await passStartScreen(page);
  // Play builds the artwork before the editor opens, which a busy machine does slowly.
  await expect(page.locator('.editor-screen')).toBeVisible({ timeout: 60000 });

  // Playwright's offline switch does not reach the worker's own requests, so check too that
  // everything the offline visit asked for is stored.
  expect(requested.size).toBeGreaterThan(5);
  expect(await notStored(page, requested)).toEqual([]);
  expect(errors).toEqual([]);
});

test('with its stored files cleared the game loads from the network', async ({ page }) => {
  const errors = watchForPageErrors(page);
  await page.goto('/');
  await workerReady(page);

  await clearCaches(page);
  await reloadGame(page);
  await startNewGame(page);
  expect(errors).toEqual([]);
});

test('with the worker and its files gone the game starts and stores itself again', async ({
  page,
}) => {
  const errors = watchForPageErrors(page);
  await openGame(page);
  await workerReady(page);

  await clearCaches(page);
  await page.evaluate(async () => {
    await (await navigator.serviceWorker.getRegistration())!.unregister();
    localStorage.clear();
  });
  await reloadGame(page);
  await workerReady(page);
  expect(
    await notStored(
      page,
      new Set(['/', '/editor', '/library', '/arena', '/workshop', '/terms', '/privacy']),
    ),
  ).toEqual([]);
  await openEditor(page);
  expect(errors).toEqual([]);
});
