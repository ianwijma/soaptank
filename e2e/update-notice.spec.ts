import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { expect, test as base, type Page } from '@playwright/test';
import { openGame, watchForPageErrors } from './helpers/journey/app';
import { quitToMainMenu, startNewGame } from './helpers/journey/play';
import { waitForMainMenu } from './helpers/main-menu';

/**
 * The built game behind a server of its own, which can release a new version: the same build with
 * the worker's `VERSION` changed. The browser takes that for a new worker, so the handover from
 * the old worker to the new one is the real one.
 */
async function releasingServer(upstream: string) {
  let releases = 0;
  const server = createServer((request, response) => {
    void (async () => {
      const answer = await fetch(new URL(request.url!, upstream));
      let body = Buffer.from(await answer.arrayBuffer());
      if (request.url === '/sw.js' && releases)
        body = Buffer.from(
          body.toString().replace("const VERSION = '", `const VERSION = '${releases}-`),
        );
      response.writeHead(answer.status, {
        'content-type': answer.headers.get('content-type') ?? 'application/octet-stream',
        'cache-control': answer.headers.get('cache-control') ?? 'no-cache',
      });
      response.end(body);
    })().catch(() => response.destroy());
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    release: () => void releases++,
    close() {
      server.closeAllConnections();
      server.close();
    },
  };
}

const test = base.extend<{ server: Awaited<ReturnType<typeof releasingServer>> }>({
  server: async ({}, use, testInfo) => {
    const server = await releasingServer(testInfo.project.use.baseURL!);
    await use(server);
    server.close();
  },
  baseURL: async ({ server }, use) => use(server.url),
});
test.use({ serviceWorkers: 'allow' });
test.describe.configure({ mode: 'parallel' });

const notice = (page: Page) => page.getByText('UPDATE READY');
const reloadButton = (page: Page) => page.getByRole('button', { name: 'RELOAD', exact: true });
const startScreen = (page: Page) =>
  page.getByRole('heading', { name: 'Build a tank out of bubbles.' });
const workerReady = (page: Page) =>
  page.waitForFunction(() => navigator.serviceWorker.controller?.state === 'activated');
const storedVersions = (page: Page) => page.evaluate(() => caches.keys());
/** A mark that a reload removes. */
const mark = (page: Page) => page.evaluate(() => ((window as any).sameLoad = true));
const marked = (page: Page) => page.evaluate(() => (window as any).sameLoad === true);

/** What coming back to the app does; then wait until the new worker has stored its version. */
async function findNewVersion(page: Page) {
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await page.waitForFunction(
    async () => !!(await navigator.serviceWorker.getRegistration())?.waiting,
  );
}

test('on the main menu a new version is offered, and reload takes it', async ({ page, server }) => {
  const errors = watchForPageErrors(page);
  await openGame(page);
  await workerReady(page);
  const first = await storedVersions(page);
  await expect(notice(page)).toHaveCount(0);

  server.release();
  await findNewVersion(page);
  await expect(notice(page)).toBeVisible();
  // A dialog over the menu hides it.
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(notice(page)).toHaveCount(0);
  // Escape does nothing while the menu is still moving.
  await expect(page.locator('.main-menu-overlay')).toHaveAttribute('data-menu-busy', 'false');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: 'Choose your tanks' })).toHaveCount(0);
  await expect(notice(page)).toBeVisible();

  await mark(page);
  await reloadButton(page).click();
  await expect(startScreen(page)).toBeVisible();
  expect(await marked(page)).toBe(false);
  const second = await storedVersions(page);
  expect(second).toHaveLength(1);
  expect(second).not.toEqual(first);
  await page.getByRole('button', { name: 'Play' }).click();
  await waitForMainMenu(page);
  await expect(notice(page)).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('a run is not interrupted, also when another window takes the new version', async ({
  page,
  context,
  server,
}) => {
  const errors = watchForPageErrors(page);
  await openGame(page);
  await workerReady(page);
  await startNewGame(page);
  const other = await context.newPage();
  await openGame(other);
  await mark(page);

  server.release();
  await findNewVersion(page);
  await expect(notice(other)).toBeVisible();
  await expect(notice(page)).toHaveCount(0);

  await reloadButton(other).click();
  await expect(startScreen(other)).toBeVisible();
  // The run goes on: no reload, no notice, and the files it was loaded with are still stored.
  await expect(page.locator('.game-canvas canvas')).toBeVisible();
  await expect(notice(page)).toHaveCount(0);
  expect(await marked(page)).toBe(true);
  expect(await storedVersions(page)).toHaveLength(2);

  await page.bringToFront();
  await quitToMainMenu(page);
  await expect(notice(page)).toBeVisible();
  await reloadButton(page).click();
  await expect(startScreen(page)).toBeVisible();
  expect(await marked(page)).toBe(false);
  expect(errors).toEqual([]);
});
