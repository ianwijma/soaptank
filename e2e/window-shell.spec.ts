import { expect, test, type Page } from '@playwright/test';
import { DRAW_SIZE_STEP, defaultDrawSize } from '../src/game/core/draw-size';
import { stageResolution } from '../src/game/render/sharpness';
import { startNewGame } from './helpers/journey/play';
import { waitForMainMenu } from './helpers/main-menu';
import { useRealRenderer } from './helpers/photoreal';
import { stageScale } from './helpers/stage-scale';

// Each test is its own group, so CI's slices (cut by group) can cut inside this file.
test.describe.configure({ mode: 'parallel', timeout: 120000 });

// Play shows when all of the loading is done (device check, every photoreal file, the artwork),
// which software graphics make slow: not the default 5 s of an expectation.
const PLAY_READY_MS = 90000;

// The page is the game frame (docs/v2-plan.md, section 2, "Decided on 2026-12-03, for step 7"): it
// covers the window exactly, and the 550x450 stage sits in the middle at min(draw size, the scale
// at which it fits). The draw size is the device's default: 2 on a desktop, 1 on a phone. `touch`
// emulates a coarse pointer, with the screen the size of the window; `scale` pins the cases where
// a phone and a desktop would differ.
const devices: {
  name: string;
  width: number;
  height: number;
  touch: boolean;
  scale?: number;
}[] = [
  { name: '1920x1080', width: 1920, height: 1080, touch: false },
  { name: '1366x768', width: 1366, height: 768, touch: false },
  { name: '2560x1080 ultrawide', width: 2560, height: 1080, touch: false },
  { name: '390x844 phone', width: 390, height: 844, touch: true },
  { name: '844x390 phone, landscape', width: 844, height: 390, touch: true },
  // A desktop would show this one at 1.244.
  { name: '1000x560 phone, landscape', width: 1000, height: 560, touch: true, scale: 1 },
  // Tablets are not phones: they fit under the desktop's draw size of 2.
  { name: '820x1180 tablet', width: 820, height: 1180, touch: true, scale: 820 / 550 },
  { name: '1180x820 tablet, landscape', width: 1180, height: 820, touch: true, scale: 820 / 450 },
  { name: '600x400 small desktop window', width: 600, height: 400, touch: false },
];
const STAGE = { width: 550, height: 450 };

type Rect = { x: number; y: number; width: number; height: number };
const stageRect = (page: Page): Promise<Rect> =>
  page.locator('.stage-space').evaluate((element) => {
    const { x, y, width, height } = element.getBoundingClientRect();
    return { x, y, width, height };
  });

test.describe('1201x1101, an odd window', () => {
  test.use({ viewport: { width: 1201, height: 1101 } });

  test('the stage sits on whole pixels, centred', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('button', { name: 'Play' })).toBeVisible({
      timeout: PLAY_READY_MS,
    });
    const rect = await stageRect(page);
    expect(Number.isInteger(rect.x), `left ${rect.x}`).toBe(true);
    expect(Number.isInteger(rect.y), `top ${rect.y}`).toBe(true);
    expect(Math.abs(rect.x + rect.width / 2 - 1201 / 2)).toBeLessThan(1);
    expect(Math.abs(rect.y + rect.height / 2 - 1101 / 2)).toBeLessThan(1);
  });
});

