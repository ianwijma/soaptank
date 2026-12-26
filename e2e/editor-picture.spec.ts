import { expect, test, type Page } from '@playwright/test';
import { passStartScreen } from './helpers/start-screen';
import { builtInTanks } from './helpers/built-in-tanks';
import type { TankDesign, TankPart } from '../src/game/core/types';
import { DEFAULT_SETTINGS } from '../src/game/core/constants';
import { PROFILE_VERSION } from '../src/game/core/profile-version';
import { expectFewContexts } from './helpers/contexts';
import { watchForPageErrors } from './helpers/journey/app';
import { openMyTanks, renameTank } from './helpers/journey/editor';
import { waitForMainMenu } from './helpers/main-menu';
import { visitAdjacentFieldAndReturn } from './helpers/field-travel';
import { useRealPictures, useRealRenderer } from './helpers/photoreal';

// The editor canvas in the photoreal film on the sand (step 9, decision 290), with the real maker.

// The real maker in software GL, and a run besides: more than a minute on a slow machine.
test.describe.configure({ timeout: 180000 });

const starter: TankDesign = builtInTanks.avatar_defaults[0];

const part = (key: string, x: number, y: number): TankPart => ({
  key,
  type: 1003,
  twin: '',
  x,
  y,
  rotation: 0,
  scale: 1,
  radius: 17.5,
});
/** Two bubbles touching on the left, and one far to the right to drag. */
const tank: TankDesign = {
  ...starter,
  id: 'picture9',
  name: 'Picture Tank',
  avatar: false,
  sourceCode: undefined,
  parts: [part('a', -80, 0), part('b', -55, 10), part('mover', 70, 0)],
};

