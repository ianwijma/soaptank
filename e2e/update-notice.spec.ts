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
const updateDialog = (page: Page) => page.getByRole('dialog', { name: 'An update is available' });
/** The dialog is dismissed when it shows; the corner notice stays. */
async function dismissDialog(page: Page) {
  await expect(updateDialog(page)).toBeVisible();
  await updateDialog(page).getByRole('button', { name: 'DISMISS', exact: true }).click();
  await expect(updateDialog(page)).toHaveCount(0);
}
const reloadButton = (page: Page) => page.getByRole('button', { name: 'RELOAD', exact: true });
const startScreen = (page: Page) =>
  page.getByRole('heading', { name: 'Build a tank out of bubbles.' });
const workerReady = (page: Page) =>
  page.waitForFunction(() => navigator.serviceWorker.controller?.state === 'activated');
// The builds' caches. The photoreal files have a cache of their own that all builds share.
const storedVersions = (page: Page) =>
  page.evaluate(async () => (await caches.keys()).filter((name) => name.startsWith('soaptank-')));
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

/**
 * The pairs of menu pieces and notices on screen that overlap: any two buttons, and a notice with
 * anything. The title lettering is not a button.
 */
const overlaps = (page: Page) =>
  page.evaluate(() => {
    const pieces = [
      '.menu-orb',
      '.menu-title .bubble-lettering',
      '.update-notice',
      '.keys-notice',
      '.save-notice',
    ].flatMap((selector) =>
      [...document.querySelectorAll(selector)]
        .map((element) => ({
          name: element.getAttribute('aria-label') ?? selector,
          button: selector === '.menu-orb',
          box: element.getBoundingClientRect(),
          empty: !element.textContent && !element.getAttribute('aria-label') && !element.firstChild,
        }))
        .filter(({ box, empty }) => !empty && box.width && box.height),
    );
    const notice = (name: string) => name.endsWith('-notice');
    return pieces.flatMap((a, index) =>
      pieces
        .slice(index + 1)
        .filter(
          (b) =>
            (notice(a.name) || notice(b.name) || (a.button && b.button)) &&
            a.box.left < b.box.right &&
            b.box.left < a.box.right &&
            a.box.top < b.box.bottom &&
            b.box.top < a.box.bottom,
        )
        .map((b) => `${a.name} / ${b.name}`),
    );
  });

for (const device of [
  { name: 'a desktop', use: { viewport: { width: 1200, height: 800 } } },
  {
    name: 'a phone held upright',
    use: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true },
  },
  {
    name: 'a phone held sideways',
    use: { viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true },
  },
])
  test.describe(device.name, () => {
    test.use(device.use);

    test(`all notices fit beside the menu with a saved run on ${device.name}`, async ({
      page,
      server,
    }) => {
      // An older profile whose own key takes the default of a later action: the pointer shows.
      await page.addInitScript(() => {
        if (!localStorage.getItem('soaptank.profile.v1'))
          localStorage.setItem(
            'soaptank.profile.v1',
            JSON.stringify({ version: 2, settings: { h1: 'Space' } }),
          );
      });
      await openGame(page);
      await workerReady(page);
      await startNewGame(page);
      await page.keyboard.press('Escape');
      await page.getByRole('button', { name: 'Main menu', exact: true }).dispatchEvent('click');
      await waitForMainMenu(page);
      server.release();
      await findNewVersion(page);
      await dismissDialog(page);
      await expect(notice(page)).toBeVisible();
      await expect(page.locator('.keys-notice')).toContainText('NO KEY SET');
      await expect(page.getByRole('button', { name: 'New game', exact: true })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Continue', exact: true })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Test arena', exact: true })).toBeVisible();
      expect(await overlaps(page)).toEqual([]);

      // With the saved run damaged, the third notice joins them.
      await page.evaluate(async () => {
        const database = await new Promise<IDBDatabase>((resolve) => {
          const open = indexedDB.open('soaptank.runs');
          open.onsuccess = () => resolve(open.result);
        });
        await new Promise<void>((resolve) => {
          const transaction = database.transaction('runs', 'readwrite');
          transaction.objectStore('runs').put('{damaged', '1.current');
          transaction.objectStore('runs').delete('1.backup');
          transaction.oncomplete = () => resolve();
        });
        database.close();
      });
      await reloadGame(page);
      await expect(page.locator('.save-notice')).toContainText('SAVED RUN COULD NOT BE READ');
      await expect(notice(page)).toBeVisible();
      await expect(page.locator('.keys-notice')).toContainText('NO KEY SET');
      await expect(page.getByRole('button', { name: 'New game', exact: true })).toBeVisible();
      expect(await overlaps(page)).toEqual([]);
    });
  });

