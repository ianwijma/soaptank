import type { Page } from '@playwright/test';

export type Rgb = number[];

/** RGBA of areas `[x, y, width, height]` (CSS pixels) of a PNG screenshot taken at CSS scale. */
export async function readAreas(page: Page, png: Buffer, areas: number[][]) {
  return page.evaluate(
    async ({ png, areas }) => {
      const image = await createImageBitmap(new Blob([new Uint8Array(png)], { type: 'image/png' }));
      const canvas = document.createElement('canvas');
      canvas.width = image.width;
      canvas.height = image.height;
      const context = canvas.getContext('2d')!;
      context.drawImage(image, 0, 0);
      image.close();
      return areas.map(([x, y, w, h]) => [...context.getImageData(x, y, w, h).data]);
    },
    { png: [...png], areas },
  );
}

/** The largest difference of two colours in one channel. */
export const distance = (a: Rgb, b: Rgb) =>
  Math.max(...a.map((value, i) => Math.abs(value - b[i])));

export async function screenshot(page: Page) {
  return page.screenshot({ type: 'png', scale: 'css' });
}
