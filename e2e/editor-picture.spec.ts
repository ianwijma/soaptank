import { expect, test, type Page } from '@playwright/test';
import { builtInTanks } from './helpers/built-in-tanks';
import type { TankDesign, TankPart } from '../src/game/core/types';
import { watchForPageErrors } from './helpers/journey/app';
import { openMyTanks } from './helpers/journey/editor';
import { waitForMainMenu } from './helpers/main-menu';
import { useRealPictures } from './helpers/photoreal';

// The editor canvas in the photoreal film on the sand (step 9, decision 290), with the real maker.

// The real maker in software GL, and a run besides: more than a minute on a slow machine.
test.describe.configure({ timeout: 180000 });

const starter: TankDesign = builtInTanks.avatar_defaults[0];

const part = (key: string, x: number, y: number): TankPart => ({
  key,
  type: 1003,
  twin: '',
  x,
  y,
  rotation: 0,
  scale: 1,
  radius: 17.5,
});
/** Two bubbles touching on the left, and one far to the right to drag. */
const tank: TankDesign = {
  ...starter,
  id: 'picture9',
  name: 'Picture Tank',
  avatar: false,
  sourceCode: undefined,
  parts: [part('a', -80, 0), part('b', -55, 10), part('mover', 70, 0)],
};

/** Counts the GL contexts that live at each animation frame, the most at once. */
async function watchContexts(page: Page) {
  await page.addInitScript(() => {
    const seen = { contexts: [] as WebGL2RenderingContext[], mostAlive: 0 };
    (window as unknown as { __seen: typeof seen }).__seen = seen;
    const getContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (
      this: HTMLCanvasElement,
      ...args: unknown[]
    ) {
      const context = (getContext as (...a: unknown[]) => unknown).apply(this, args);
      if (
        context &&
        String(args[0]).startsWith('webgl') &&
        !seen.contexts.includes(context as WebGL2RenderingContext)
      )
        seen.contexts.push(context as WebGL2RenderingContext);
      return context;
    } as typeof getContext;
    const frame = () => {
      // (A canvas of no size is Pixi asking the GPU its limits; it never draws.)
      seen.mostAlive = Math.max(
        seen.mostAlive,
        seen.contexts.filter(
          (gl) => !gl.isContextLost() && (gl.canvas as HTMLCanvasElement).width > 0,
        ).length,
      );
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  });
}
const mostAlive = (page: Page) =>
  page.evaluate(() => (window as unknown as { __seen: { mostAlive: number } }).__seen.mostAlive);

const canvas = (page: Page) => page.locator('.editor-canvas-draw');

async function openTank(page: Page) {
  await page.goto('/editor');
  await page.getByRole('button', { name: 'Play' }).click();
  await expect(page.locator('.editor-screen')).toBeVisible();
  await page.getByRole('button', { name: 'Menu', exact: true }).click();
  await waitForMainMenu(page);
  await openMyTanks(page);
  await page.getByLabel('Import tank design').setInputFiles({
    name: 'picture.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(tank)),
  });
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await expect(page.locator('.editor-canvas')).toHaveAttribute('data-parts', '3');
}

async function ready(page: Page) {
  await expect(page.locator('.editor-sand')).toHaveAttribute('data-picture', 'ready', {
    timeout: 90000,
  });
  await expect(canvas(page)).toHaveAttribute('data-picture', 'ready', { timeout: 90000 });
}

/** Where a point of the tank is on the page. */
async function at(page: Page, point: { x: number; y: number }) {
  const box = (await canvas(page).boundingBox())!,
    [zoom, cx, cy] = (await page.locator('.editor-canvas').getAttribute('data-view'))!
      .split(' ')
      .map(Number);
  return {
    x: box.x + box.width / 2 + (point.x - cx!) * zoom!,
    y: box.y + box.height / 2 + (point.y - cy!) * zoom!,
  };
}

/** The canvas's pixels in a square round a point of the tank. */
async function around(page: Page, point: { x: number; y: number }, reach: number) {
  const spot = await at(page, point);
  return canvas(page).evaluate(
    (node, { x, y, reach }) => {
      const element = node as HTMLCanvasElement,
        box = element.getBoundingClientRect(),
        ratio = element.width / box.width;
      return Array.from(
        element
          .getContext('2d')!
          .getImageData(
            Math.round((x - box.left - reach) * ratio),
            Math.round((y - box.top - reach) * ratio),
            Math.round(2 * reach * ratio),
            Math.round(2 * reach * ratio),
          ).data,
      );
    },
    { ...spot, reach },
  );
}

/** How many of two equal reads' pixels differ by more than a rounding step. */
const changed = (a: number[], b: number[]) => {
  let count = 0;
  for (let i = 0; i < a.length; i += 4)
    if ([0, 1, 2, 3].some((c) => Math.abs(a[i + c]! - b[i + c]!) > 2)) count++;
  return count;
};

test('dragging one part leaves the other bubbles as they were, on the sand', async ({ page }) => {
  const errors = watchForPageErrors(page);
  await useRealPictures(page);
  await watchContexts(page);
  // The reads below compare pixels of two draws, so both must be rasterised the same way: Chrome
  // moves a canvas from the GPU to the CPU once it is read a few times, which changes how the edges
  // of the rings come out. Ask for the CPU from the start.
  await page.addInitScript(() => {
    const getContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (
      this: HTMLCanvasElement,
      type: string,
      options?: object,
    ) {
      return (getContext as (...a: unknown[]) => unknown).call(
        this,
        type,
        type === '2d' ? { ...options, willReadFrequently: true } : options,
      );
    } as typeof getContext;
  });
  await openTank(page);
  await ready(page);
  // No mirror: the line across the middle would else go when the lone part is picked.
  await page
    .getByRole('group', { name: 'Mirror' })
    .getByRole('button', { name: 'No mirror', exact: true })
    .click();
  await expect(page.locator('.editor-canvas')).toHaveAttribute('data-mirror-lines', '');
  // (The canvas is drawn after the screen has taken the change.)
  await page.evaluate(
    () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
  );
  const still = { x: -67, y: 5 };
  const before = await around(page, still, 30),
    moverBefore = await around(page, { x: 70, y: 0 }, 20);
  // The film is there: pixels of the bubbles are not clear.
  expect(before.filter((value, i) => i % 4 === 3 && value > 40).length).toBeGreaterThan(300);
  // To a point as far from the middle: the tank keeps its size, so the tier's ring stays.
  const from = await at(page, { x: 70, y: 0 }),
    to = await at(page, { x: 0, y: 70 });
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 8 });
  await page.mouse.up();
  await ready(page);
  expect(changed(moverBefore, await around(page, { x: 70, y: 0 }, 20))).toBeGreaterThan(100);
  await expect.poll(async () => changed(before, await around(page, still, 30))).toBe(0);
  expect(await mostAlive(page)).toBeLessThanOrEqual(2);
  expect(errors).toEqual([]);
});