/** Counts the GL contexts that live at each animation frame, the most at once. */
async function watchContexts(page: Page) {
  await page.addInitScript(() => {
    const seen = { contexts: [] as WebGL2RenderingContext[], mostAlive: 0 };
    (window as unknown as { __seen: typeof seen }).__seen = seen;
    const getContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (
      this: HTMLCanvasElement,
      ...args: unknown[]
    ) {
      const context = (getContext as (...a: unknown[]) => unknown).apply(this, args);
      if (
        context &&
        String(args[0]).startsWith('webgl') &&
        !seen.contexts.includes(context as WebGL2RenderingContext)
      )
        seen.contexts.push(context as WebGL2RenderingContext);
      return context;
    } as typeof getContext;
    const frame = () => {
      // (A canvas of no size is Pixi asking the GPU its limits; it never draws.)
      seen.mostAlive = Math.max(
        seen.mostAlive,
        // (The UI kit's own is counted by `helpers/contexts.ts`.)
        seen.contexts.filter(
          (gl) =>
            !gl.isContextLost() &&
            (gl.canvas as HTMLCanvasElement).width > 0 &&
            (gl.canvas as HTMLCanvasElement).dataset.kitSheet === undefined,
        ).length,
      );
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  });
}

const canvas = (page: Page) => page.locator('.editor-canvas-draw');

async function openTank(page: Page, design: TankDesign = tank) {
  await page.goto('/editor');
  await passStartScreen(page);
  await expect(page.locator('.editor-screen')).toBeVisible();
  await page.getByRole('button', { name: 'Menu', exact: true }).click();
  await waitForMainMenu(page);
  await openMyTanks(page);
  await page.getByLabel('Import tank design').setInputFiles({
    name: 'picture.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(design)),
  });
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await expect(page.locator('.editor-canvas')).toHaveAttribute(
    'data-parts',
    String(design.parts.length),
  );
}

async function ready(page: Page) {
  await expect(page.locator('.editor-sand')).toHaveAttribute('data-picture', 'ready', {
    timeout: 90000,
  });
  await expect(canvas(page)).toHaveAttribute('data-picture', 'ready', { timeout: 90000 });
}

/** Where a point of the tank is on the page. */
async function at(page: Page, point: { x: number; y: number }) {
  const box = (await canvas(page).boundingBox())!,
    [zoom, cx, cy] = (await page.locator('.editor-canvas').getAttribute('data-view'))!
      .split(' ')
      .map(Number);
  return {
    x: box.x + box.width / 2 + (point.x - cx!) * zoom!,
    y: box.y + box.height / 2 + (point.y - cy!) * zoom!,
  };
}

/** The canvas's pixels in a square round a point of the tank. */
async function around(page: Page, point: { x: number; y: number }, reach: number) {
  const spot = await at(page, point);
  return canvas(page).evaluate(
    (node, { x, y, reach }) => {
      const element = node as HTMLCanvasElement,
        box = element.getBoundingClientRect(),
        ratio = element.width / box.width;
      return Array.from(
        element
          .getContext('2d')!
          .getImageData(
            Math.round((x - box.left - reach) * ratio),
            Math.round((y - box.top - reach) * ratio),
            Math.round(2 * reach * ratio),
            Math.round(2 * reach * ratio),
          ).data,
      );
    },
    { ...spot, reach },
  );
}

/** How many of two equal reads' pixels differ by more than a rounding step. */
const changed = (a: number[], b: number[]) => {
  let count = 0;
  for (let i = 0; i < a.length; i += 4)
    if ([0, 1, 2, 3].some((c) => Math.abs(a[i + c]! - b[i + c]!) > 2)) count++;
  return count;
};

test('dragging one part leaves the other bubbles as they were, on the sand', async ({ page }) => {
  const errors = watchForPageErrors(page);
  await useRealPictures(page);
  await watchContexts(page);
  // The reads below compare pixels of two draws, so both must be rasterised the same way: Chrome
  // moves a canvas from the GPU to the CPU once it is read a few times, which changes how the edges
  // of the rings come out. Ask for the CPU from the start.
  await page.addInitScript(() => {
    const getContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (
      this: HTMLCanvasElement,
      type: string,
      options?: object,
    ) {
      return (getContext as (...a: unknown[]) => unknown).call(
        this,
        type,
        type === '2d' ? { ...options, willReadFrequently: true } : options,
      );
    } as typeof getContext;
  });
  await openTank(page);
  await ready(page);
  // No mirror: the line across the middle would else go when the lone part is picked.
  await page
    .getByRole('group', { name: 'Mirror' })
    .getByRole('button', { name: 'No mirror', exact: true })
    .click();
  await expect(page.locator('.editor-canvas')).toHaveAttribute('data-mirror-lines', '');
  // (The canvas is drawn after the screen has taken the change.)
  await page.evaluate(
    () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
  );
  const still = { x: -67, y: 5 };
  const before = await around(page, still, 30),
    moverBefore = await around(page, { x: 70, y: 0 }, 20);
  // The film is there: pixels of the bubbles are not clear.
  expect(before.filter((value, i) => i % 4 === 3 && value > 40).length).toBeGreaterThan(300);
  // To a point as far from the middle: the tank keeps its size, so the tier's ring stays.
  const from = await at(page, { x: 70, y: 0 }),
    to = await at(page, { x: 0, y: 70 });
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 8 });
  await page.mouse.up();
  await ready(page);
  expect(changed(moverBefore, await around(page, { x: 70, y: 0 }, 20))).toBeGreaterThan(100);
  await expect.poll(async () => changed(before, await around(page, still, 30))).toBe(0);
  await expectFewContexts(page);
  expect(errors).toEqual([]);
});

