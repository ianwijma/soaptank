import { expect, type Page } from '@playwright/test';

/** What a spec's own watcher keeps on the page: every GL context made, and how many lived at most. */
type Log = { contexts: (WebGL2RenderingContext | WebGLRenderingContext)[]; mostAlive: number };

const read = (page: Page) =>
  page.evaluate(() => {
    const { __seen, __pictures, __repair } = window as unknown as Record<string, Log | undefined>,
      { contexts, mostAlive } = (__seen ?? __pictures ?? __repair)!;
    return {
      most: mostAlive,
      now: contexts.filter(
        (gl) => !gl.isContextLost() && (gl.canvas as HTMLCanvasElement).width > 0,
      ).length,
    };
  });

/** Waits until the UI kit has given its context back: the game's and the pictures' are left. */
export const contextsAtRest = (page: Page) =>
  expect.poll(async () => (await read(page)).now, { timeout: 30000 }).toBeLessThanOrEqual(2);

/**
 * The rule (decision 297; `docs/photoreal-only-spec.md`, section 5): the game, the pictures, and for a
 * moment the UI kit. Never more than three, and two once the kit's bubbles lie still.
 */
export async function expectFewContexts(page: Page) {
  expect((await read(page)).most).toBeLessThanOrEqual(3);
  await contextsAtRest(page);
}
