import { expect, test, type Page } from '@playwright/test';

/** Mean and spread of the brightness of one area of a PNG screenshot. */
async function brightness(page: Page, png: Buffer, area: number[]) {
  return page.evaluate(
    async ({ png, area }) => {
      const image = await createImageBitmap(new Blob([new Uint8Array(png)], { type: 'image/png' }));
      const canvas = document.createElement('canvas');
      canvas.width = image.width;
      canvas.height = image.height;
      const context = canvas.getContext('2d')!;
      context.drawImage(image, 0, 0);
      image.close();
      const data = context.getImageData(area[0], area[1], area[2], area[3]).data;
      const values: number[] = [];
      for (let i = 0; i < data.length; i += 4)
        values.push((data[i] + data[i + 1] + data[i + 2]) / 3);
      const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
      const spread = Math.sqrt(
        values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / values.length,
      );
      return { mean, spread };
    },
    { png: [...png], area },
  );
}

test(`pause keeps the live game canvas visible under a dim layer and the panel`, async ({
  page,
}) => {
  test.setTimeout(90000);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('http://127.0.0.1:3102/');
  await page.getByLabel('Fixture').selectOption('pause-flow');
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  await expect(page.locator('#status')).toContainText('Ready', { timeout: 60000 });
  const stage = page.locator('#stage'),
    dialog = page.getByRole('dialog', { name: 'Paused', exact: true }),
    dim = page.locator('.dim-layer'),
    canvas = stage.locator('canvas').first();
  const advance = (count: number) =>
    page
      .getByRole('button', { name: `Advance${count} frames`, exact: true })
      .dispatchEvent('click');
  const opacity = async () => Number(await dim.evaluate((node) => getComputedStyle(node).opacity));
  const strength = 0.5;
  // The game view is not replaced by a picture: no bitmap canvas, only the renderer's own canvas.
  const noBitmap = async () => {
    await expect(page.locator('.pause-bitmap')).toHaveCount(0);
    await expect(dialog.locator('canvas')).toHaveCount(0);
  };
  const canvasHandle = await canvas.elementHandle();
  const sameCanvas = () =>
    canvas.evaluate((node, original) => node === original, canvasHandle) as Promise<boolean>;
  // Across the minimap's lower edge, clear of the panel's pieces: the light water alone has too
  // little contrast for a spread.
  const sample = [20, 80, 200, 40];
  // The new look's pause screen is glass (a blur and a fill) over the dim: taken away for both
  // pictures, so that only the dim tells them apart.
  const bare = () =>
    stage.screenshot({
      style: '.stage-dialog { background: none !important; backdrop-filter: none !important; }',
    });

  // Frame 0: the panel has not begun, so the live view is undimmed.
  await noBitmap();
  await expect(canvas).toBeVisible();
  expect(await opacity()).toBe(0);
  const undimmed = await brightness(page, await bare(), sample);
  expect(undimmed.spread).toBeGreaterThan(5);

  // The dim layer and the panel cover and centre on the whole view.
  const view = (await stage.boundingBox())!,
    dimBox = (await dim.boundingBox())!,
    dialogBox = (await dialog.boundingBox())!,
    play = (await page.locator('[data-pause-piece="btnPlay_mc"]').boundingBox())!;
  expect(dimBox).toEqual(view);
  expect(dialogBox).toEqual(view);
  expect(Math.abs(play.x + play.width / 2 - (view.x + view.width / 2))).toBeLessThanOrEqual(1);

  // Halfway the dim is between nothing and its strength; settled it is at its strength.
  await advance(20);
  const halfway = await opacity();
  expect(halfway).toBeGreaterThan(0);
  expect(halfway).toBeLessThan(strength);
  await advance(100);
  expect(await opacity()).toBeCloseTo(strength, 5);
  await expect(dim).toHaveAttribute('data-dim-progress', '39');
  await noBitmap();
  expect(await sameCanvas()).toBe(true);
  await expect(stage).toHaveAttribute('data-world-mode', 'paused');

  // Under the dim the game is darker than before, and still shows the game, not a flat colour.
  const dimmed = await brightness(page, await bare(), sample);
  // Black at 50% halves the brightness; the band allows for the panel's own paint in the sample.
  expect(dimmed.mean).toBeLessThan(undimmed.mean * 0.6);
  expect(dimmed.mean).toBeGreaterThan(undimmed.mean * 0.4);
  expect(dimmed.spread).toBeGreaterThan(5);
  expect(dimmed.spread).toBeLessThan(undimmed.spread);

  // Settings and Info hold the dim and the same canvas.
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  const settings = page.getByRole('dialog', { name: 'Settings', exact: true });
  await expect(settings).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(1);
  await expect(page.locator('[data-pause-main]')).toHaveAttribute('inert', '');
  expect(
    await settings.evaluate((node) => getComputedStyle(node.parentElement!).backdropFilter),
  ).toBe('none');
  await advance(100);
  expect(await opacity()).toBeCloseTo(strength, 5);
  expect(await sameCanvas()).toBe(true);
  await settings.getByRole('button', { name: 'DONE', exact: true }).click();
  await expect(dialog).toBeFocused();
  await advance(100);
  await page.getByRole('button', { name: 'Tank info', exact: true }).click();
  await advance(100);
  expect(await opacity()).toBeCloseTo(strength, 5);
  await page.getByRole('button', { name: 'BACK', exact: true }).click();
  await advance(100);

  // Resume runs the same 40 frames back out; the dim ends at nothing, then goes with the panel.
  await page.getByRole('button', { name: 'PLAY', exact: true }).click();
  await advance(20);
  const closing = await opacity();
  expect(closing).toBeGreaterThan(0);
  expect(closing).toBeLessThan(strength);
  await advance(20);
  expect(await opacity()).toBe(0);
  await expect(stage).toHaveAttribute('data-world-mode', 'paused');
  await advance(1);
  await expect(stage).toHaveAttribute('data-world-mode', 'playing');
  await expect(dim).toHaveCount(0);
  await expect(canvas).toBeVisible();
  expect(await sameCanvas()).toBe(true);
  expect(errors).toEqual([]);
});

