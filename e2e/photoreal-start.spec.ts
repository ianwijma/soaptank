import { expect, test, type Page, type Route } from '@playwright/test';
import { passStartScreen } from './helpers/start-screen';
import { watchForPageErrors } from './helpers/journey/app';
import { waitForMainMenu } from './helpers/main-menu';
import { useRealRenderer } from './helpers/photoreal';

// The start of a run (docs/photoreal-only-spec.md, section 2): slow is waited for under "Preparing",
// a start that fails says "cannot start" with Try again, and no failure leads to another look.

test.use({ serviceWorkers: 'block' });
test.beforeEach(({ page }) => useRealRenderer(page));

type Faults = typeof window & { __noGraphics?: boolean };

const screen = (page: Page) => page.locator('.run-start .loading-screen');
const health = (page: Page) => page.getByLabel('Tank health');
const tryAgain = (page: Page) => page.getByRole('button', { name: 'Try again' });
const report = (page: Page) => page.getByRole('button', { name: 'Report a problem' });
const mark = (page: Page) =>
  page.evaluate(() => sessionStorage.getItem('soaptank.start-failed') as string | null);

test('a slow start waits under Preparing; a failing one says so and can be tried again', async ({
  page,
}) => {
  test.setTimeout(180000);
  const errors = watchForPageErrors(page);
  await page.addInitScript(() => {
    const get = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (
      this: HTMLCanvasElement,
      ...args: unknown[]
    ) {
      if ((window as Faults).__noGraphics && String(args[0]).startsWith('webgl')) return null;
      return Reflect.apply(get, this, args);
    } as typeof get;
  });
  // The guns are held back until the test lets them come.
  const held: Route[] = [];
  let slow = true;
  await page.route(/\/photoreal\/(guns\/|gun-models)/, (route) =>
    slow ? void held.push(route) : route.continue(),
  );
  await page.setViewportSize({ width: 600, height: 400 });
  await page.goto('/');
  await passStartScreen(page);
  await waitForMainMenu(page);
  await page.getByRole('button', { name: 'Play', exact: true }).click();

  // Slow, and longer than the old 8 s limit: still preparing, nothing of the run on screen.
  await expect(screen(page)).toHaveAttribute('data-loading-state', 'preparing', { timeout: 30000 });
  await expect(page.getByRole('progressbar', { name: 'Loading progress' })).toBeVisible();
  await page.waitForTimeout(10000);
  await expect(screen(page)).toHaveAttribute('data-loading-state', 'preparing');
  await expect(health(page)).toHaveCount(0);
  await expect(tryAgain(page)).toHaveCount(0);
  slow = false;
  for (const route of held) await route.continue().catch(() => {});
  await expect(health(page)).toBeAttached({ timeout: 60000 });
  await expect(page.locator('.run-start')).toHaveCount(0);
  await expect(page.locator('.game-canvas canvas')).toBeVisible();
  expect(await page.evaluate(() => window.__soaptankPhotoreal)).toBe(true);

  // A device that will not give the run its graphics.
  await page.reload();
  await passStartScreen(page);
  await waitForMainMenu(page);
  await page.evaluate(() => ((window as Faults).__noGraphics = true));
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await expect(screen(page)).toHaveAttribute('data-loading-state', 'cannot-start', {
    timeout: 60000,
  });
  await expect(
    page.locator('.run-start').getByText('The game cannot start.').first(),
  ).toBeVisible();
  await expect(tryAgain(page)).toBeFocused();
  await expect(report(page)).toHaveCount(0);
  await expect(health(page)).toHaveCount(0);
  expect(await mark(page)).toBe('run');

  // The same fault again: a failed retry, so it can be reported.
  await page.keyboard.press('Enter');
  await expect(screen(page)).toHaveAttribute('data-loading-state', 'cannot-start-retried', {
    timeout: 60000,
  });
  await expect(tryAgain(page)).toBeFocused();
  await report(page).click();
  const form = page.getByRole('dialog', { name: /feedback/i });
  await expect(form.getByRole('textbox').first()).toHaveValue('Loading issue');
  await page.keyboard.press('Escape');
  await expect(form).toHaveCount(0);

  // The fault is gone: the same run, continued.
  await page.evaluate(() => ((window as Faults).__noGraphics = false));
  await tryAgain(page).click();
  await expect(health(page)).toBeAttached({ timeout: 60000 });
  await expect(page.locator('.run-start')).toHaveCount(0);
  expect(await page.evaluate(() => window.__soaptankPhotoreal)).toBe(true);
  expect(await mark(page)).toBeNull();
  expect(errors).toEqual([]);
});
