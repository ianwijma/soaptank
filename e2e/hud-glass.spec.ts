import { expect, test, type Page } from '@playwright/test';

type Shown = {
  light: number;
  look: string;
  skin: { uiLight: boolean; waterInk: number; hairWidth: number } | null;
  panel: { x: number; y: number; width: number; height: number } | null;
};

/** The Pixi HUD fixture's frame and what the HUD was given (the JSON in the status text). */
async function frame(page: Page, light: number, more = '') {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(`http://127.0.0.1:3102/?fixture=hud-glass&light=${light}${more}`);
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  await expect(page.locator('#status')).toHaveText(/^Ready/, { timeout: 60000 });
  expect(errors).toEqual([]);
  const text = (await page.locator('#status').textContent())!;
  const shown = JSON.parse(text.slice(text.indexOf('{'))) as Shown;
  return { picture: await page.locator('#stage canvas').screenshot(), shown };
}

/** The share of the pixels inside a panel (4 px in from its edge) that differ between two frames. */
async function changedInside(page: Page, first: Buffer, second: Buffer, panel: Shown['panel']) {
  return page.evaluate(
    async ({ first, second, panel }) => {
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
        return context.getImageData(
          Math.ceil(panel!.x) + 4,
          Math.ceil(panel!.y) + 4,
          Math.floor(panel!.width) - 8,
          Math.floor(panel!.height) - 8,
        ).data;
      };
      const a = await read(first),
        b = await read(second);
      let changed = 0;
      for (let i = 0; i < a.length; i += 4)
        if (Math.max(...[0, 1, 2].map((c) => Math.abs(a[i + c]! - b[i + c]!))) > 8) changed++;
      return changed / (a.length / 4);
    },
    { first: [...first], second: [...second], panel },
  );
}

test('the glass capsules let the water behind them through', async ({ page }) => {
  for (const light of [1, 0.5, 0]) {
    const black = await frame(page, light, '&water=000000');
    const white = await frame(page, light, '&water=ffffff');
    const again = await frame(page, light, '&water=ffffff');
    expect(black.shown.skin, 'a skin').not.toBeNull();
    expect(black.shown.panel!.width).toBeGreaterThan(100);
    // Control: the same water gives the same picture. A flat opaque panel would change nowhere.
    expect(again.picture.equals(white.picture), `light ${light}`).toBe(true);
    expect(
      await changedInside(page, black.picture, white.picture, black.shown.panel),
      `light ${light}`,
    ).toBeGreaterThan(0.5);
  }
});

// Old look only: goes with step 13; covers the flat HUD panels of Classic (`R/hud-view.ts`).
test('the glass capsules differ from classic at light, mid and dark', async ({ page }) => {
  for (const light of [1, 0.5, 0]) {
    const classic = await frame(page, light, '&look=classic');
    const glass = await frame(page, light);
    expect(classic.shown.skin, 'classic gets no skin').toBeNull();
    expect(glass.shown.skin, 'new gets a skin').not.toBeNull();
    expect(glass.picture.equals(classic.picture), `light ${light}`).toBe(false);
  }
});

test('the skin the HUD is given follows the world light, whatever the water looks like', async ({
  page,
}) => {
  const [light, mid, dark] = [
    (await frame(page, 1)).shown.skin!,
    (await frame(page, 0.5)).shown.skin!,
    (await frame(page, 0)).shown.skin!,
  ];
  // Dark ink on light water, pale ink on dark water; the hairline is finer in the dark.
  expect(light.uiLight).toBe(true);
  expect(dark.uiLight).toBe(false);
  expect(light.waterInk).not.toBe(dark.waterInk);
  expect(light.hairWidth).toBeGreaterThan(mid.hairWidth);
  expect(mid.hairWidth).toBeGreaterThan(dark.hairWidth);
});