test(`the picture behind the pause panel holds still and moves again on resume`, async ({
  page,
}) => {
  test.setTimeout(90000);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  // A pinned clock and no motion: only the world's own frames may change the picture.
  await page.goto('http://127.0.0.1:3102/?reducedMotion=1&renderTime=1000');
  await page.getByLabel('Fixture').selectOption('pause-flow');
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  await expect(page.locator('#status')).toContainText('Ready', { timeout: 60000 });
  const stage = page.locator('#stage');
  // The renderer's canvas alone: the pause screen is glass that blurs what is behind it, and the
  // browser's blur is not the same to the last level in every screenshot.
  const picture = () =>
    stage.screenshot({ style: '#stage > div, #stage > div * { visibility: hidden !important; }' });
  const press = (name: string) =>
    page.getByRole('button', { name, exact: true }).dispatchEvent('click');
  const advance = (count: number) => press(`Advance${count} frames`);
  const resume = async () => {
    await page.getByRole('button', { name: 'PLAY', exact: true }).click();
    await advance(20);
    await advance(20);
    await advance(5);
    await expect(stage).toHaveAttribute('data-world-mode', 'playing');
  };

  await advance(100);
  // A switch of the artwork bucket renders the held picture again, so the pictures compared below
  // need a settled one. This fixture never reports a screen scale, so its canvas stays at
  // resolution 1 and the bucket at the base, 2, whatever the viewport.
  await expect
    .poll(
      async () => {
        await advance(5);
        return page.locator('canvas[data-art-bucket]').first().getAttribute('data-art-bucket');
      },
      { timeout: 30000 },
    )
    .toBe('2');
  await resume();
  await press('Add burst');
  await advance(5);
  // Clicking PLAY left the pointer where the next panel's PLAY button appears. Its hover colour
  // fades in over real time, not stage frames, so it could still be changing between screenshots.
  await page.mouse.move(0, 0);
  await press('Pause again');
  await advance(100);
  const held = await picture();
  // A second of stage frames: the world's artwork advances underneath.
  await advance(20);
  await advance(5);
  await advance(5);
  expect((await picture()).equals(held)).toBe(true);

  await resume();
  const running = await picture();
  // Control: the running world drawn again without a step is the same picture, so only the frames
  // below can change it.
  await press('Redraw');
  expect((await picture()).equals(running)).toBe(true);
  await advance(20);
  expect((await picture()).equals(running)).toBe(false);
  expect(errors).toEqual([]);
});
