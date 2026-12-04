import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { expect, test as base, type Page } from '@playwright/test';
import { openGame, reloadGame, watchForPageErrors } from './helpers/journey/app';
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

/** What coming back to the app does: it looks for a new worker and tidies old files. */
const comeBack = (page: Page) =>
  page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
/** Wait until only this many versions are stored, asking the worker to tidy while waiting. */
const expectStored = (page: Page, versions: number) =>
  expect
    .poll(async () => {
      await comeBack(page);
      return (await storedVersions(page)).length;
    })
    .toBe(versions);

/** Come back, then wait until the new worker has stored its version. */
async function findNewVersion(page: Page) {
  await comeBack(page);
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
  await expectStored(page, 1);
  expect(await storedVersions(page)).not.toEqual(first);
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
  // Tidying keeps them too while this window still runs the old version.
  await comeBack(other);
  await comeBack(page);
  await other.waitForTimeout(1000);
  expect(await storedVersions(page)).toHaveLength(2);

  await page.bringToFront();
  await quitToMainMenu(page);
  await expect(notice(page)).toBeVisible();
  await reloadButton(page).click();
  await expect(startScreen(page)).toBeVisible();
  expect(await marked(page)).toBe(false);
  // No window runs the old version now: its files go.
  await expectStored(page, 1);
  expect(errors).toEqual([]);
});

test('the old files go once the window that needed them is closed', async ({
  page,
  context,
  server,
}) => {
  await openGame(page);
  await workerReady(page);
  const other = await context.newPage();
  await openGame(other);

  server.release();
  await findNewVersion(page);
  await reloadButton(other).click();
  await expect(startScreen(other)).toBeVisible();
  expect(await storedVersions(other)).toHaveLength(2);

  await page.close();
  await expectStored(other, 1);
});

test('a version already waiting when the page loads is offered', async ({ page, server }) => {
  await openGame(page);
  await workerReady(page);
  server.release();
  await findNewVersion(page);

  await reloadGame(page);
  await expect(notice(page)).toBeVisible();
  // Tidying leaves the waiting version's files alone.
  await comeBack(page);
  await page.waitForTimeout(1000);
  expect(await storedVersions(page)).toHaveLength(2);
  await reloadButton(page).click();
  await expect(startScreen(page)).toBeVisible();
  await expectStored(page, 1);
});

test('a reload asked for just before Play does not land in the run', async ({ page, server }) => {
  const errors = watchForPageErrors(page);
  await openGame(page);
  await workerReady(page);
  server.release();
  await findNewVersion(page);
  // Hold the message to the waiting worker back until the run has started, as a slow takeover would.
  await page.evaluate(() => {
    const post = ServiceWorker.prototype.postMessage;
    ServiceWorker.prototype.postMessage = function (message: unknown) {
      if (message !== 'skip-waiting') return post.call(this, message);
      (window as any).deliver = () => post.call(this, message);
    };
  });
  await reloadButton(page).click();
  await mark(page);
  await startNewGame(page);

  await page.evaluate(() => (window as any).deliver());
  await page.waitForFunction(async () => {
    const registration = await navigator.serviceWorker.getRegistration();
    return !registration?.waiting && registration?.active?.state === 'activated';
  });
  await page.waitForTimeout(1000);
  expect(await marked(page)).toBe(true);
  await expect(page.locator('.game-canvas canvas')).toBeVisible();
  await expect(notice(page)).toHaveCount(0);
  // The run still has the files it was loaded with, and the reload is offered afterwards.
  expect(await storedVersions(page)).toHaveLength(2);
  await quitToMainMenu(page);
  await reloadButton(page).click();
  await expect(startScreen(page)).toBeVisible();
  expect(errors).toEqual([]);
});

test('no reload is offered while the profile cannot be saved', async ({ page, server }) => {
  await openGame(page);
  await workerReady(page);
  server.release();
  await findNewVersion(page);
  await expect(notice(page)).toBeVisible();

  await page.evaluate(() => {
    Storage.prototype.setItem = () => {
      throw new DOMException('full', 'QuotaExceededError');
    };
  });
  // Closing the settings saves the profile.
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await expect(page.locator('.main-menu-overlay')).toHaveAttribute('data-menu-busy', 'false');
  await page.keyboard.press('Escape');
  await expect(page.getByText('LOCAL SAVING UNAVAILABLE')).toBeVisible();
  await expect(page.locator('.main-menu-overlay [role="dialog"]')).toHaveCount(0);
  await expect(notice(page)).toHaveCount(0);
});
