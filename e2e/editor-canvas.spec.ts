import { expect, test, type Page } from '@playwright/test';
import { builtInTanks } from './helpers/built-in-tanks';
import type { TankDesign, TankPart } from '../src/game/core/types';
import { watchForPageErrors } from './helpers/journey/app';
import { openMyTanks } from './helpers/journey/editor';
import { waitForMainMenu } from './helpers/main-menu';

const data = builtInTanks;
const starter: TankDesign = data.avatar_defaults[0];
const biomass: TankDesign = data.enemy_tanks.find((t: TankDesign) => t.id === 'E10000042');

/** The 69 parts of a built-in tier 4 tank, 24 more round it and one far past the edge: 94 in all. */
function bigTank(): TankDesign {
  const around: TankPart[] = Array.from({ length: 24 }, (_, i) => {
    const angle = (i / 24) * Math.PI * 2;
    return {
      key: `ring${i}`,
      type: 1001,
      twin: '',
      x: Math.round(Math.cos(angle) * 150 * 100) / 100,
      y: Math.round(Math.sin(angle) * 150 * 100) / 100,
      rotation: 0,
      scale: 1,
      radius: 7,
    };
  });
  const far: TankPart = {
    key: 'far',
    type: 1001,
    twin: '',
    x: 600,
    y: 0,
    rotation: 0,
    scale: 1,
    radius: 7,
  };
  return {
    ...starter,
    id: 'big94',
    name: 'Big Biomass',
    avatar: false,
    sourceCode: undefined,
    parts: [...biomass.parts, ...around, far],
  };
}

/** The editor's own address; Play on the start screen; Menu; the imported tank. */
async function openBigTank(page: Page, tank: TankDesign) {
  await page.goto('/editor');
  await expect(page.getByRole('heading', { name: 'Build a tank out of bubbles.' })).toBeVisible();
  await page.getByRole('button', { name: 'Play' }).click();
  await expect(page.locator('.editor-screen')).toBeVisible();
  await page.getByRole('button', { name: 'Menu', exact: true }).click();
  await waitForMainMenu(page);
  await openMyTanks(page);
  await page.getByLabel('Import tank design').setInputFiles({
    name: 'big.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(tank)),
  });
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await expect(page.locator('.editor-canvas')).toBeVisible();
}

const zoom = async (page: Page) =>
  Number.parseInt((await page.getByLabel('Zoom level').innerText()).replace('%', ''), 10);
const frame = async (page: Page) => {
  const rect = await page.locator('.editor-minimap-frame').boundingBox();
  if (!rect) throw new Error('no mini-map frame');
  return rect;
};
/** How many pixels of the canvas are blue-ish and drawn: the bubbles of the tank. */
const bluePixels = (page: Page) =>
  page.evaluate(() => {
    const canvas = document.querySelector<HTMLCanvasElement>('.editor-canvas-draw')!;
    const { data } = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height);
    let count = 0;
    for (let i = 0; i < data.length; i += 4)
      if (data[i + 3] > 200 && data[i + 2] > data[i] + 60) count++;
    return count;
  });

