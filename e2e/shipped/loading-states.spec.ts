import { expect, test, type Page } from '@playwright/test';

// The loading states of the start screen (step 2a of "photoreal is the only look", decisions 277
// to 279): loading starts when the game opens, no time limit, Play only when everything is in,
// "Try again" when the game cannot start, and the state that after a failed retry also allows a
// report (the button and its form: `loading-report.spec.ts`).

const screen = (page: Page) => page.locator('.loading-screen');
const play = (page: Page) => page.getByRole('button', { name: 'Play', exact: true });
const tryAgain = (page: Page) => page.getByRole('button', { name: 'Try again', exact: true });
const report = (page: Page) => page.getByRole('button', { name: /report/i });
const bar = (page: Page) => page.locator('.loading-screen progress');
const barValue = (page: Page) =>
  bar(page).evaluate((element) => (element as HTMLProgressElement).value);

/** The game's WebGL2 is made to fail while `window.__noWebgl2` is true; `__asked` counts the asks. */
async function blockWebgl2(page: Page) {
  await page.addInitScript(() => {
    const flags = window as unknown as { __noWebgl2: boolean; __asked: number };
    flags.__noWebgl2 = true;
    flags.__asked = 0;
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (
      this: HTMLCanvasElement,
      type: string,
      ...rest
    ) {
      if (type === 'webgl2') flags.__asked++;
      if (type === 'webgl2' && flags.__noWebgl2) return null;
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
  // The report button shows now (its form is tested in `loading-report.spec.ts`).
  await expect(report(page)).toBeVisible();
  // A reload is a retry too: the failure finds its mark at once.
  await page.reload();
  await expect(screen(page)).toHaveAttribute('data-loading-state', 'cannot-start-retried');
  // The device works now: Try again goes on to the files and Play, and the mark is gone.
  await page.evaluate(() => ((window as unknown as { __noWebgl2: boolean }).__noWebgl2 = false));
  await tryAgain(page).click();
  await expect(play(page)).toBeVisible({ timeout: 90000 });
  expect(await page.evaluate(() => sessionStorage.getItem('soaptank.start-failed'))).toBeNull();
  // The button that had the focus is gone: the focus moves to Play, so the keyboard goes on there.
  await expect(play(page)).toBeFocused();
});

/**
 * Try again is busy for half a second, and on a slow machine the press alone can take longer: the page
 * itself records each time the button turns busy or free. With `pressAgain` it is pressed once more in
 * the moment it turns busy.
 */
async function recordBusy(page: Page, { pressAgain = false } = {}) {
  await tryAgain(page).evaluate((button, pressAgain) => {
    const seen: Busy[] = [];
    (window as unknown as { __busy: Busy[] }).__busy = seen;
    new MutationObserver(() => {
      const busy = button.getAttribute('aria-busy');
      seen.push({
        at: performance.now(),
        busy,
        disabled: button.getAttribute('aria-disabled'),
        focused: document.activeElement === button,
      });
      if (pressAgain && busy === 'true') (button as HTMLElement).click();
    }).observe(button, { attributeFilter: ['aria-busy'] });
  }, pressAgain);
}
type Busy = { at: number; busy: string | null; disabled: string | null; focused: boolean };
const busySoFar = (page: Page) =>
  page.evaluate(() => (window as unknown as { __busy: Busy[] }).__busy.slice());
/** How often the page has asked for WebGL2: a start attempt that fails always asks as often. */
const asked = (page: Page) =>
  page.evaluate(() => (window as unknown as { __asked: number }).__asked);

test('Try again is busy for a moment, so a quick second failure is seen as a new try', async ({
  page,
}) => {
  await blockWebgl2(page);
  await page.goto('/');
  await expect(tryAgain(page)).toBeEnabled();
  await recordBusy(page);
  await tryAgain(page).click();
  await expect
    .poll(() => busySoFar(page))
    .toMatchObject([
      { busy: 'true', disabled: 'true' },
      { busy: 'false', disabled: 'false' },
    ]);
  // Half a second (`TRY_AGAIN_MIN_MS`), however fast the attempt fails.
  const [busy, free] = await busySoFar(page);
  expect(free!.at - busy!.at).toBeGreaterThan(400);
  await expect(tryAgain(page)).toBeEnabled();
});

test('Try again keeps the keyboard focus while it is busy', async ({ page }) => {
  await blockWebgl2(page);
  await page.goto('/');
  await expect(tryAgain(page)).toBeEnabled();
  await recordBusy(page, { pressAgain: true });
  const oneAttempt = await asked(page);
  expect(oneAttempt).toBeGreaterThan(0);
  await tryAgain(page).focus();
  await page.keyboard.press('Enter');
  // Busy, not disabled for the browser: the focus is still on the button, then and after.
  const once = [
    { busy: 'true', focused: true },
    { busy: 'false', focused: true },
  ];
  await expect.poll(() => busySoFar(page)).toMatchObject(once);
  // The second press, made while it was busy, started nothing: one attempt on top of the first.
  await page.waitForTimeout(700);
  expect(await asked(page)).toBe(2 * oneAttempt);
  expect(await busySoFar(page)).toMatchObject(once);
  await expect(tryAgain(page)).toBeFocused();
});

/** Records what the screen reader region says, in order (its text at every change). */
async function recordSpoken(page: Page) {
  await page.evaluate(() => {
    const region = document.querySelector('.loading-announcer')!;
    const spoken: string[] = [];
    (window as unknown as { __spoken: string[] }).__spoken = spoken;
    new MutationObserver(() => spoken.push(region.textContent ?? '')).observe(region, {
      childList: true,
      characterData: true,
      subtree: true,
    });
  });
}
const spokenSoFar = (page: Page) =>
  page.evaluate(() => (window as unknown as { __spoken: string[] }).__spoken.slice());

test('screen readers: one region on the page from the start; a repeated failure and Play are said', async ({
  page,
}) => {
  test.setTimeout(150000);
  await blockWebgl2(page);
  await page.goto('/');
  // Already there while loading, with no text: it does not mount together with its words.
  const region = page.locator('.loading-announcer');
  await expect(region).toHaveCount(1);
  await expect(region).toHaveAttribute('role', 'status');
  await expect(screen(page)).toHaveAttribute('data-loading-state', 'cannot-start');
  await expect(region).toHaveText('The game cannot start.');
  // The same failure again: the text is the same, but it is said again (emptied, then filled).
  await recordSpoken(page);
  await tryAgain(page).click();
  await expect.poll(async () => (await spokenSoFar(page)).includes('')).toBe(true);
  await expect(region).toHaveText('The game cannot start.');
  const spoken = await spokenSoFar(page);
  expect(spoken[spoken.length - 1]).toBe('The game cannot start.');
  expect(spoken.indexOf('')).toBeLessThan(spoken.lastIndexOf('The game cannot start.'));
  // The device works: Play is announced when it appears.
  await page.evaluate(() => ((window as unknown as { __noWebgl2: boolean }).__noWebgl2 = false));
  await expect(tryAgain(page)).toBeEnabled();
  await tryAgain(page).click();
  await expect(play(page)).toBeVisible({ timeout: 90000 });
  await expect(region).toHaveText('Ready. Press Play.');
});

/**
 * The device check's own chunk is made to fail to load while `state.blocked` is true: any script
 * that holds the check's code (it reads the graphics chip's name) is refused.
 */
async function blockDeviceCheckChunk(page: Page) {
  const state = { blocked: true, hits: 0, url: '', askedAfter: 0 };
  await page.route('**/_next/static/**/*.js', async (route) => {
    if (!state.blocked) {
      // Counts the asks for the chunk once it is let through.
      if (route.request().url() === state.url) state.askedAfter++;
      return route.continue();
    }
    const response = await route.fetch();
    const body = await response.text();
    if (body.includes('WEBGL_debug_renderer_info')) {
      state.hits++;
      state.url = route.request().url();
      return route.abort('failed');
    }
    return route.fulfill({ response, body });
  });
  return state;
}

test('the device check chunk that does not load while online: the screen says so and keeps trying', async ({
  page,
}) => {
  test.setTimeout(150000);
  const chunk = await blockDeviceCheckChunk(page);
  await page.goto('/');
  // Not a silent loop at 0 %: after 3 failed rounds the screen says that files do not load.
  await expect(screen(page)).toHaveAttribute('data-loading-state', 'files-failing', {
    timeout: 30000,
  });
  await expect(screen(page)).toContainText('Some files do not load. Still trying.');
  expect(chunk.hits).toBeGreaterThanOrEqual(3);
  await expect(play(page)).toHaveCount(0);
  chunk.blocked = false;
  await expect(play(page)).toBeVisible({ timeout: 90000 });
});

test('the device check chunk that does not load offline: no connection is said, and online asks again at once', async ({
  page,
  context,
}) => {
  test.setTimeout(150000);
  const chunk = await blockDeviceCheckChunk(page);
  await page.goto('/');
  await expect.poll(() => chunk.hits, { timeout: 30000 }).toBeGreaterThan(0);
  await context.setOffline(true);
  await expect(screen(page)).toHaveAttribute('data-loading-state', 'no-connection');
  await expect(screen(page)).toContainText(
    'No connection. Loading goes on when you are back online.',
  );
  // Let the waits grow (1, 2, 4 s): the next one is 8 s. The connection coming back must not wait.
  await expect.poll(() => chunk.hits, { timeout: 30000 }).toBeGreaterThanOrEqual(4);
  chunk.blocked = false;
  await context.setOffline(false);
  // Asked again within 3 s, not when the 8 s wait is over.
  await expect.poll(() => chunk.askedAfter, { timeout: 3000 }).toBeGreaterThan(0);
  await expect(play(page)).toBeVisible({ timeout: 90000 });
});

test('an offline start with every file stored never says "no connection"', async ({ page }) => {
  test.setTimeout(240000);
  await page.goto('/');
  await expect(play(page)).toBeVisible({ timeout: 90000 });
  // From now on this page believes it is offline: the network answers nothing for the files and
  // the browser says so. Everything is in Cache Storage from the visit above.
  await page.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, 'onLine', { get: () => false });
    const seen: string[] = ((window as unknown as { __states: string[] }).__states = []);
    new MutationObserver(() => {
      const state = document.querySelector('.loading-screen')?.getAttribute('data-loading-state');
      if (state && seen[seen.length - 1] !== state) seen.push(state);
    }).observe(document, { subtree: true, childList: true, attributes: true });
  });
  await page.route('**/photoreal/**', (route) => route.abort('internetdisconnected'));
  await page.reload();
  await expect(play(page)).toBeVisible({ timeout: 90000 });
  const states = await page.evaluate(() => (window as unknown as { __states: string[] }).__states);
  expect(states).not.toContain('no-connection');
});