test('the test arena and Play from the editor keep to two GL contexts at rest', async ({
  page,
}) => {
  const errors = watchForPageErrors(page);
  await useRealPictures(page);
  await useRealRenderer(page);
  await watchContexts(page);
  await openTank(page);
  await ready(page);
  await page.getByRole('button', { name: 'Test in arena', exact: true }).click();
  await expect(page.locator('.game-canvas canvas')).toBeVisible({ timeout: 90000 });
  await page.waitForTimeout(3000);
  await expectFewContexts(page);
  // A fresh page, and the tank from the library again.
  await page.goto('/');
  await passStartScreen(page);
  await waitForMainMenu(page);
  await openMyTanks(page);
  await page
    .locator('.saved-tanks article')
    .filter({ has: page.getByText(tank.name, { exact: true }) })
    .getByRole('button', { name: 'Edit', exact: true })
    .click();
  await ready(page);
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(page.getByLabel('Tank health')).toBeAttached({ timeout: 90000 });
  await page.waitForTimeout(3000);
  await expectFewContexts(page);
  expect(errors).toEqual([]);
});

test('a lost picture context keeps the sand, and the tank comes back', async ({ page }) => {
  const errors = watchForPageErrors(page);
  await useRealPictures(page);
  await watchContexts(page);
  await openTank(page);
  await ready(page);
  const sand = await page
    .locator('.editor-sand')
    .evaluate((node) => (node as HTMLCanvasElement).toDataURL());
  await page.evaluate(() => {
    const { contexts } = (window as unknown as { __seen: { contexts: WebGL2RenderingContext[] } })
      .__seen;
    for (const gl of contexts)
      if (!gl.isContextLost()) gl.getExtension('WEBGL_lose_context')?.loseContext();
  });
  // A moved view needs a new picture: the next maker makes it.
  await page.getByRole('button', { name: 'Zoom in', exact: true }).click();
  expect(
    await page.locator('.editor-sand').evaluate((node) => (node as HTMLCanvasElement).toDataURL()),
  ).toBe(sand);
  await ready(page);
  await expect
    .poll(
      async () =>
        (await around(page, { x: -67, y: 5 }, 30)).filter((v, i) => i % 4 === 3 && v > 40).length,
      { timeout: 90000 },
    )
    .toBeGreaterThan(300);
  expect(errors).toEqual([]);
});

test('a gun that cannot be had leaves the tank drawn without it, and comes once it loads', async ({
  page,
}) => {
  const errors = watchForPageErrors(page);
  await useRealPictures(page);
  const gun = '**/photoreal/guns/2006.glb*';
  await page.route(gun, (route) => route.abort());
  await openTank(page, {
    ...tank,
    parts: [
      part('a', -80, 0),
      part('b', -55, 10),
      { ...part('g', 70, 0), type: 2006, radius: 17.325 },
    ],
  });
  await ready(page);
  await expect(page.locator('.editor-canvas .tank-loader')).toHaveCount(0);
  const without = await around(page, { x: 70, y: 0 }, 30);
  // The gun's bubble is there, without a gun.
  expect(without.filter((v, i) => i % 4 === 3 && v > 40).length).toBeGreaterThan(100);
  await page.unroute(gun);
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect
    .poll(async () => changed(without, await around(page, { x: 70, y: 0 }, 30)), {
      timeout: 90000,
    })
    .toBeGreaterThan(200);
  expect(errors).toEqual([]);
});

/** The page can be hidden and shown by the test (the picture maker is let go while hidden). */
async function fakeVisibility(page: Page) {
  await page.addInitScript(() => {
    let hidden = false;
    Object.defineProperty(document, 'visibilityState', {
      get: () => (hidden ? 'hidden' : 'visible'),
    });
    (window as unknown as { __setHidden: (on: boolean) => void }).__setHidden = (on) => {
      hidden = on;
      document.dispatchEvent(new Event('visibilitychange'));
    };
  });
}
const setHidden = (page: Page, on: boolean) =>
  page.evaluate(
    (on) => (window as unknown as { __setHidden: (on: boolean) => void }).__setHidden(on),
    on,
  );

