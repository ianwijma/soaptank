import { expect, type Page } from '@playwright/test';

/**
 * What a spec's own watcher keeps on the page: every GL context made, and how many of the game's and
 * the pictures' lived at most (the UI kit's sheet, `data-kit-sheet`, left out).
 */
type Log = { contexts: (WebGL2RenderingContext | WebGLRenderingContext)[]; mostAlive: number };

const read = (page: Page) =>
  page.evaluate(() => {
    const { __seen, __pictures, __repair } = window as unknown as Record<string, Log | undefined>,
      { contexts, mostAlive } = (__seen ?? __pictures ?? __repair)!,
      live = contexts
        .filter((gl) => !gl.isContextLost() && (gl.canvas as HTMLCanvasElement).width > 0)
        .map((gl) => gl.canvas as HTMLCanvasElement);
    return {
      most: mostAlive,
      now: live.length,
      kit: live.filter((canvas) => canvas.dataset.kitSheet !== undefined).length,
    };
  });

/** Waits until the UI kit has given its context back: the game's and the pictures' are left. */
export async function contextsAtRest(page: Page) {
  await expect.poll(async () => (await read(page)).kit, { timeout: 30000 }).toBe(0);
  expect((await read(page)).now).toBeLessThanOrEqual(2);
}

/**
 * The rule (decision 297; `docs/photoreal-only-spec.md`, section 5): the game and the pictures, never
 * more than two, and for a moment one of the UI kit, gone once its bubbles lie still.
 */
export async function expectFewContexts(page: Page) {
  const { most, kit } = await read(page);
  expect(most, 'the game and the picture maker').toBeLessThanOrEqual(2);
  expect(kit, 'the UI kit').toBeLessThanOrEqual(1);
  await contextsAtRest(page);
}