test.describe('a chosen draw size at 1920x1080', () => {
  test.use({ viewport: { width: 1920, height: 1080 } });
  const FIT = Math.min(1920 / STAGE.width, 1080 / STAGE.height);
  const slider = (page: Page) => page.getByRole('slider', { name: 'Draw size' });
  const inlineSize = (page: Page) =>
    page
      .locator('.site-shell')
      .evaluate((element) => (element as HTMLElement).style.getPropertyValue('--draw-size'));
  const openSettingsFromStart = async (page: Page) => {
    await page.goto('/');
    await page.getByRole('button', { name: 'Play' }).click();
    await waitForMainMenu(page);
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await expect(slider(page)).toBeVisible();
  };

  for (const size of [1, 1.5, 3]) {
    const scale = Math.min(size, FIT);
    test(`${size}: the stage and the game canvas follow`, async ({ page }) => {
      // The size of the real renderer's canvas; no pixel is read.
      await useRealRenderer(page, { unpainted: true });
      await openSettingsFromStart(page);
      await slider(page).fill(String(size));
      await expect.poll(() => stageScale(page)).toBeCloseTo(scale, 4);
      await page.getByRole('button', { name: 'DONE' }).click();
      await waitForMainMenu(page);
      await startNewGame(page);
      // In a run the stage is at exactly the chosen draw size (the window just shows more or
      // less of the field); the game canvas covers the window, so its backing store is the
      // visible area (the window over the draw size) at the stage's resolution.
      expect(await stageScale(page)).toBeCloseTo(size, 4);
      const visible = { width: 1920 / size, height: 1080 / size },
        backing =
          visible.width *
          stageResolution({
            cssScale: size,
            devicePixelRatio: 1,
            stageWidth: visible.width,
            stageHeight: visible.height,
            efficient: false,
          });
      await expect
        .poll(() =>
          page.locator('.game-canvas canvas').evaluate((node) => (node as HTMLCanvasElement).width),
        )
        .toBe(Math.round(backing));
    });
  }

  test('without a choice the default applies; the start screen goes back to it', async ({
    page,
  }) => {
    await openSettingsFromStart(page);
    expect(await inlineSize(page)).toBe('');
    await expect(slider(page)).toHaveValue('2');
    await expect.poll(() => stageScale(page)).toBeCloseTo(2, 5);
    await slider(page).fill('1');
    await expect.poll(() => stageScale(page)).toBeCloseTo(1, 5);
    await page.getByRole('button', { name: 'DONE' }).click();
    await waitForMainMenu(page);
    // Back at the start screen (a reload, now that the menu has no way back): the default again,
    // until Play loads the profile and its chosen size.
    await page.reload();
    await expect(page.getByRole('button', { name: 'Play' })).toBeVisible({
      timeout: PLAY_READY_MS,
    });
    await expect.poll(() => stageScale(page)).toBeCloseTo(2, 5);
    expect(await inlineSize(page)).toBe('');
    await page.getByRole('button', { name: 'Play' }).click();
    await expect.poll(() => stageScale(page)).toBeCloseTo(1, 5);
  });

  test('a pointer drag applies on release, so the slider does not run from the pointer', async ({
    page,
  }) => {
    await openSettingsFromStart(page);
    // The menu takes no input while it is still moving the settings in.
    await expect(slider(page)).toBeEnabled();
    const box = (await slider(page).boundingBox())!;
    const y = box.y + box.height / 2;
    await page.mouse.move(box.x + box.width * 0.6, y);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.2, y, { steps: 8 });
    const dragged = Number(await slider(page).inputValue());
    expect(dragged).toBeLessThan(1.5);
    expect(dragged).toBeGreaterThan(0.5);
    expect(await stageScale(page)).toBeCloseTo(2, 5);
    // Released off the slider.
    await page.mouse.move(box.x + box.width * 0.2, y + 100);
    await page.mouse.up();
    await expect.poll(() => stageScale(page)).toBeCloseTo(dragged, 5);
    await expect(slider(page)).toHaveValue(String(dragged));
  });

  // Holds the mouse on a dragged slider and counts the profile writes from here on.
  const holdDrag = async (page: Page) => {
    await openSettingsFromStart(page);
    await expect(slider(page)).toBeEnabled();
    await page.evaluate(() => {
      const write = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key: string, value: string) {
        if (key === 'soaptank.profile.v1') document.body.dataset.writes += '+';
        write.call(this, key, value);
      };
      document.body.dataset.writes = '';
    });
    const box = (await slider(page).boundingBox())!;
    const y = box.y + box.height / 2;
    await page.mouse.move(box.x + box.width * 0.6, y);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.2, y, { steps: 8 });
    expect(await stageScale(page)).toBeCloseTo(2, 5);
    return { box, y, dragged: Number(await slider(page).inputValue()) };
  };
  const writes = (page: Page) => page.evaluate(() => document.body.dataset.writes!.length);
  // The mouse is the primary pointer, id 1. Sent to the window, so the slider never hears it.
  const endOnWindow = (page: Page, type: string) =>
    page.evaluate((type) => window.dispatchEvent(new PointerEvent(type, { pointerId: 1 })), type);
  const expectAppliedOnceThenKeys = async (page: Page, dragged: number) => {
    await expect.poll(() => stageScale(page)).toBeCloseTo(dragged, 5);
    await expect(slider(page)).toHaveValue(String(dragged));
    expect(await writes(page)).toBe(1);
    await slider(page).press('ArrowRight');
    const next = dragged + DRAW_SIZE_STEP;
    await expect(slider(page)).toHaveValue(String(next));
    await expect.poll(() => stageScale(page)).toBeCloseTo(next, 5);
    expect(await writes(page)).toBe(2);
  };

  test('a drag released outside the slider applies once', async ({ page }) => {
    const { box, y, dragged } = await holdDrag(page);
    await page.mouse.move(box.x + box.width * 0.2, y + 100);
    await page.mouse.up();
    await expectAppliedOnceThenKeys(page, dragged);
  });

  for (const type of ['pointerup', 'pointercancel']) {
    test(`a ${type} only the window hears ends the drag`, async ({ page }) => {
      const { dragged } = await holdDrag(page);
      await endOnWindow(page, type);
      await expect.poll(() => stageScale(page)).toBeCloseTo(dragged, 5);
      await page.mouse.up();
      await expectAppliedOnceThenKeys(page, dragged);
    });
  }

  test('closing the settings mid-drag applies nothing', async ({ page }) => {
    await holdDrag(page);
    await page.keyboard.press('Escape');
    await expect(slider(page)).toHaveCount(0);
    await page.mouse.up();
    expect(
      await page.evaluate(
        () => JSON.parse(localStorage.getItem('soaptank.profile.v1')!).settings.drawSize,
      ),
    ).toBeNull();
    expect(await inlineSize(page)).toBe('');
  });
});

