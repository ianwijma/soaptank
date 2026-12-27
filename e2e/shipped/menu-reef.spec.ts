import { expect, test, type Page } from '@playwright/test';
import { watchForPageErrors } from '../helpers/journey/app';
import { waitForMainMenu } from '../helpers/main-menu';
import { passStartScreen } from '../helpers/start-screen';

// The reef behind the menus (decision 296): live on a graphics context of its own, which is given
// back before a run asks for one (decision 297), over a still picture that is left when it fails.
// The test build has no reef, so this is checked on the shipped build.
test.describe.configure({ mode: 'parallel' });
test.use({ viewport: { width: 600, height: 400 } });

// (Deeper in it lie the pictures of a flight.)
const live = (page: Page) => page.locator('.menu-reef > canvas');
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

test('the camera flies to My tanks and back, and the screens end where they belong', async ({
  page,
}) => {
  test.setTimeout(150000);
  const errors = watchForPageErrors(page);
  // The test computer draws slowly, and over a slow reef nothing flies: the page's clock is held, and
  // goes on by quick frames only.
  await page.clock.install();
  const run = async (until: () => Promise<boolean>, frames = 1500) => {
    for (let i = 0; i < frames; i++) {
      if (await until()) return;
      await page.clock.runFor(32);
    }
    throw new Error('it did not get there');
  };
  await page.addInitScript(() => {
    const gl = WebGL2RenderingContext.prototype,
      read = gl.getParameter;
    gl.getParameter = function (this: WebGL2RenderingContext, name: number) {
      return name === 0x9246 ? 'A graphics chip' : read.call(this, name);
    };
  });
  await page.goto('/');
  await expect(page.locator('.menu-reef')).toBeAttached({ timeout: 60000 });
  // (Well ahead: the clock still runs until the page hears of it.)
  await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 10000);
  const at = (place: string) => async () =>
      (await page.locator(`.menu-reef canvas[data-place="${place}"]`).count()) > 0,
    left = (selector: string) =>
      page.locator(selector).evaluate((node) => Math.round(node.getBoundingClientRect().left)),
    menuIn = async () =>
      (await page.locator('.foam-menu[data-menu-parked="false"]').count()) > 0 &&
      (await at('home')());
  await run(menuIn);
  await page.locator('[data-menu-control="partsPacks_btn"]').evaluate((node: HTMLElement) => {
    node.click();
  });
  // Off: My tanks is on its way from the left, and home, out of reach, leaves to the right.
  await run(at('flying'));
  await page.clock.runFor(200);
  const library = page.getByTestId('library-screen');
  expect(await left('.library-screen')).toBeLessThan(-100);
  expect(await left('.foam-space')).toBeGreaterThan(20);
  await expect(page.locator('.foam-menu')).toHaveAttribute('inert', '');
  // With its words still on it.
  await expect(page.locator('.foam-play .foam-word')).toHaveText('Play');
  await run(at('tanks'), 100);
  await page.clock.runFor(100);
  expect(await left('.library-screen')).toBe(0);
  await expect(library).toHaveCSS('translate', 'none');
  await expect(page.locator('.foam-menu')).toHaveCount(0);
  // And back.
  await library.getByRole('button', { name: 'Back to main menu' }).evaluate((node: HTMLElement) => {
    node.click();
  });
  await run(at('flying'));
  await run(menuIn, 200);
  await page.clock.runFor(100);
  expect(await left('.foam-space')).toBe(0);
  // The reef is lost halfway: My tanks is there at once, and home is not left lying over it.
  await page.locator('[data-menu-control="partsPacks_btn"]').evaluate((node: HTMLElement) => {
    node.click();
  });
  await run(at('flying'));
  await page.clock.runFor(200);
  await live(page).evaluate((canvas: HTMLCanvasElement) =>
    canvas.getContext('webgl2')!.getExtension('WEBGL_lose_context')!.loseContext(),
  );
  await run(async () => (await live(page).count()) === 0, 20);
  await page.clock.runFor(32);
  expect(await left('.library-screen')).toBe(0);
  expect(
    await page
      .locator('.foam-space')
      .evaluateAll((all) => all.map((node) => node.getBoundingClientRect().left >= innerWidth)),
  ).not.toContain(false);
  expect(errors).toEqual([]);
});