test('hiding and showing the page keeps the tank on the canvas while it is changed', async ({
  page,
}) => {
  const errors = watchForPageErrors(page);
  await useRealPictures(page);
  await fakeVisibility(page);
  await hideInStart(page);
  await openTank(page);
  await ready(page);
  await page
    .getByRole('group', { name: 'Mirror' })
    .getByRole('button', { name: 'No mirror', exact: true })
    .click();
  await ready(page);
  const still = { x: -67, y: 5 };
  const spot = await at(page, still),
    before = await around(page, still, 30);
  await setHidden(page, true);
  await page.waitForTimeout(500);
  await setHidden(page, false);
  // At every frame from here: the two still bubbles are on the canvas as before, and no loader
  // shows. (A canvas without the tank differs in more than half of the bubbles' pixels.)
  const film = before.filter((value, i) => i % 4 === 3 && value > 40).length;
  expect(film).toBeGreaterThan(300);
  await canvas(page).evaluate(
    (node, { spot, film }) => {
      const element = node as HTMLCanvasElement,
        copy = document.createElement('canvas'),
        seen = { frames: 0, bare: 0, loader: 0 };
      copy.width = copy.height = 60;
      const ctx = copy.getContext('2d', { willReadFrequently: true })!;
      (window as unknown as { __kept: typeof seen }).__kept = seen;
      const frame = () => {
        const box = element.getBoundingClientRect(),
          ratio = element.width / box.width;
        ctx.clearRect(0, 0, 60, 60);
        ctx.drawImage(
          element,
          (spot.x - box.left - 30) * ratio,
          (spot.y - box.top - 30) * ratio,
          60 * ratio,
          60 * ratio,
          0,
          0,
          60,
          60,
        );
        const { data } = ctx.getImageData(0, 0, 60, 60);
        let painted = 0;
        for (let i = 3; i < data.length; i += 4) if (data[i]! > 40) painted++;
        seen.frames++;
        if (painted < film * 0.6) seen.bare++;
        if (document.querySelector('.editor-canvas .tank-loader')) seen.loader++;
        requestAnimationFrame(frame);
      };
      frame();
    },
    { spot, film },
  );
  const from = await at(page, { x: 70, y: 0 }),
    to = await at(page, { x: 0, y: 70 });
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 8 });
  await page.mouse.up();
  await ready(page);
  const kept = await page.evaluate(
    () =>
      (window as unknown as { __kept: { frames: number; bare: number; loader: number } }).__kept,
  );
  expect(kept.frames).toBeGreaterThan(1);
  expect({ bare: kept.bare, loader: kept.loader }).toEqual({ bare: 0, loader: 0 });

  // Hidden while a new maker starts, at one point of the start after the other.
  const hit = new Set<boolean>();
  for (let turns = 0; turns <= 60; turns++) {
    const answer = await Promise.race([
      hiddenInStart(page, turns),
      new Promise<'frozen'>((resolve) => setTimeout(() => resolve('frozen'), 30000)),
    ]);
    expect(answer, `${turns} turns after the probe`).toMatchObject({ alive: 0 });
    hit.add((answer as { asked: boolean }).asked);
  }
  // Both before the renderer had its context and after.
  expect([...hit].sort()).toEqual([false, true]);
  await page.locator('.editor-sand').evaluate((node) => (node.dataset.picture = 'loading'));
  await setHidden(page, false);
  await page.setViewportSize({ width: 1100, height: 900 });
  await ready(page);
  expect(errors).toEqual([]);
});

type Race = typeof window & {
  __contexts: WebGL2RenderingContext[];
  __race?: { turns: number; state: 'armed' | 'counting' | 'hidden'; asked: boolean };
  __setHidden: (on: boolean) => void;
};

/**
 * Lets the maker be given up (the page hidden) `turns` microtasks after the probe that runs right
 * before Pixi starts (`requireContext`, a canvas of no size); with -1, from inside the renderer's
 * own request for its context. Also notes every GL context made.
 */