test('a new version opens a dialog once; dismissing leaves the corner notice', async ({
  page,
  server,
}) => {
  await openGame(page);
  await workerReady(page);
  await expect(updateDialog(page)).toHaveCount(0);
  server.release();
  await findNewVersion(page);
  await expect(updateDialog(page)).toBeVisible();
  // The corner notice waits until the dialog is dismissed.
  await expect(notice(page)).toHaveCount(0);
  // Nothing behind the dialog can be reached.
  await expect(page.locator('.main-menu-controls')).toHaveAttribute('inert', '');
  await expect(page.locator('.notices')).toHaveAttribute('inert', '');
  await expect(updateDialog(page)).toBeFocused();
  // Escape dismisses it.
  await page.keyboard.press('Escape');
  await expect(updateDialog(page)).toHaveCount(0);
  await expect(reloadButton(page)).toBeVisible();
  await expect(page.locator('.notices')).not.toHaveAttribute('inert', '');
  // What is remembered is the build the worker reported, never a blank.
  expect(
    await page.evaluate(() => localStorage.getItem('soaptank.update-dialog.dismissed')),
  ).toMatch(/^[0-9a-z-]+$/);

  // The same version does not ask again after a reload; only the corner notice shows.
  await reloadGame(page);
  await expect(notice(page)).toBeVisible();
  await expect(updateDialog(page)).toHaveCount(0);
});

test('an update waits while the Feedback dialog is open: no dialog, notice or focus taken', async ({
  page,
  server,
}) => {
  await openGame(page);
  await workerReady(page);
  await page.getByRole('button', { name: 'Feedback', exact: true }).click();
  const feedback = page.getByRole('dialog', { name: 'Feedback', exact: true });
  // This server sets no site key: the dialog settles on Unavailable, whose message stays editable.
  await expect(feedback.getByText('Feedback cannot be sent right now.')).toBeVisible();
  const message = feedback.getByRole('textbox', { name: 'Your message' });
  await message.fill('A draft in progress.');
  await mark(page);
  server.release();
  await findNewVersion(page);
  // The worker has the new version, but nothing shows over the draft and the focus stays in it.
  await page.waitForTimeout(300);
  await expect(updateDialog(page)).toHaveCount(0);
  await expect(notice(page)).toHaveCount(0);
  await expect(page.locator('.notices')).toHaveAttribute('inert', '');
  await expect(message).toBeFocused();
  await expect(message).toHaveValue('A draft in progress.');
  expect(await marked(page)).toBe(true);
  // Closed, the menu offers the update as usual.
  await page.keyboard.press('Escape');
  await expect(feedback).toHaveCount(0);
  await expect(updateDialog(page)).toBeVisible();
});

test('Update now in the dialog takes the new version', async ({ page, server }) => {
  await openGame(page);
  await workerReady(page);
  server.release();
  await findNewVersion(page);
  await expect(updateDialog(page)).toBeVisible();
  await mark(page);
  await page.getByRole('button', { name: 'UPDATE NOW', exact: true }).click();
  await expect(startScreen(page)).toBeVisible();
  expect(await marked(page)).toBe(false);
  await expectStored(page, 1);
});

test('on the main menu a new version is offered, and reload takes it', async ({ page, server }) => {
  const errors = watchForPageErrors(page);
  await openGame(page);
  await workerReady(page);
  const first = await storedVersions(page);
  await expect(notice(page)).toHaveCount(0);

  server.release();
  await findNewVersion(page);
  await dismissDialog(page);
  await expect(notice(page)).toBeVisible();
  // A dialog over the menu hides it.
  await page.getByRole('button', { name: 'Enemy sources', exact: true }).click();
  await expect(notice(page)).toHaveCount(0);
  // Escape does nothing while the menu is still moving.
  await expect(page.locator('.main-menu-overlay')).toHaveAttribute('data-menu-busy', 'false');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: 'Enemy sources' })).toHaveCount(0);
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
  await dismissDialog(other);
  await expect(notice(other)).toBeVisible();
  await expect(notice(page)).toHaveCount(0);
  await expect(updateDialog(page)).toHaveCount(0);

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
  // The other window dismissed this version: only the corner notice shows here.
  await expect(updateDialog(page)).toHaveCount(0);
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
  await dismissDialog(other);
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
  await dismissDialog(page);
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
  await dismissDialog(page);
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
  await dismissDialog(page);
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