test('a flight takes home away to Build and to a run, on pictures of the reef', async ({
  page,
}) => {
  test.setTimeout(150000);
  const errors = watchForPageErrors(page);
  // The test computer draws slowly, and over a slow reef nothing flies: quick frames, as above.
  await page.clock.install();
  await page.addInitScript(() => {
    const gl = WebGL2RenderingContext.prototype,
      read = gl.getParameter;
    gl.getParameter = function (this: WebGL2RenderingContext, name: number) {
      return name === 0x9246 ? 'A graphics chip' : read.call(this, name);
    };
  });
  await page.goto('/');
  await expect(page.locator('.menu-reef')).toBeAttached({ timeout: 60000 });
  await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 10000);
  const atHome = async () => {
    for (let i = 0; i < 1500; i++) {
      if (
        (await page.locator('.foam-menu[data-painted="true"][data-menu-parked="false"]').count()) &&
        (await page.locator('.menu-reef canvas[data-place="home"]').count())
      )
        return;
      await page.clock.runFor(32);
    }
    throw new Error('home did not come');
  };
  /** Presses a button of home; what there is of a flight in the frame after that. */
  const press = (id: string) =>
    page.evaluate(async (id) => {
      document.querySelector<HTMLElement>(`[data-menu-control="${id}"]`)!.click();
      await Promise.resolve();
      const flight = document.querySelector<HTMLElement>('.menu-flight'),
        starts = (selector: string) =>
          document.querySelector(selector)?.getAnimations()[0]?.effect?.getTiming().duration;
      return {
        to: flight?.dataset.flight,
        words: flight?.querySelector('.foam-play .foam-word')?.textContent,
        inert: flight?.inert,
        reef: starts('.menu-flight > canvas'),
        screen: starts('.editor-screen'),
        live: document.querySelectorAll('.menu-reef > canvas').length,
      };
    }, id);
  await atHome();
  // The editor comes in with the reef, which has given its context back.
  expect(await press('enemyCreator_btn')).toEqual({
    to: 'editor',
    words: 'Play',
    inert: true,
    reef: 1300,
    screen: 1300,
    live: 0,
  });
  // (The browser moves it, on its own clock.)
  await expect(page.locator('.menu-flight')).toHaveCount(0, { timeout: 15000 });
  const editor = page.locator('.editor-screen');
  expect((await editor.boundingBox())!.x).toBe(0);
  await editor
    .getByRole('button', { name: 'Menu', exact: true })
    .evaluate((node: HTMLElement) => node.click());
  await atHome();
  // Back while it flies: home is there again, and nothing of the flight lies over it.
  expect(await press('arena_btn')).toMatchObject({ to: 'arena', reef: 1300, live: 0 });
  await page.evaluate(() => history.back());
  await atHome();
  await expect(page.locator('.menu-flight')).toHaveCount(0);
  expect(await press('play_btn')).toMatchObject({ to: 'run', words: 'Play', live: 0 });
  // It stays until the run's first picture, and goes with it.
  await page.clock.resume();
  await expect(page.getByLabel('Tank health')).toBeAttached({ timeout: 60000 });
  await expect(page.locator('.menu-flight')).toHaveCount(0);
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
  // And nothing flies: the editor is there at once.
  await page.getByRole('button', { name: 'Enemy tank creator', exact: true }).click();
  await expect(page.locator('.editor-screen')).toBeVisible();
  await expect(page.locator('.menu-flight')).toHaveCount(0);
});