test('the canvas draws the tank with zoom, fit, pan, wheel and a mini-map', async ({ page }) => {
  const errors = watchForPageErrors(page);
  await openBigTank(page, bigTank());
  await expect(page.locator('.editor-canvas')).toHaveAttribute('data-parts', '94');

  // The tank is drawn, and the view starts below 100 % because 94 parts do not fit at 100 %.
  await expect.poll(() => bluePixels(page)).toBeGreaterThan(3000);
  const fitted = await zoom(page);
  expect(fitted).toBeLessThan(100);

  // The pill's buttons step the zoom.
  await page.getByRole('button', { name: 'Zoom in', exact: true }).click();
  const stepped = await zoom(page);
  expect(stepped).toBeGreaterThan(fitted);
  await page.getByRole('button', { name: 'Zoom in', exact: true }).click();
  await page.getByRole('button', { name: 'Zoom in', exact: true }).click();
  expect(await zoom(page)).toBeGreaterThan(stepped);
  await page.getByRole('button', { name: 'Zoom out', exact: true }).click();
  // Fit shows the whole 94-part tank again, as the view started.
  await page.getByRole('button', { name: 'Fit to tank', exact: true }).click();
  expect(await zoom(page)).toBe(fitted);

  // The wheel zooms around the pointer.
  const canvas = page.locator('.editor-canvas-draw');
  const box = (await canvas.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.wheel(0, -300);
  await expect.poll(() => zoom(page)).toBeGreaterThan(fitted);
  await page.getByRole('button', { name: 'Fit to tank', exact: true }).click();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.wheel(0, 300);
  await expect.poll(() => zoom(page)).toBeLessThan(fitted);
  await page.getByRole('button', { name: 'Fit to tank', exact: true }).click();

  // The point under the pointer stays put: zooming in with the pointer low and to the right moves
  // the view's centre that way (the mini-map's frame centre), not just the zoom number.
  await page.getByRole('button', { name: 'Zoom in', exact: true }).click();
  const centre = (r: { x: number; y: number; width: number; height: number }) => ({
    x: r.x + r.width / 2,
    y: r.y + r.height / 2,
  });
  const centreBefore = centre(await frame(page));
  await page.mouse.move(box.x + box.width * 0.85, box.y + box.height * 0.85);
  await page.mouse.wheel(0, -300);
  await expect.poll(async () => centre(await frame(page)).x).toBeGreaterThan(centreBefore.x + 1);
  expect(centre(await frame(page)).y).toBeGreaterThan(centreBefore.y + 1);
  await page.getByRole('button', { name: 'Fit to tank', exact: true }).click();

  // Zoomed in, a drag on empty space pans: the mini-map's frame moves the other way.
  for (let i = 0; i < 3; i++)
    await page.getByRole('button', { name: 'Zoom in', exact: true }).click();
  const before = await frame(page);
  expect(before.width).toBeGreaterThan(0);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 120, box.y + box.height / 2 + 80, { steps: 6 });
  await page.mouse.up();
  const panned = await frame(page);
  expect(panned.x).toBeLessThan(before.x - 1);
  expect(panned.y).toBeLessThan(before.y - 1);
  expect(await zoom(page)).toBeGreaterThan(fitted);

  // A click on the mini-map jumps the view there: the corner it points at.
  const map = (await page.locator('.editor-minimap').boundingBox())!;
  await page.mouse.click(map.x + map.width - 6, map.y + map.height - 6);
  const jumped = await frame(page);
  expect(jumped.x).toBeGreaterThan(panned.x + 1);
  expect(jumped.y).toBeGreaterThan(panned.y + 1);
  expect(errors).toEqual([]);
});

test('a part past the edge stays and is outlined, the rest is not', async ({ page }) => {
  await openBigTank(page, bigTank());
  // Only the one part at x = 600 is past the ±175 area.
  await expect(page.locator('.editor-canvas')).toHaveAttribute('data-invalid', '1');
  const red = () =>
    page.evaluate(() => {
      const canvas = document.querySelector<HTMLCanvasElement>('.editor-canvas-draw')!;
      const { data } = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height);
      let count = 0;
      for (let i = 0; i < data.length; i += 4)
        if (data[i + 3] > 200 && data[i] > 230 && data[i + 1] < 140 && data[i + 2] < 120) count++;
      return count;
    });
  await expect.poll(red).toBeGreaterThan(40);
});

/** How many pixels of the mini-map are exactly this opaque colour. */
const mapPixels = (page: Page, rgb: number[]) =>
  page.evaluate(([r, g, b]) => {
    const canvas = document.querySelector<HTMLCanvasElement>('.editor-minimap canvas')!;
    const { data } = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height);
    let count = 0;
    for (let i = 0; i < data.length; i += 4)
      if (data[i] === r && data[i + 1] === g && data[i + 2] === b && data[i + 3] === 255) count++;
    return count;
  }, rgb);
/** The one colour of the test build's picture maker, and the mini-map's blue dots. */
const MAKER_BLUE = [42, 123, 216];
const DOT_BLUE = [53, 169, 230];

test('the mini-map shows the picture of the tank, not dots', async ({ page }) => {
  const errors = watchForPageErrors(page);
  await openBigTank(page, bigTank());
  await expect(page.locator('.editor-minimap canvas')).toBeVisible();
  await expect.poll(() => mapPixels(page, MAKER_BLUE)).toBeGreaterThan(20);
  expect(await mapPixels(page, DOT_BLUE)).toBe(0);
  expect(errors).toEqual([]);
});

