import type { Locator, Page } from '@playwright/test';

/** Mean brightness (0 to 255) of one area `[x, y, width, height]` of a PNG screenshot. */
export async function meanBrightness(page: Page, png: Buffer, area: number[]) {
  const [red, green, blue] = await meanColor(page, png, area);
  return (red + green + blue) / 3;
}

/** Mean `[red, green, blue]` (0 to 255) of one area `[x, y, width, height]` of a PNG screenshot. */
export async function meanColor(page: Page, png: Buffer, area: number[]) {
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
      const sum = [0, 0, 0];
      for (let i = 0; i < data.length; i += 4)
        for (let channel = 0; channel < 3; channel++) sum[channel] += data[i + channel];
      return sum.map((value) => value / (data.length / 4));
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