async function hideInStart(page: Page) {
  await page.addInitScript(() => {
    const seen = window as Race;
    seen.__contexts = [];
    const get = HTMLCanvasElement.prototype.getContext as (...a: unknown[]) => unknown;
    HTMLCanvasElement.prototype.getContext = function (
      this: HTMLCanvasElement,
      ...args: unknown[]
    ) {
      const context = get.apply(this, args) as WebGL2RenderingContext | null;
      if (!context || !String(args[0]).startsWith('webgl')) return context;
      if (!seen.__contexts.includes(context)) seen.__contexts.push(context);
      const race = seen.__race,
        probe = this.width === 0 && this.height === 0;
      const hide = () => {
        race!.state = 'hidden';
        seen.__setHidden(true);
      };
      if (race?.state === 'armed' && probe) {
        race.state = 'counting';
        let left = race.turns;
        const step = () => (left-- > 0 ? queueMicrotask(step) : hide());
        if (left >= 0) queueMicrotask(step);
      } else if (race?.state === 'counting' && !probe) {
        race.asked = true;
        if (race.turns < 0) hide();
      }
      return context;
    } as HTMLCanvasElement['getContext'];
  });
}

/** One start of the maker, given up on its way; then how many contexts are still alive. */
const hiddenInStart = (page: Page, turns: number) =>
  page.evaluate(async (turns) => {
    const seen = window as Race,
      later = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
    seen.__setHidden(true);
    const race: NonNullable<Race['__race']> = { turns, state: 'armed', asked: false };
    seen.__race = race;
    seen.__setHidden(false);
    while (race.state !== 'hidden') await later(10);
    // Time for what is left of the start to end, or to hang the page.
    await later(100);
    return {
      asked: race.asked,
      alive: seen.__contexts.filter(
        (gl) => !gl.isContextLost() && (gl.canvas as HTMLCanvasElement).width > 0,
      ).length,
    };
  }, turns);

type Faults = typeof window & { __broken?: boolean; __thrown?: number };

/** Makes every 2D drawing of the canvas and the mini-map throw while `__broken`. */
async function breakableCanvases(page: Page) {
  await page.addInitScript(() => {
    const seen = window as Faults;
    const fail = (canvas: HTMLCanvasElement | OffscreenCanvas) => {
      if (
        seen.__broken &&
        canvas instanceof HTMLCanvasElement &&
        canvas.matches('.editor-canvas-draw, .editor-minimap canvas')
      ) {
        seen.__thrown = (seen.__thrown ?? 0) + 1;
        throw new Error('forced drawing');
      }
    };
    const getContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (
      this: HTMLCanvasElement,
      ...args: unknown[]
    ) {
      fail(this);
      return (getContext as (...a: unknown[]) => unknown).apply(this, args);
    } as typeof getContext;
    for (const name of ['drawImage', 'clearRect'] as const) {
      const draw = CanvasRenderingContext2D.prototype[name] as (...a: unknown[]) => void;
      CanvasRenderingContext2D.prototype[name] = function (
        this: CanvasRenderingContext2D,
        ...args: unknown[]
      ) {
        fail(this.canvas);
        draw.apply(this, args);
      };
    }
  });
}
const broken = (page: Page, on: boolean) =>
  page.evaluate((on) => ((window as Faults).__broken = on), on);
const partsJson = (page: Page) => page.locator('.editor-screen').getAttribute('data-parts-json');
/** How many pixels of a canvas are painted. */
const inked = (page: Page, selector: string) =>
  page.locator(selector).evaluate((node) => {
    const element = node as HTMLCanvasElement,
      { data } = element.getContext('2d')!.getImageData(0, 0, element.width, element.height);
    let count = 0;
    for (let i = 3; i < data.length; i += 4) if (data[i]! > 40) count++;
    return count;
  });
/** The editor's tank as the game's own parts, which can be saved. */
const whole: TankDesign = { ...starter, id: 'draw9', name: 'Draw Tank', sourceCode: undefined };

