import { expect, test, type Page } from '@playwright/test';
import { defaultDrawSize } from '../src/game/services/default-draw-size';
import { waitForMainMenu } from './helpers/main-menu';
import { stageScale } from './helpers/stage-scale';

// The page is the game frame (docs/v2-plan.md, section 2, "Decided on 2026-12-03, for step 7"): it
// covers the window exactly, and the 550x450 stage sits in the middle at min(draw size, the scale
// at which it fits). The draw size is the device's default: 2 on a desktop, 1 on a phone.
const devices = [
  { name: '1920x1080', width: 1920, height: 1080, phone: false },
  { name: '1366x768', width: 1366, height: 768, phone: false },
  { name: '2560x1080 ultrawide', width: 2560, height: 1080, phone: false },
  { name: '390x844 phone', width: 390, height: 844, phone: true },
  { name: '844x390 phone, landscape', width: 844, height: 390, phone: true },
  { name: '600x400 small desktop window', width: 600, height: 400, phone: false },
];
const STAGE = { width: 550, height: 450 };

type Rect = { x: number; y: number; width: number; height: number };
const stageRect = (page: Page): Promise<Rect> =>
  page.locator('.stage-space').evaluate((element) => {
    const { x, y, width, height } = element.getBoundingClientRect();
    return { x, y, width, height };
  });