for (const device of devices) {
  const expectedScale = Math.min(
    defaultDrawSize({
      coarsePointer: device.touch,
      shortSide: Math.min(device.width, device.height),
    }),
    device.width / STAGE.width,
    device.height / STAGE.height,
  );
  test.describe(device.name, () => {
    test.use({
      viewport: { width: device.width, height: device.height },
      screen: { width: device.width, height: device.height },
      isMobile: device.touch,
      hasTouch: device.touch,
    });

    test('the frame covers the window exactly, with nothing to scroll', async ({ page }) => {
      await page.goto('/');
      await expect(page.getByRole('button', { name: 'Play' })).toBeVisible({
        timeout: PLAY_READY_MS,
      });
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
      await expect(page.getByRole('button', { name: 'Play' })).toBeVisible({
        timeout: PLAY_READY_MS,
      });
      const scale = await stageScale(page);
      expect(Math.abs(scale - expectedScale)).toBeLessThan(0.01);
      if (device.scale) expect(scale).toBeCloseTo(device.scale, 3);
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
      await expect(page.getByRole('button', { name: 'Play' })).toBeVisible({
        timeout: PLAY_READY_MS,
      });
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
        if (device.touch) await page.touchscreen.tap(x, y);
        else await page.mouse.click(x, y);
      };
      await page.goto('/');
      await point(page.getByRole('button', { name: 'Play' }));
      await waitForMainMenu(page);
      // The menu maps the pointer through the stage's scale: its Enemy sources button (Play starts
      // a run at once now) opens the sources.
      await point(page.getByRole('button', { name: 'Enemy sources', exact: true }));
      await expect(page.getByRole('dialog', { name: 'Enemy sources' })).toBeVisible();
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
      await expect(page.getByRole('button', { name: 'Play' })).toBeVisible({
        timeout: PLAY_READY_MS,
      });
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