test('canvases that cannot be drawn for ever keep the work, and heal', async ({ page }) => {
  const errors = watchForPageErrors(page);
  await useRealPictures(page);
  await breakableCanvases(page);
  await openTank(page, whole);
  await ready(page);
  const tools = page.getByLabel('Editor tools'),
    save = tools.getByRole('button', { name: /^Save/ }),
    start = await partsJson(page);
  await broken(page, true);
  // Every change asks for a draw, which fails; the work goes on and no pop-up opens.
  await page.keyboard.press('Control+a');
  await page.keyboard.press('ArrowRight');
  await expect.poll(() => partsJson(page)).not.toBe(start);
  await page.waitForTimeout(3000);
  expect(await page.evaluate(() => (window as Faults).__thrown)).toBeGreaterThan(3);
  await expect(page.locator('.crash-host')).toHaveCount(0);
  await expect(canvas(page)).toHaveAttribute('data-picture', 'loading');
  const moved = await partsJson(page);
  await page.keyboard.press('Control+z');
  await expect.poll(() => partsJson(page)).toBe(start);
  await page.keyboard.press('Control+Shift+z');
  await expect.poll(() => partsJson(page)).toBe(moved);
  await expect(save).not.toHaveText('Saved');
  await save.click();
  await expect(save).toHaveText('Saved');
  await expect(page.locator('.crash-host')).toHaveCount(0);

  // Healed: the next try draws both, with no change asked for.
  await broken(page, false);
  await expect(canvas(page)).toHaveAttribute('data-picture', 'ready', { timeout: 60000 });
  await expect.poll(() => inked(page, '.editor-canvas-draw')).toBeGreaterThan(300);
  await expect
    .poll(() => inked(page, '.editor-minimap canvas'), { timeout: 60000 })
    .toBeGreaterThan(50);
  expect(errors).toEqual([]);
});

test('a canvas that cannot be rendered is made again, with its view and the work', async ({
  page,
}) => {
  await useRealPictures(page);
  await openTank(page, whole);
  await ready(page);
  const box = page.locator('.editor-canvas'),
    start = await partsJson(page);
  await page.getByRole('button', { name: 'Zoom in', exact: true }).click();
  await expect(page.getByLabel('Zoom level')).not.toHaveText('100%');
  const view = (await box.getAttribute('data-view'))!;

  // The mini-map's frame is clamped to the map's width while it renders.
  await page.evaluate(() => {
    const min = Math.min;
    Math.min = (...values: number[]) => {
      if ((window as Faults).__broken && values[0] === 132) throw new Error('forced map');
      return min(...values);
    };
  });
  await broken(page, true);
  await page.getByRole('button', { name: 'Zoom in', exact: true }).click();
  await expect(page.locator('.editor-minimap')).toHaveCount(0);
  await expect(canvas(page)).toBeVisible();
  await expect(page.locator('.crash-host')).toHaveCount(0);
  await broken(page, false);
  await expect(page.locator('.editor-minimap')).toHaveCount(1, { timeout: 60000 });
  await page.getByRole('button', { name: 'Zoom out', exact: true }).click();
  await expect(box).toHaveAttribute('data-view', view);

  // The zoom readout rounds the zoom while the canvas renders.
  await page.evaluate(
    (percent) => {
      const round = Math.round;
      Math.round = (value: number) => {
        if ((window as Faults).__broken && Math.abs(value - percent) < 1e-6)
          throw new Error('forced canvas');
        return round(value);
      };
    },
    Number(view.split(' ')[0]) * 100,
  );
  await broken(page, true);
  // A change that renders the canvas again, at the same zoom.
  await page.getByRole('button', { name: 'No mirror', exact: true }).click();
  await expect(canvas(page)).toHaveCount(0);
  await expect(page.getByRole('group', { name: 'Mirror' })).toBeVisible();
  await expect(page.locator('.crash-host')).toHaveCount(0);
  await broken(page, false);
  await expect(canvas(page)).toHaveCount(1, { timeout: 60000 });
  await expect(box).toHaveAttribute('data-view', view);
  expect(await partsJson(page)).toBe(start);
});