for (const device of devices) {
  const expectedScale = Math.min(
    defaultDrawSize({
      coarsePointer: device.phone,
      screenWidth: device.width,
      screenHeight: device.height,
    }),
    device.width / STAGE.width,
    device.height / STAGE.height,
  );
  test.describe(device.name, () => {
    test.use({
      viewport: { width: device.width, height: device.height },
      isMobile: device.phone,
      hasTouch: device.phone,
    });

    test('the frame covers the window exactly, with nothing to scroll', async ({ page }) => {
      await page.goto('/');
      await expect(page.getByRole('button', { name: 'Play' })).toBeVisible();
      const geometry = await page.evaluate(() => {
        const box = (selector: string) => {
          const { x, y, width, height } = document.querySelector(selector)!.getBoundingClientRect();
          return { x, y, width, height };
        };
        window.scrollTo(100, 100);
        document.body.scrollTo(100, 100);
        const root = document.documentElement;
        return {
          shell: box('.site-shell'),
          frame: box('.stage-frame'),
          inner: { width: window.innerWidth, height: window.innerHeight },
          scrollbar: window.innerWidth - root.clientWidth,
          overflow: {
            x: Math.max(root.scrollWidth, document.body.scrollWidth) - window.innerWidth,
            y: Math.max(root.scrollHeight, document.body.scrollHeight) - window.innerHeight,
          },
          scrolled: {
            x: window.scrollX + document.body.scrollLeft,
            y: window.scrollY + root.scrollTop,
          },
        };
      });
      expect(geometry.inner).toEqual({ width: device.width, height: device.height });
      for (const box of [geometry.shell, geometry.frame]) {
        expect(box.x).toBeCloseTo(0, 1);
        expect(box.y).toBeCloseTo(0, 1);
        expect(box.width).toBeCloseTo(device.width, 1);
        expect(box.height).toBeCloseTo(device.height, 1);
      }
      expect(geometry.scrollbar).toBe(0);
      expect(geometry.overflow.x).toBeLessThanOrEqual(0);
      expect(geometry.overflow.y).toBeLessThanOrEqual(0);
      expect(geometry.scrolled).toEqual({ x: 0, y: 0 });
    });

    test('the stage is centred at the draw size, smaller only when it does not fit', async ({
      page,
    }) => {
      await page.goto('/');
      await expect(page.getByRole('button', { name: 'Play' })).toBeVisible();
      const scale = await stageScale(page);
      expect(Math.abs(scale - expectedScale)).toBeLessThan(0.01);
      const rect = await stageRect(page);
      expect(Math.abs(rect.width - STAGE.width * expectedScale)).toBeLessThan(
        STAGE.width * 0.01 + 0.5,
      );
      expect(Math.abs(rect.height - STAGE.height * expectedScale)).toBeLessThan(
        STAGE.height * 0.01 + 0.5,
      );
      expect(Math.abs(rect.x + rect.width / 2 - device.width / 2)).toBeLessThan(1);
      expect(Math.abs(rect.y + rect.height / 2 - device.height / 2)).toBeLessThan(1);
      // It never leaves the window.
      expect(rect.x).toBeGreaterThanOrEqual(-1);
      expect(rect.y).toBeGreaterThanOrEqual(-1);
      expect(rect.x + rect.width).toBeLessThanOrEqual(device.width + 1);
      expect(rect.y + rect.height).toBeLessThanOrEqual(device.height + 1);
    });

    test('the first paint of the start screen is already centred at that scale', async ({
      page,
    }) => {
      // The stage's box on the first animation frame that can see it, before any script of the
      // page has laid anything out.
      await page.addInitScript(() => {
        const look = () => {
          const element = document.querySelector('.stage-space');
          if (!element) return requestAnimationFrame(look);
          const { x, y, width, height } = element.getBoundingClientRect();
          (window as any).firstPaintStage = { x, y, width, height };
        };
        requestAnimationFrame(look);
      });
      await page.goto('/');
      await expect(page.getByRole('button', { name: 'Play' })).toBeVisible();
      await page.waitForTimeout(500);
      const first = (await page.evaluate(() => (window as any).firstPaintStage)) as Rect;
      const later = await stageRect(page);
      expect(first).toBeTruthy();
      for (const key of ['x', 'y', 'width', 'height'] as const)
        expect(Math.abs(first[key] - later[key]), key).toBeLessThan(0.5);
      expect(Math.abs(first.width / STAGE.width - expectedScale)).toBeLessThan(0.01);
    });

    test('a pointer lands where it points, on the start screen and in the menu', async ({
      page,
    }) => {
      const point = async (target: ReturnType<Page['locator']>) => {
        const box = (await target.boundingBox())!;
        const x = box.x + box.width / 2,
          y = box.y + box.height / 2;
        if (device.phone) await page.touchscreen.tap(x, y);
        else await page.mouse.click(x, y);
      };
      await page.goto('/');
      await point(page.getByRole('button', { name: 'Play' }));
      await waitForMainMenu(page);
      // The menu maps the pointer through the stage's scale: its Play button opens the sources.
      await point(page.getByRole('button', { name: 'Play', exact: true }));
      await expect(page.getByRole('dialog', { name: 'Choose your tanks' })).toBeVisible();
    });

    test('the unsaved notice stays inside the window and does not move the stage', async ({
      page,
    }) => {
      await page.addInitScript(() => {
        const write = Storage.prototype.setItem;
        Storage.prototype.setItem = function (name: string, value: string) {
          if ((window as any).quota && name.startsWith('soaptank.profile'))
            throw new Error('quota');
          write.call(this, name, value);
        };
      });
      await page.goto('/');
      await expect(page.getByRole('button', { name: 'Play' })).toBeVisible();
      const before = await stageRect(page);
      await page.evaluate(() => ((window as any).quota = true));
      await page.getByRole('button', { name: 'Play' }).click();
      await waitForMainMenu(page);
      const notice = page.locator('.save-notice');
      await expect(notice).toContainText('CHANGES MAY NOT BE SAVED');
      const box = (await notice.boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.y).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(device.width);
      expect(box.y + box.height).toBeLessThanOrEqual(device.height);
      const after = await stageRect(page);
      for (const key of ['x', 'y', 'width', 'height'] as const)
        expect(Math.abs(after[key] - before[key]), key).toBeLessThan(0.5);
      expect(
        await page.evaluate(() => document.documentElement.scrollHeight <= window.innerHeight),
      ).toBe(true);
    });
  });
}
