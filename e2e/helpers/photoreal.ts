import { expect, type Page } from '@playwright/test';
import { waitForMainMenu } from './main-menu';

/**
 * The real tank pictures in the test build, whose own picture maker draws plain circles (decision
 * 288, `tools/test-look/index.ts`). For specs that check the pictures themselves.
 */
export async function useRealPictures(page: Page) {
  await page.addInitScript(() => {
    (window as unknown as { __soaptankRealPictures: boolean }).__soaptankRealPictures = true;
  });
}

/**
 * The real game renderer in the test build, whose own one draws plain blue circles on a 2D canvas
 * (decision 288, `tools/test-look/renderer.ts`). For specs about what the game's picture shows: the
 * HUD on the canvas (`data-hud-*`), the artwork (`data-art-*`), shots, effects and the graphics
 * context. Software GL draws it slowly, so give the spec a small window where it can have one.
 *
 * `unpainted`: the whole renderer runs, but WebGL is not told to fill its triangles, which is what
 * costs the time in a big window. Only for specs that read what the renderer publishes (`data-hud-*`,
 * the canvas size) and never a pixel.
 */
export async function useRealRenderer(page: Page, options: { unpainted?: boolean } = {}) {
  await page.addInitScript((unpainted) => {
    (window as unknown as { __soaptankRealRenderer: boolean }).__soaptankRealRenderer = true;
    if (!unpainted) return;
    const gl = WebGL2RenderingContext.prototype;
    gl.drawElements = gl.drawArrays = () => {};
    gl.drawElementsInstanced = gl.drawArraysInstanced = () => {};
  }, options.unpainted ?? false);
}

/**
 * Opens an address, goes through the landing page and the menu as a new visitor does, and presses
 * PLAY: the run is on screen when this returns. `url` is where the page is opened, with or
 * without the photoreal switch. The start screen loads the photoreal files before Play shows
 * (decision 277); the press waits for it, so a fresh page takes a little longer to get going.
 */
export async function enterRunFromLanding(page: Page, url: string) {
  await page.goto(url);
  const landing = page.getByRole('heading', { name: 'Build a tank out of bubbles.' });
  await expect(landing).toBeVisible();
  await page.getByRole('button', { name: 'Play' }).click();
  await waitForMainMenu(page);
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(page.locator('.game-canvas canvas')).toBeVisible({ timeout: 30000 });
  await expect(page.getByLabel('Tank health')).toBeAttached();
}
