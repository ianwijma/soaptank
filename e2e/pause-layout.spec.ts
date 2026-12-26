import { expect, test, type Page } from '@playwright/test';

/** The pause screen of the fixture, whose stage only moves when it is told to. */
async function openPause(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('http://127.0.0.1:3102/');
  await page.getByLabel('Fixture').selectOption('pause-flow');
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  await expect(page.locator('#status')).toContainText('Ready', { timeout: 60000 });
  await expect(page.getByRole('dialog', { name: 'Paused', exact: true })).toBeVisible();
  return errors;
}
const press = (page: Page, name: string) =>
  page.getByRole('button', { name, exact: true }).dispatchEvent('click');

test('the pause dims the live view by half, and lets go of it on the way out', async ({ page }) => {
  const errors = await openPause(page),
    stage = page.locator('#stage'),
    shade = page.locator('.dim-layer');
  const pixel = (png: Buffer) =>
    page.evaluate(
      async (bytes) => {
        const image = await createImageBitmap(
            new Blob([new Uint8Array(bytes)], { type: 'image/png' }),
          ),
          context = new OffscreenCanvas(image.width, image.height).getContext('2d')!;
        context.drawImage(image, 0, 0);
        return [...context.getImageData(30, 170, 1, 1).data].slice(0, 3);
      },
      [...png],
    );
  const shadePaint = async () => {
    // The pause screen lies over the dim: taken away for both pictures, so that only the dim tells
    // them apart.
    const bare = (style = '') =>
      stage.screenshot({
        style: `.pause-screen, .pause-screen * { visibility: hidden !important; } ${style}`,
      });
    const shown = await pixel(await bare()),
      hidden = await pixel(await bare('.dim-layer { visibility: hidden !important; }')),
      dim = await shade.evaluate((node) => Number(getComputedStyle(node).opacity)),
      layerAlpha = Number(
        await page.locator('.pause-button-layer').getAttribute('data-pause-alpha'),
      );
    // The dim layer is black at its current opacity over whatever the live view shows.
    for (let channel = 0; channel < 3; channel++)
      expect(Math.abs(shown[channel]! - hidden[channel]! * (1 - dim))).toBeLessThanOrEqual(1);
    return { dim, layerAlpha };
  };
  await press(page, 'Advance100 frames');
  const settled = await shadePaint();
  expect(settled.layerAlpha).toBe(1.03125);
  expect(settled.dim).toBeCloseTo(0.5, 5);
  await page.getByRole('button', { name: 'Resume', exact: true }).click();
  await press(page, 'Advance5 frames');
  const closing = await shadePaint();
  expect(closing.layerAlpha).toBeLessThan(settled.layerAlpha);
  expect(closing.dim).toBeLessThan(settled.dim);
  expect(errors).toEqual([]);
});

test('the foam lies still until it is touched, and its small bubbles pop', async ({ page }) => {
  const errors = await openPause(page);
  await press(page, 'Advance100 frames');
  /** Draws for a while on the page's own clock: the foam moves by that, not by the stage's frames. */
  const drawOn = (frames: number) =>
    page.evaluate(async (frames) => {
      const redraw = [...document.querySelectorAll('button')].find(
        ({ textContent }) => textContent === 'Redraw',
      )!;
      for (let i = 0; i < frames; i++) {
        await new Promise(requestAnimationFrame);
        redraw.click();
      }
    }, frames);
  const canvas = page.locator('.pause-space > canvas'),
    painted = () => canvas.evaluate((node) => (node as HTMLCanvasElement).toDataURL());
  await page.mouse.move(2, 2);
  await drawOn(200);
  await expect(page.locator('.pause-foam')).toHaveAttribute('data-painted', 'true');
  const still = await painted();
  await drawOn(60);
  expect(await painted()).toBe(still);

  await page.getByRole('button', { name: 'Settings', exact: true }).hover();
  await drawOn(60);
  expect(await painted(), 'the bubble under the pointer swells').not.toBe(still);

  // The small bubble at the lower right of Resume, beside My tank and Feedback.
  const middle = async (name: string) => {
    const box = (await page.getByRole('button', { name, exact: true }).boundingBox())!;
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  };
  const tank = await middle('My tank'),
    feedback = page.getByRole('button', { name: 'Feedback', exact: true });
  // (The fixture has no Feedback, so what lies there is only the small one.)
  await expect(feedback).toHaveCount(0);
  const resume = await middle('Resume'),
    scale = (tank.x - resume.x) / 158;
  await page.mouse.move(2, 2);
  await drawOn(120);
  const before = await painted();
  await page.mouse.click(resume.x + 160 * scale, resume.y + 124 * scale);
  await page.mouse.move(2, 2);
  await drawOn(5);
  expect(await painted(), 'it burst').not.toBe(before);
  await expect(page.getByRole('dialog', { name: 'Paused', exact: true })).toBeVisible();
  expect(errors).toEqual([]);
});
