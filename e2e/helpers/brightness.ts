import type { Locator, Page } from '@playwright/test';

/** Mean brightness (0 to 255) of one area `[x, y, width, height]` of a PNG screenshot. */
export async function meanBrightness(page: Page, png: Buffer, area: number[]) {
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
      let sum = 0;
      for (let i = 0; i < data.length; i += 4) sum += (data[i] + data[i + 1] + data[i + 2]) / 3;
      return sum / (data.length / 4);
    },
    { png: [...png], area },
  );
}

/**
 * The brightness of an area with the dim layer shown and with it hidden in the same frame, so the
 * only difference is the dim. `hidden` hides the layer by style and puts it back afterwards.
 */
export async function dimmedAndUndimmed(
  page: Page,
  dim: Locator,
  screenshot: () => Promise<Buffer>,
  area: number[],
) {
  const dimmed = await meanBrightness(page, await screenshot(), area);
  await dim.evaluate((node) => ((node as HTMLElement).style.visibility = 'hidden'));
  const undimmed = await meanBrightness(page, await screenshot(), area);
  await dim.evaluate((node) => ((node as HTMLElement).style.visibility = ''));
  return { dimmed, undimmed };
}