/**
 * From now on the page notes when the first of these boxes shows its loader. It is there only for the
 * few seconds of the maker's tries, which a slow machine can miss between two looks from outside. Only
 * the first box: one out of view asks for no picture and keeps its loader.
 */
async function noteFirstLoader(page: Page, boxes: string) {
  const seen = await page.evaluateHandle((boxes) => {
    const note = { shown: false };
    new MutationObserver(() => {
      if (document.querySelector(boxes)?.querySelector('.tank-loader')) note.shown = true;
    }).observe(document.body, { childList: true, subtree: true });
    return note;
  }, boxes);
  return () => seen.evaluate((note) => note.shown);
}

test('a picture maker that never starts leaves cards and parts by name, and heals', async ({
  page,
}) => {
  const errors = watchForPageErrors(page);
  await useRealPictures(page);
  await useRealRenderer(page);
  await watchContexts(page);
  // While broken, no canvas off the page gets a GL context: the maker's, the game's is there.
  await page.addInitScript(() => {
    const get = HTMLCanvasElement.prototype.getContext as (...a: unknown[]) => unknown;
    HTMLCanvasElement.prototype.getContext = function (
      this: HTMLCanvasElement,
      ...args: unknown[]
    ) {
      if ((window as Faults).__broken && !this.isConnected && String(args[0]).startsWith('webgl'))
        return null;
      return get.apply(this, args);
    } as HTMLCanvasElement['getContext'];
  });
  // A player with one upgrade behind him: only then can the tank be edited in a run.
  await page.addInitScript(
    (stored) => {
      // Once: a later document keeps what the run saved.
      if (!localStorage.getItem('soaptank.profile.v1'))
        localStorage.setItem('soaptank.profile.v1', stored);
    },
    JSON.stringify({
      version: PROFILE_VERSION,
      creatorHelpSeen: true,
      tankViewerHelpSeen: true,
      secondaryHelpSeen: true,
      settings: DEFAULT_SETTINGS,
      achievements: [],
      progression: [starter, starter],
    }),
  );
  await page.goto('/');
  await passStartScreen(page);
  await waitForMainMenu(page);
  // A run with the profile's history.
  await page.getByRole('button', { name: 'Enemy sources', exact: true }).click();
  await page.getByRole('checkbox', { name: 'Use saved avatars from previous game' }).check();
  await page
    .getByRole('dialog', { name: 'Enemy sources' })
    .getByRole('button', { name: 'PLAY', exact: true })
    .click();
  await expect(page.locator('.game-canvas canvas')).toBeVisible({ timeout: 90000 });
  await page.locator('.game-canvas').focus();
  await visitAdjacentFieldAndReturn(page);
  // The maker the menu's picture was drawn with lives 10 s more: broken before that, it would
  // still draw the cards.
  await expect
    .poll(
      () =>
        page.evaluate(
          () =>
            (window as unknown as { __seen: { contexts: WebGL2RenderingContext[] } }).__seen.contexts
              .filter((gl) => {
                const sheet = gl.canvas as HTMLCanvasElement;
                return (
                  !gl.isContextLost() &&
                  !sheet.isConnected &&
                  sheet.width > 0 &&
                  sheet.dataset.kitSheet === undefined
                );
              }).length,
        ),
      { timeout: 30000 },
    )
    .toBe(0);
  await broken(page, true);

  const edit = page.getByRole('button', { name: 'Edit your tank', exact: true }),
    menu = page.getByRole('dialog', { name: 'Upgrade your tank', exact: true }),
    card = menu.locator('.upgrade-row').first();
  const openList = async () => {
    await edit.click();
    const head = menu.locator('.upgrade-group-head').first();
    await expect(head).toBeVisible();
    if ((await head.getAttribute('aria-expanded')) === 'false') await head.click();
  };
  const cardLoaderShown = await noteFirstLoader(page, '.upgrade-row');
  await openList();
  await expect.poll(cardLoaderShown, { timeout: 60000 }).toBe(true);
  await expect(card.locator('.tank-loader')).toHaveCount(0, { timeout: 60000 });
  await expect(card.locator('canvas.tank-preview')).toHaveAttribute('data-picture', 'loading');
  // The card is picked by its name, and the run goes on.
  await card.getByRole('button', { name: /^Choose / }).click();
  // (It closes over a number of frames, which a slow machine draws slowly.)
  await expect(menu).toHaveCount(0, { timeout: 60000 });
  await visitAdjacentFieldAndReturn(page);

  // The list's tries are over before the editor opens: only then does the editor get tries of its
  // own, and with them a loader. With the last try still to fail it may go to the names at once.
  const cardLoaderAgain = await noteFirstLoader(page, '.upgrade-row');
  await openList();
  await expect.poll(cardLoaderAgain, { timeout: 60000 }).toBe(true);
  await expect(card.locator('.tank-loader')).toHaveCount(0, { timeout: 60000 });
  const tileLoaderShown = await noteFirstLoader(page, '.editor-cards .editor-card');
  await menu.getByRole('button', { name: 'Edit Your Current Tank', exact: true }).click();
  const tile = page.locator('.editor-cards .editor-card').first();
  await expect.poll(tileLoaderShown, { timeout: 60000 }).toBe(true);
  await expect(tile.locator('.tank-loader')).toHaveCount(0, { timeout: 60000 });
  await expect(tile.locator('.editor-card-name')).toBeVisible();
  await expect(page.locator('.editor-canvas .tank-loader')).toHaveCount(0);
  await expect(page.locator('.crash-host')).toHaveCount(0);

  // Healed, and the screen with pictures is opened again.
  await broken(page, false);
  await renameTank(page, 'Kept without pictures');
  await page.getByLabel('Editor tools').getByRole('button', { name: /^Save/ }).click();
  await expect(page.getByLabel('Tank health')).toContainText('Kept without pictures');
  await openList();
  await expect(card.locator('canvas.tank-preview')).toHaveAttribute('data-picture', 'ready', {
    timeout: 90000,
  });
  await expectFewContexts(page);
  expect(errors).toEqual([]);
});