test('the test arena and Play from the editor keep to two GL contexts', async ({ page }) => {
  const errors = watchForPageErrors(page);
  await useRealPictures(page);
  await watchContexts(page);
  await openTank(page);
  await ready(page);
  await page.getByRole('button', { name: 'Test in arena', exact: true }).click();
  await expect(page.locator('.game-canvas canvas')).toBeVisible({ timeout: 90000 });
  await page.waitForTimeout(3000);
  expect(await mostAlive(page)).toBeLessThanOrEqual(2);
  // A fresh page, and the tank from the library again.
  await page.goto('/');
  await page.getByRole('button', { name: 'Play' }).click();
  await waitForMainMenu(page);
  await openMyTanks(page);
  await page
    .locator('.saved-tanks article')
    .filter({ has: page.getByText(tank.name, { exact: true }) })
    .getByRole('button', { name: 'Edit', exact: true })
    .click();
  await ready(page);
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(page.getByLabel('Tank health')).toBeAttached({ timeout: 90000 });
  await page.waitForTimeout(3000);
  expect(await mostAlive(page)).toBeLessThanOrEqual(2);
  expect(errors).toEqual([]);
});

test('a lost picture context keeps the sand, and the tank comes back', async ({ page }) => {
  const errors = watchForPageErrors(page);
  await useRealPictures(page);
  await watchContexts(page);
  await openTank(page);
  await ready(page);
  const sand = await page
    .locator('.editor-sand')
    .evaluate((node) => (node as HTMLCanvasElement).toDataURL());
  await page.evaluate(() => {
    const { contexts } = (window as unknown as { __seen: { contexts: WebGL2RenderingContext[] } })
      .__seen;
    for (const gl of contexts)
      if (!gl.isContextLost()) gl.getExtension('WEBGL_lose_context')?.loseContext();
  });
  // A moved view needs a new picture: the next maker makes it.
  await page.getByRole('button', { name: 'Zoom in', exact: true }).click();
  expect(
    await page.locator('.editor-sand').evaluate((node) => (node as HTMLCanvasElement).toDataURL()),
  ).toBe(sand);
  await ready(page);
  await expect
    .poll(
      async () =>
        (await around(page, { x: -67, y: 5 }, 30)).filter((v, i) => i % 4 === 3 && v > 40).length,
      { timeout: 90000 },
    )
    .toBeGreaterThan(300);
  expect(errors).toEqual([]);
});

test('an old look keeps the drawn editor, with no sand', async ({ page }) => {
  await page.addInitScript(() => sessionStorage.setItem('soaptank.photoreal', '0'));
  await page.goto('/editor');
  await page.getByRole('button', { name: 'Play' }).click();
  await expect(page.locator('.editor-screen')).toBeVisible();
  await expect(page.locator('.editor-sand')).toHaveCount(0);
  await expect(page.locator('.editor-screen')).not.toHaveAttribute('data-sand', '');
});
