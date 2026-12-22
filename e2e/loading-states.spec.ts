import { expect, test, type Page } from '@playwright/test';

// The loading states of the start screen (step 2a of "photoreal is the only look", decisions 277
// to 279): loading starts when the game opens, no time limit, Play only when everything is in,
// "Try again" when the game cannot start, and the state that after a failed retry also allows a
// report (its button is step 3's).

const screen = (page: Page) => page.locator('.loading-screen');
const play = (page: Page) => page.getByRole('button', { name: 'Play', exact: true });
const tryAgain = (page: Page) => page.getByRole('button', { name: 'Try again', exact: true });
const report = (page: Page) => page.getByRole('button', { name: /report/i });
const bar = (page: Page) => page.locator('.loading-screen progress');
const barValue = (page: Page) =>
  bar(page).evaluate((element) => (element as HTMLProgressElement).value);

/** The game's WebGL2 is made to fail while `window.__noWebgl2` is true. */
async function blockWebgl2(page: Page) {
  await page.addInitScript(() => {
    (window as unknown as { __noWebgl2: boolean }).__noWebgl2 = true;
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (
      this: HTMLCanvasElement,
      type: string,
      ...rest
    ) {
      if (type === 'webgl2' && (window as unknown as { __noWebgl2: boolean }).__noWebgl2)
        return null;
      return (original as (...args: unknown[]) => unknown).call(this, type, ...rest);
    } as typeof original;
  });
}

const photorealRequests = (urls: string[]) =>
  urls.filter((url) => new URL(url).pathname.startsWith('/photoreal/'));

test('loading starts by itself, the bar moves, and Play shows only when every file is in', async ({
  page,
}) => {
  test.setTimeout(120000);
  const requests: string[] = [];
  page.on('request', (request) => requests.push(request.url()));
  // One small file is held back: everything else comes in, and Play must still wait.
  let release!: () => void;
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route('**/photoreal/reef-pieces.json*', async (route) => {
    await held;
    await route.continue();
  });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Build a tank out of bubbles.' })).toBeVisible();
  // No tap was needed: the files are on their way.
  await expect
    .poll(() => photorealRequests(requests).length, { timeout: 30000 })
    .toBeGreaterThan(10);
  await expect(screen(page)).toBeVisible();
  await expect.poll(() => barValue(page), { timeout: 60000 }).toBeGreaterThan(0.5);
  expect(await barValue(page)).toBeLessThan(1);
  await expect(play(page)).toHaveCount(0);
  await expect(bar(page)).toHaveAttribute('aria-label', 'Loading progress');
  release();
  await expect(play(page)).toBeVisible({ timeout: 60000 });
  await expect(screen(page)).toHaveCount(0);
});

test('without a connection the bar waits, says so, and loading goes on when it is back', async ({
  page,
  context,
}) => {
  test.setTimeout(120000);
  await page.route('**/photoreal/**', (route) => route.abort('internetdisconnected'));
  await page.goto('/');
  await expect(screen(page)).toBeVisible();
  await context.setOffline(true);
  await expect(screen(page)).toHaveAttribute('data-loading-state', 'no-connection');
  await expect(screen(page)).toContainText(
    'No connection. Loading goes on when you are back online.',
  );
  await expect(screen(page)).toHaveAttribute('data-dimmed', 'true');
  const still = await barValue(page);
  await page.waitForTimeout(1500);
  expect(await barValue(page)).toBe(still);
  await expect(play(page)).toHaveCount(0);
  await expect(tryAgain(page)).toHaveCount(0);
  // Back online: the waits end at once and the files come.
  await page.unroute('**/photoreal/**');
  await context.setOffline(false);
  await expect(play(page)).toBeVisible({ timeout: 60000 });
});

test('files that keep failing while online: still trying, no limit, Play when they load', async ({
  page,
}) => {
  test.setTimeout(120000);
  await page.route('**/photoreal/**', (route) => route.abort('failed'));
  await page.goto('/');
  await expect(screen(page)).toHaveAttribute('data-loading-state', 'files-failing', {
    timeout: 30000,
  });
  await expect(screen(page)).toContainText('Some files do not load. Still trying.');
  await expect(tryAgain(page)).toHaveCount(0);
  await expect(play(page)).toHaveCount(0);
  await page.unroute('**/photoreal/**');
  await expect(play(page)).toBeVisible({ timeout: 90000 });
});

test('a device without WebGL2 cannot start: no download, only Try again, the bar never moves', async ({
  page,
}) => {
  test.setTimeout(120000);
  const requests: string[] = [];
  page.on('request', (request) => requests.push(request.url()));
  await blockWebgl2(page);
  await page.goto('/');
  await expect(screen(page)).toHaveAttribute('data-loading-state', 'cannot-start');
  await expect(screen(page)).toContainText('The game cannot start.');
  await expect(tryAgain(page)).toBeVisible();
  await expect(report(page)).toHaveCount(0);
  await expect(play(page)).toHaveCount(0);
  // The bar is decoration here: hidden from screen readers, and it does not move.
  await expect(bar(page)).toHaveAttribute('aria-hidden', 'true');
  await expect(screen(page)).toHaveAttribute('data-warning', 'true');
  const still = await barValue(page);
  await page.waitForTimeout(1500);
  expect(await barValue(page)).toBe(still);
  expect(photorealRequests(requests)).toEqual([]);
});

test('after one failed retry the state allows a report; a reload in the tab keeps it; success clears it', async ({
  page,
}) => {
  test.setTimeout(150000);
  await blockWebgl2(page);
  await page.goto('/');
  await expect(screen(page)).toHaveAttribute('data-loading-state', 'cannot-start');
  expect(await page.evaluate(() => sessionStorage.getItem('soaptank.start-failed'))).toBe('device');
  // Try again: the whole attempt runs again and fails again.
  await tryAgain(page).click();
  await expect(screen(page)).toHaveAttribute('data-loading-state', 'cannot-start-retried');
  await expect(tryAgain(page)).toBeEnabled();
  // The report button itself is step 3: no dead button is drawn.
  await expect(report(page)).toHaveCount(0);
  // A reload is a retry too: the failure finds its mark at once.
  await page.reload();
  await expect(screen(page)).toHaveAttribute('data-loading-state', 'cannot-start-retried');
  // The device works now: Try again goes on to the files and Play, and the mark is gone.
  await page.evaluate(() => ((window as unknown as { __noWebgl2: boolean }).__noWebgl2 = false));
  await tryAgain(page).click();
  await expect(play(page)).toBeVisible({ timeout: 90000 });
  expect(await page.evaluate(() => sessionStorage.getItem('soaptank.start-failed'))).toBeNull();
});

test('Try again is busy for a moment, so a quick second failure is seen as a new try', async ({
  page,
}) => {
  await blockWebgl2(page);
  await page.goto('/');
  await expect(tryAgain(page)).toBeEnabled();
  await tryAgain(page).click();
  await expect(tryAgain(page)).toBeDisabled();
  await expect(tryAgain(page)).toHaveAttribute('aria-busy', 'true');
  await expect(tryAgain(page)).toBeEnabled();
});
