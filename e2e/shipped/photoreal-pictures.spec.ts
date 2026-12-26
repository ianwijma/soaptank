import { expect, test, type Locator, type Page } from '@playwright/test';
import { passStartScreen } from '../helpers/start-screen';
import { contextsAtRest, expectFewContexts } from '../helpers/contexts';
import { watchForPageErrors } from '../helpers/journey/app';
import { enterRunFromLanding } from '../helpers/photoreal';
import { withWorld } from '../helpers/wide-window';

// The build players get shows real photoreal pictures: an upgrade card, the tank information
// portrait, the editor's canvas and a part icon (steps 7 to 9, decision 290).

test.describe.configure({ timeout: 420000 });

/** Keeps every GL context made and notes, at each animation frame, how many of them live. */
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
        // (The UI kit's own is counted by `helpers/contexts.ts`.)
        seen.contexts.filter(
          (gl) =>
            !gl.isContextLost() &&
            (gl.canvas as HTMLCanvasElement).width > 0 &&
            (gl.canvas as HTMLCanvasElement).dataset.kitSheet === undefined,
        ).length,
      );
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  });
}

/**
 * The share of a canvas's painted pixels that are see-through: the soap film is mostly so, where
 * drawn art (and the test build's circles) is solid.
 */
const seeThrough = (canvas: Locator) =>
  canvas.evaluate((node) => {
    const element = node as HTMLCanvasElement;
    const { data } = element.getContext('2d')!.getImageData(0, 0, element.width, element.height);
    let painted = 0,
      thin = 0;
    for (let i = 3; i < data.length; i += 4) {
      if (data[i]! < 8) continue;
      painted++;
      if (data[i]! < 200) thin++;
    }
    return painted > 100 ? thin / painted : 0;
  });

async function photoreal(canvas: Locator) {
  await expect(canvas).toHaveAttribute('data-picture', 'ready', { timeout: 180000 });
  expect(await seeThrough(canvas)).toBeGreaterThan(0.3);
}

test('the upgrade card and the portrait are photoreal, in two GL contexts at rest', async ({
  page,
}) => {
  const errors = watchForPageErrors(page);
  await watchContexts(page);
  await page.setViewportSize({ width: 600, height: 400 });
  await enterRunFromLanding(page, '/');
  await withWorld(page, (world) => {
    world.growth = world.growthLength;
  });
  const menu = page.getByRole('dialog', { name: 'Upgrade your tank', exact: true });
  await expect(menu).toBeVisible({ timeout: 60000 });
  const card = menu.locator('canvas.tank-preview').first();
  await photoreal(card);
  await menu.locator('.upgrade-pick').first().click();
  await expect(menu).toBeHidden({ timeout: 60000 });
  await page.keyboard.press('Escape');
  // The foam of the pause screen comes to rest: left alone it is not painted, and holds no context.
  await expect(page.locator('.pause-foam')).toHaveAttribute('data-painted', 'true');
  await contextsAtRest(page);
  await page.getByRole('button', { name: 'My tank', exact: true }).click();
  await photoreal(page.locator('.tank-portrait canvas'));
  await expectFewContexts(page);
  expect(errors).toEqual([]);
});

test('the editor canvas and a part icon are photoreal, on the sand', async ({ page }) => {
  const errors = watchForPageErrors(page);
  await watchContexts(page);
  await page.goto('/editor');
  await passStartScreen(page);
  await expect(page.locator('.editor-screen')).toBeVisible({ timeout: 180000 });
  await expect(page.locator('.editor-sand')).toHaveAttribute('data-picture', 'ready', {
    timeout: 180000,
  });
  const card = page.locator('.editor-card[data-part="1004"]');
  await photoreal(card.locator('canvas'));
  await card.click();
  const canvas = page.locator('.editor-canvas-draw'),
    box = (await canvas.boundingBox())!,
    at = { x: box.width / 2 + 60, y: box.height / 2 + 40 };
  await canvas.click({ position: at });
  await expect(canvas).toHaveAttribute('data-picture', 'ready', { timeout: 180000 });
  // Inside the placed bubble: the film lets the sand through (an alpha no ring's line or fill has,
  // and never the solid one of the drawn art).
  const filmShare = () =>
    canvas.evaluate((node, at) => {
      const element = node as HTMLCanvasElement,
        ratio = element.width / element.getBoundingClientRect().width;
      const { data } = element
        .getContext('2d')!
        .getImageData((at.x - 8) * ratio, (at.y - 8) * ratio, 16 * ratio, 16 * ratio);
      let film = 0;
      for (let i = 3; i < data.length; i += 4) if (data[i]! > 30 && data[i]! < 230) film++;
      return film / (data.length / 4);
    }, at);
  await expect.poll(filmShare, { timeout: 60000 }).toBeGreaterThan(0.5);
  await expectFewContexts(page);
  expect(errors).toEqual([]);
});