test('a part icon that cannot be copied ends with its name alone, and is tried again in view', async ({
  page,
}) => {
  const errors = watchForPageErrors(page);
  await useRealPictures(page);
  // Broken from the start: the first copy, when the picture arrives, is one that fails.
  await page.addInitScript(() => {
    (window as Faults).__broken = true;
    const draw = CanvasRenderingContext2D.prototype.drawImage as (...a: unknown[]) => void;
    CanvasRenderingContext2D.prototype.drawImage = function (
      this: CanvasRenderingContext2D,
      ...args: unknown[]
    ) {
      if ((window as Faults).__broken && this.canvas.classList.contains('editor-part-icon'))
        throw new Error('forced icon');
      draw.apply(this, args);
    };
  });
  await page.goto('/editor');
  await passStartScreen(page);
  const list = page.locator('.editor-cards'),
    card = list.locator('.editor-card').first(),
    icon = card.locator('canvas.editor-part-icon');
  await expect(card.locator('.tank-loader')).toBeAttached({ timeout: 60000 });
  await expect(card.locator('.tank-loader')).toHaveCount(0, { timeout: 60000 });
  await expect(card.locator('.editor-card-name')).toBeVisible();
  await page.waitForTimeout(2000);
  await expect(card.locator('.tank-loader')).toHaveCount(0);
  await expect(page.locator('.crash-host')).toHaveCount(0);

  await broken(page, false);
  // Out of the list's view and back.
  await list.evaluate((node) => (node.scrollTop = node.scrollHeight));
  await page.waitForTimeout(500);
  await list.evaluate((node) => (node.scrollTop = 0));
  await expect(icon).toHaveAttribute('data-picture', 'ready', { timeout: 60000 });
  expect(errors).toEqual([]);
});