// Goes with the drop art (`docs/photoreal-only-spec.md`, step 14).
test('an old look keeps the dots in the mini-map', async ({ page }) => {
  await page.addInitScript(() => sessionStorage.setItem('soaptank.photoreal', '0'));
  await openBigTank(page, bigTank());
  await expect(page.locator('.editor-minimap canvas')).toBeVisible();
  await expect.poll(() => mapPixels(page, DOT_BLUE)).toBeGreaterThan(20);
  expect(await mapPixels(page, MAKER_BLUE)).toBe(0);
});

/** The drawing as a picture, to tell whether it moves on. */
const picture = (page: Page) =>
  page.locator('.editor-canvas-draw').evaluate((c) => (c as HTMLCanvasElement).toDataURL());
const animationItem = (page: Page) => page.getByRole('menuitemcheckbox', { name: 'Animation' });
async function openMore(page: Page) {
  await page.getByRole('button', { name: 'More' }).click();
  await expect(page.getByRole('menu', { name: 'More' })).toBeVisible();
}

test('the animation is off by default, switched in the top right menu, and remembered on the device', async ({
  page,
}) => {
  const errors = watchForPageErrors(page);
  await openBigTank(page, bigTank());
  const canvas = page.locator('.editor-canvas');
  await expect(canvas).toHaveAttribute('data-parts', '94');
  await expect.poll(() => bluePixels(page)).toBeGreaterThan(3000);

  // Off: the tank stands still, and the menu says so.
  await expect(canvas).toHaveAttribute('data-animation', 'off');
  await openMore(page);
  await expect(animationItem(page)).toHaveAttribute('aria-checked', 'false');
  const still = await picture(page);
  await page.waitForTimeout(800);
  expect(await picture(page)).toBe(still);

  // On: the drawing moves on, with no change to the parts; the menu stays open and shows the tick.
  await animationItem(page).click();
  await expect(canvas).toHaveAttribute('data-animation', 'on');
  await expect(animationItem(page)).toHaveAttribute('aria-checked', 'true');
  await expect.poll(() => picture(page), { intervals: [200], timeout: 8000 }).not.toBe(still);
  await expect(canvas).toHaveAttribute('data-parts', '94');
  expect(await page.evaluate(() => localStorage.getItem('soaptank.editor-animation'))).toBe('on');

  // Remembered: a fresh editor on the device starts with it on, and the menu agrees.
  await page.goto('/editor');
  await page.getByRole('button', { name: 'Play' }).click();
  await expect(page.locator('.editor-canvas')).toHaveAttribute('data-animation', 'on');
  await openMore(page);
  await expect(animationItem(page)).toHaveAttribute('aria-checked', 'true');

  // Off again: it stands still, and that is remembered too.
  await animationItem(page).click();
  await expect(page.locator('.editor-canvas')).toHaveAttribute('data-animation', 'off');
  expect(await page.evaluate(() => localStorage.getItem('soaptank.editor-animation'))).toBe('off');
  expect(errors).toEqual([]);
});

test('an empty tank shows its ring and the mirror line, and the zoom limits stop the buttons', async ({
  page,
}) => {
  await page.goto('/editor');
  await page.getByRole('button', { name: 'Play' }).click();
  await expect(page.locator('.editor-canvas')).toBeVisible();
  await expect(page.locator('.editor-canvas')).toHaveAttribute('data-parts', '0');
  await expect(page.locator('.editor-canvas')).toHaveAttribute('data-invalid', '0');
  await expect.poll(() => zoom(page)).toBeGreaterThan(0);
  // The ring and the dashed line are drawn: light pixels, and no tank.
  const light = await page.evaluate(() => {
    const canvas = document.querySelector<HTMLCanvasElement>('.editor-canvas-draw')!;
    const { data } = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height);
    let count = 0;
    for (let i = 0; i < data.length; i += 4) if (data[i + 3] > 20) count++;
    return count;
  });
  expect(light).toBeGreaterThan(500);
  for (let i = 0; i < 12; i++)
    if (await page.getByRole('button', { name: 'Zoom out', exact: true }).isEnabled())
      await page.getByRole('button', { name: 'Zoom out', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Zoom out', exact: true })).toBeDisabled();
  expect(await zoom(page)).toBe(25);
  for (let i = 0; i < 12; i++)
    if (await page.getByRole('button', { name: 'Zoom in', exact: true }).isEnabled())
      await page.getByRole('button', { name: 'Zoom in', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Zoom in', exact: true })).toBeDisabled();
  expect(await zoom(page)).toBe(800);
});
