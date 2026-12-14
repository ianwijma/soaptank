import { expect, test, type Page } from '@playwright/test';

type Shown = {
  light: number;
  look: string;
  skin: { uiLight: boolean; waterInk: number; hairWidth: number } | null;
};

/** The Pixi HUD fixture's frame and what the HUD was given (the JSON in the status text). */
async function frame(page: Page, look: 'classic' | 'new', light: number) {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(`http://127.0.0.1:3102/?fixture=hud-glass&look=${look}&light=${light}`);
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  await expect(page.locator('#status')).toHaveText(/^Ready/, { timeout: 60000 });
  expect(errors).toEqual([]);
  const text = (await page.locator('#status').textContent())!;
  const shown = JSON.parse(text.slice(text.indexOf('{'))) as Shown;
  return { picture: await page.locator('#stage canvas').screenshot(), shown };
}

test('the new look draws glass capsules that differ from classic at light, mid and dark', async ({
  page,
}) => {
  for (const light of [1, 0.5, 0]) {
    const classic = await frame(page, 'classic', light);
    const glass = await frame(page, 'new', light);
    expect(classic.shown.skin, 'classic gets no skin').toBeNull();
    expect(glass.shown.skin, 'new gets a skin').not.toBeNull();
    expect(glass.picture.equals(classic.picture), `light ${light}`).toBe(false);
  }
});

test('the skin the HUD is given follows the world light, whatever the water looks like', async ({
  page,
}) => {
  const [light, mid, dark] = [
    (await frame(page, 'new', 1)).shown.skin!,
    (await frame(page, 'new', 0.5)).shown.skin!,
    (await frame(page, 'new', 0)).shown.skin!,
  ];
  // Dark ink on light water, pale ink on dark water; the hairline is finer in the dark.
  expect(light.uiLight).toBe(true);
  expect(dark.uiLight).toBe(false);
  expect(light.waterInk).not.toBe(dark.waterInk);
  expect(light.hairWidth).toBeGreaterThan(mid.hairWidth);
  expect(mid.hairWidth).toBeGreaterThan(dark.hairWidth);
});
