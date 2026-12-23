import { expect, test, type Page } from '@playwright/test';
import { gamePicture } from './helpers/game-picture';
import { watchForPageErrors } from './helpers/journey/app';
import { enterRunFromLanding } from './helpers/photoreal';
import { withWorld } from './helpers/wide-window';

// The photoreal look after a lost and restored graphics context: the whole picture comes back (no
// black reef pieces), at once and not gun by gun, and the run stands still until it is there.

type Seen = typeof window & {
  __loss: {
    extension: WEBGL_lose_context;
    world: { stats: { frames: number } };
    /** Restores still to be answered by taking the context away again at once. */
    again: number;
    restores: number;
    /** The canvas was held unseen after a restore. */
    unseen: boolean;
    /** The world's frames when the canvas was shown again. */
    shownAt: number | null;
  };
};

async function watchContext(page: Page) {
  await withWorld(page, (world) => {
    const canvas = document.querySelector<HTMLCanvasElement>('.game-canvas canvas')!;
    const seen: Seen['__loss'] = {
      extension: canvas.getContext('webgl2')!.getExtension('WEBGL_lose_context')!,
      world: world as unknown as Seen['__loss']['world'],
      again: 0,
      restores: 0,
      unseen: false,
      shownAt: null,
    };
    (window as unknown as Seen).__loss = seen;
    // Added after the game's own listener: the new layer is attached when this one runs.
    canvas.addEventListener('webglcontextrestored', () => {
      seen.restores++;
      seen.unseen = canvas.style.opacity === '0';
      seen.shownAt = null;
      if (seen.again > 0) {
        seen.again--;
        seen.extension.loseContext();
        setTimeout(() => seen.extension.restoreContext(), 300);
      }
    });
    new MutationObserver(() => {
      if (seen.unseen && canvas.style.opacity === '' && seen.shownAt === null)
        seen.shownAt = seen.world.stats.frames;
    }).observe(canvas, { attributes: true, attributeFilter: ['style'] });
  });
}

const frames = (page: Page) =>
  page.evaluate(() => (window as unknown as Seen).__loss.world.stats.frames);

/** Loses the context and, after a while without it, gives it back; returns the held frame count. */
async function loseAndRestore(page: Page, again = 0) {
  const restores = await page.evaluate((again) => {
    const seen = (window as unknown as Seen).__loss;
    seen.again = again;
    seen.extension.loseContext();
    return seen.restores;
  }, again);
  await page.waitForTimeout(500);
  const held = await frames(page);
  await page.waitForTimeout(500);
  expect(await frames(page), 'the world stands still without its context').toBe(held);
  await page.evaluate(() => (window as unknown as Seen).__loss.extension.restoreContext());
  await page.waitForFunction(
    (count) => {
      const seen = (window as unknown as Seen).__loss;
      return seen.restores === count && seen.shownAt !== null;
    },
    restores + 1 + again,
    { timeout: 60000 },
  );
  expect(
    await page.evaluate(() => (window as unknown as Seen).__loss.shownAt),
    'the run waited for the whole picture',
  ).toBe(held);
  return held;
}

/** The share of near-black pixels of a picture, and of pixels clearly unlike those of `before`. */
const compare = (page: Page, before: Buffer, after: Buffer) =>
  page.evaluate(
    async (pngs) => {
      const [then, now] = await Promise.all(
        pngs.map(async (png) => {
          const image = await createImageBitmap(
            new Blob([new Uint8Array(png)], { type: 'image/png' }),
          );
          const drawing = new OffscreenCanvas(image.width, image.height).getContext('2d')!;
          drawing.drawImage(image, 0, 0);
          return drawing.getImageData(0, 0, image.width, image.height).data;
        }),
      );
      let darkBefore = 0,
        darkAfter = 0,
        changed = 0;
      const black = (d: Uint8ClampedArray, i: number) =>
        d[i]! < 45 && d[i + 1]! < 45 && d[i + 2]! < 45;
      for (let i = 0; i < now!.length; i += 4) {
        if (black(then!, i)) darkBefore++;
        if (black(now!, i)) darkAfter++;
        if ([0, 1, 2].some((c) => Math.abs(now![i + c]! - then![i + c]!) > 32)) changed++;
      }
      const pixels = now!.length / 4;
      return { moreDark: (darkAfter - darkBefore) / pixels, changed: changed / pixels };
    },
    [[...before], [...after]],
  );

async function expectSamePicture(page: Page, before: Buffer) {
  const difference = await compare(page, before, await gamePicture(page));
  expect(difference.moreDark, 'no black pieces').toBeLessThan(0.01);
  expect(difference.changed, 'the same picture is back').toBeLessThan(0.03);
}

test('the photoreal picture comes back whole after a lost graphics context', async ({ page }) => {
  test.setTimeout(180000);
  const errors = watchForPageErrors(page);
  page.on('console', (message) => {
    const text = message.text();
    if (message.type() === 'error' || /INVALID_|does not belong/.test(text)) errors.push(text);
  });
  await page.setViewportSize({ width: 600, height: 400 });
  await enterRunFromLanding(page, '/');
  await expect
    .poll(() => page.evaluate(() => window.__soaptankPhotoreal), { timeout: 30000 })
    .toBe(true);
  // The reef comes in and the flash that opens a run fades.
  await page.waitForTimeout(4000);
  await watchContext(page);

  // Playing, twice: the recovery must work again after a recovery.
  for (let round = 0; round < 2; round++) {
    const before = await gamePicture(page);
    const held = await loseAndRestore(page);
    await expect.poll(() => frames(page), { message: 'play goes on' }).toBeGreaterThan(held);
    await expectSamePicture(page, before);
  }

  // Paused, where the picture is otherwise left as it is; the second time the context goes again
  // while the layer is still being attached.
  await page.keyboard.press('Escape');
  const paused = page.getByRole('dialog', { name: 'Paused', exact: true });
  await expect(paused).toBeVisible({ timeout: 30000 });
  await page.waitForTimeout(1000);
  const before = await gamePicture(page),
    stood = await frames(page);
  for (const again of [0, 1]) {
    expect(await loseAndRestore(page, again)).toBe(stood);
    await expectSamePicture(page, before);
  }
  await expect(paused).toBeVisible();
  expect(await page.evaluate(() => window.__soaptankPhotoreal)).toBe(true);
  expect(
    await withWorld(page, (world) => world === (window as unknown as Seen).__loss.world),
    'the same run goes on',
  ).toBe(true);
  expect(errors).toEqual([]);
});
