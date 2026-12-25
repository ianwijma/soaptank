import { expect, test, type Page } from '@playwright/test';
import { watchForPageErrors } from '../helpers/journey/app';
import { waitForMainMenu } from '../helpers/main-menu';
import { passStartScreen } from '../helpers/start-screen';

// The reef behind the menus (decision 296): live on a graphics context of its own, which is given
// back before a run asks for one (decision 297), over a still picture that is left when it fails.
// The test build has no reef, so this is checked on the shipped build.
test.describe.configure({ mode: 'parallel' });
test.use({ viewport: { width: 600, height: 400 } });

const live = (page: Page) => page.locator('.menu-reef canvas');
const still = (page: Page) => page.locator('.menu-reef img');

async function watchContexts(page: Page) {
  await page.addInitScript(() => {
    const log = {
      contexts: [] as WebGL2RenderingContext[],
      most: 0,
      withReef: [] as boolean[],
    };
    (window as any).__reef = log;
    const alive = () =>
      log.contexts.filter((gl) => !gl.isContextLost() && (gl.canvas as HTMLCanvasElement).width > 0)
        .length;
    (window as any).__alive = alive;
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, ...args: any[]) {
      const context = (original as any).apply(this, args);
      if (context && String(args[0]).startsWith('webgl') && !log.contexts.includes(context)) {
        log.contexts.push(context);
        log.most = Math.max(log.most, alive());
        // Once Play is pressed: was the reef's context still held when another one was made?
        if ((window as any).__playing && this.dataset.kitSheet === undefined)
          log.withReef.push(
            log.contexts.some(
              (gl) =>
                (gl.canvas as HTMLCanvasElement).dataset.mark === 'same' && !gl.isContextLost(),
            ),
          );
      }
      return context;
    } as typeof original;
  });
}
const alive = (page: Page) => page.evaluate(() => (window as any).__alive() as number);

/**
 * Opens home. The test computer has no graphics chip, and such a device keeps the still picture: the
 * page is told that it has one (`chip`), so that the live reef is made all the same.
 */
async function openHome(page: Page, { chip = true } = {}) {
  if (chip)
    await page.addInitScript(() => {
      const gl = WebGL2RenderingContext.prototype,
        read = gl.getParameter;
      // UNMASKED_RENDERER_WEBGL
      gl.getParameter = function (this: WebGL2RenderingContext, name: number) {
        return name === 0x9246 ? 'A graphics chip' : read.call(this, name);
      };
    });
  await page.goto('/');
  await passStartScreen(page);
  await waitForMainMenu(page);
}

test('the reef is live behind the menus, and gives its context back before a run', async ({
  page,
}) => {
  test.setTimeout(150000);
  const errors = watchForPageErrors(page);
  await watchContexts(page);
  await openHome(page);
  await expect(live(page)).toHaveCount(1, { timeout: 60000 });
  // One canvas over the whole window.
  expect(await live(page).boundingBox()).toEqual({ x: 0, y: 0, width: 600, height: 400 });
  // It stays the same one from screen to screen.
  await live(page).evaluate((canvas) => (canvas.dataset.mark = 'same'));
  await page.getByRole('button', { name: 'My tanks', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'MY TANKS' })).toBeVisible();
  await expect(live(page)).toHaveAttribute('data-mark', 'same');
  await page.getByRole('button', { name: 'Back to main menu' }).click();
  await waitForMainMenu(page);
  await page.evaluate(() => ((window as any).__playing = true));
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(live(page)).toHaveCount(0);
  await expect(page.getByLabel('Tank health')).toBeAttached({ timeout: 60000 });
  await expect.poll(() => alive(page), { timeout: 30000 }).toBeLessThanOrEqual(2);
  // The run asked for a context, and by then the reef had given its own back.
  const withReef = await page.evaluate(() => (window as any).__reef.withReef as boolean[]);
  expect(withReef.length).toBeGreaterThan(0);
  expect(withReef).not.toContain(true);
  // The game and the pictures, or the reef and the pictures, and for a moment the UI kit.
  expect(await page.evaluate(() => (window as any).__reef.most)).toBeLessThanOrEqual(3);
  expect(errors).toEqual([]);
});

test('without a graphics chip the still picture stays, and no reef is made', async ({ page }) => {
  await watchContexts(page);
  await openHome(page, { chip: false });
  await expect(still(page)).toBeVisible();
  await page.waitForTimeout(3000);
  await expect(live(page)).toHaveCount(0);
});

test('a lost context leaves the picture, and the reef comes back', async ({ page }) => {
  test.setTimeout(150000);
  await watchContexts(page);
  await openHome(page);
  await expect(live(page)).toHaveCount(1, { timeout: 60000 });
  await live(page).evaluate((canvas) => {
    canvas.dataset.mark = 'lost';
    const gl = (window as any).__reef.contexts.find((one: any) => one.canvas === canvas);
    gl.getExtension('WEBGL_lose_context').loseContext();
  });
  await expect(page.locator('.menu-reef canvas[data-mark="lost"]')).toHaveCount(0);
  await expect(still(page)).toBeVisible();
  await expect(live(page)).toHaveCount(1, { timeout: 30000 });
});

test('with reduced motion the reef stands still', async ({ page }) => {
  test.setTimeout(150000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  // Counts the pictures drawn into any WebGL canvas.
  await page.addInitScript(() => {
    (window as any).__draws = 0;
    const gl = WebGL2RenderingContext.prototype,
      draw = gl.drawElements;
    gl.drawElements = function (this: WebGL2RenderingContext, ...args) {
      (window as any).__draws++;
      return draw.apply(this, args);
    };
  });
  await openHome(page);
  await expect(live(page)).toHaveCount(1, { timeout: 60000 });
  // For this reason, and not because the test computer is slow.
  await expect(live(page)).toHaveAttribute('data-still', 'reduced-motion');
  const draws = () => page.evaluate(() => (window as any).__draws as number);
  // (The UI kit paints its pills too, and is done after a moment.)
  let before = -1;
  await expect
    .poll(
      async () => {
        const now = await draws(),
          same = now === before;
        before = now;
        return same;
      },
      { intervals: [1500], timeout: 30000 },
    )
    .toBe(true);
  expect(before).toBeGreaterThan(0);
});
