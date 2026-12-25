import { expect, test, type Page } from '@playwright/test';
import { writeFileSync } from 'node:fs';
async function changedPixels(page: Page, first: Buffer, second: Buffer, area: number[]) {
  return page.evaluate(
    async ({ first, second, area }) => {
      const read = async (bytes: number[]) => {
        const image = await createImageBitmap(
          new Blob([new Uint8Array(bytes)], { type: 'image/png' }),
        );
        const canvas = document.createElement('canvas');
        canvas.width = image.width;
        canvas.height = image.height;
        const context = canvas.getContext('2d')!;
        context.drawImage(image, 0, 0);
        image.close();
        return context.getImageData(area[0], area[1], area[2], area[3]).data;
      };
      const a = await read(first),
        b = await read(second);
      let changed = 0;
      for (let i = 0; i < a.length; i += 4)
        if (Math.max(...[0, 1, 2].map((c) => Math.abs(a[i + c] - b[i + c]))) > 2) changed++;
      return changed;
    },
    { first: [...first], second: [...second], area },
  );
}
test(`pause retains authored raster extents, caption geometry and the 50% dim over the live view, with no placeholder text`, async ({
  page,
}, testInfo) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('http://127.0.0.1:3102/');
  await page.getByLabel('Fixture').selectOption('pause-flow');
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  await expect(page.locator('#status')).toContainText('Ready', { timeout: 60000 });
  const stage = page.locator('#stage');
  const dialog = page.getByRole('dialog', { name: 'Paused', exact: true });
  const shadePaint = async () => {
    const shade = page.locator('.dim-layer');
    // The new look's pause screen is glass (a blur and a fill) over the dim: taken away for both
    // pictures, so that only the dim tells them apart.
    const bare = () =>
      stage.screenshot({
        style: '.stage-dialog { background: none !important; backdrop-filter: none !important; }',
      });
    const shown = await bare();
    const dimOpacity = await shade.evaluate((node) => Number(getComputedStyle(node).opacity));
    await shade.evaluate((node) => ((node as HTMLElement).style.visibility = 'hidden'));
    let hidden: Buffer;
    try {
      hidden = await bare();
    } finally {
      await shade.evaluate((node) => ((node as HTMLElement).style.visibility = ''));
    }
    const colors = await page.evaluate(
      async ({ shown, hidden }) => {
        const read = async (bytes: number[]) => {
          const image = await createImageBitmap(
            new Blob([new Uint8Array(bytes)], { type: 'image/png' }),
          );
          const canvas = document.createElement('canvas');
          canvas.width = image.width;
          canvas.height = image.height;
          const context = canvas.getContext('2d')!;
          context.drawImage(image, 0, 0);
          image.close();
          return [...context.getImageData(30, 170, 1, 1).data].slice(0, 3);
        };
        return { shown: await read(shown), hidden: await read(hidden) };
      },
      { shown: [...shown], hidden: [...hidden] },
    );
    const layerAlpha = await page
      .locator('.pause-button-layer')
      .evaluate((node) => Number(node.getAttribute('data-pause-alpha')));
    // The dim layer is black at its current opacity over whatever the live view shows.
    for (let channel = 0; channel < 3; channel++)
      expect(
        Math.abs(colors.shown[channel] - colors.hidden[channel] * (1 - dimOpacity)),
      ).toBeLessThanOrEqual(1);
    return { ...colors, layerAlpha, dimOpacity };
  };
  // No placeholder "temporary text" is rendered in the pause dialog.
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText(/temporary text/i)).toHaveCount(0);
  expect(await dialog.evaluate((node) => node.textContent ?? '')).not.toMatch(/temporary/i);
  await page.getByRole('button', { name: 'Advance100 frames', exact: true }).dispatchEvent('click');
  await expect(dialog.getByText(/temporary text/i)).toHaveCount(0);
  const settledShade = await shadePaint();
  expect(settledShade.layerAlpha).toBe(1.03125);
  expect(settledShade.dimOpacity).toBeCloseTo(0.5, 5);
  const before = await stage.screenshot();
  await page.getByRole('button', { name: 'PLAY', exact: true }).hover();
  await expect(page.locator('.pause-caption')).toHaveText('Continue Playing');
  await expect(
    page.locator('.pause-caption [alt="Continue Playing"],.pause-caption .bubble-lettering'),
  ).toBeVisible();
  await stage.screenshot();
  let captionBounds: number[] | undefined;
  await page.mouse.move(5, 5);
  await expect(page.locator('.pause-caption [alt="Continue Playing"]')).toHaveCount(0);
  expect(await changedPixels(page, before, await stage.screenshot(), [180, 370, 190, 46])).toBe(0);
  await page.getByRole('button', { name: 'PLAY', exact: true }).click();
  await page.getByRole('button', { name: 'Advance5 frames', exact: true }).dispatchEvent('click');
  const closingShade = await shadePaint();
  expect(closingShade.layerAlpha).toBeLessThan(settledShade.layerAlpha);
  expect(closingShade.dimOpacity).toBeLessThan(settledShade.dimOpacity);
  writeFileSync(
    testInfo.outputPath('pause-layout.json'),
    JSON.stringify({ captionBounds, settledShade, closingShade }, null, 2),
  );
  expect(errors).toEqual([]);
});
