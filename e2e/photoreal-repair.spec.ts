import { expect, test, type Page } from '@playwright/test';
import { passStartScreen } from './helpers/start-screen';
import { expectFewContexts } from './helpers/contexts';
import { gamePicture } from './helpers/game-picture';
import { watchForPageErrors } from './helpers/journey/app';
import { waitForMainMenu } from './helpers/main-menu';
import { enterRunFromLanding, useRealPictures, useRealRenderer } from './helpers/photoreal';
import { withWorld } from './helpers/wide-window';

test.beforeEach(({ page }) => useRealRenderer(page));

// The silent repair (decision 281): the picture freezes, the run stands still, then both go on.

const GAME = '.game-canvas canvas:not(.frozen-picture)';

interface Seen {
  /** All graphics contexts of the page, and those of canvases that were the game's. */
  contexts: WebGLRenderingContext[];
  game: Set<WebGLRenderingContext>;
  mostAlive: number;
  mostGameAlive: number;
  /** The most alive at any call for a context while the run was held. */
  mostHeld: number;
  /** The run's numbers when the frozen copy came, and when it went again. */
  holds: { at: Numbers; released: Numbers | null }[];
  copyMs: string[];
  world?: unknown;
  extension?: WEBGL_lose_context | null;
  visibility?: DocumentVisibilityState;
}
interface Numbers {
  frames: number;
  kills: number;
  growth: number;
  level: number;
}
type Probe = typeof window & { __repair: Seen };

async function watch(page: Page) {
  await page.addInitScript(() => {
    const seen: Seen = {
      contexts: [],
      game: new Set(),
      mostAlive: 0,
      mostGameAlive: 0,
      mostHeld: 0,
      holds: [],
      copyMs: [],
    };
    (window as unknown as Probe).__repair = seen;
    // A canvas of no size is Pixi asking the GPU its limits: it never draws.
    const alive = (gl: WebGLRenderingContext) =>
      !gl.isContextLost() && (gl.canvas as HTMLCanvasElement).width > 0;
    const count = () => {
      for (const gl of seen.contexts)
        if ((gl.canvas as HTMLCanvasElement).parentElement?.matches('.game-canvas'))
          seen.game.add(gl);
      // (The UI kit's own is counted by `helpers/contexts.ts`.)
      const others = seen.contexts.filter(
        (gl) => alive(gl) && (gl.canvas as HTMLCanvasElement).dataset.kitSheet === undefined,
      );
      seen.mostAlive = Math.max(seen.mostAlive, others.length);
      seen.mostGameAlive = Math.max(seen.mostGameAlive, [...seen.game].filter(alive).length);
    };
    const get = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (
      this: HTMLCanvasElement,
      ...args: unknown[]
    ) {
      const context = Reflect.apply(get, this, args);
      if (String(args[0]).startsWith('webgl') && context && !seen.contexts.includes(context)) {
        count();
        seen.contexts.push(context);
      }
      // Also between two frames, where a third one could come and go.
      if (seen.holds.at(-1)?.released === null)
        seen.mostHeld = Math.max(seen.mostHeld, seen.contexts.filter(alive).length);
      return context;
    } as typeof get;
    const frame = () => {
      count();
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => seen.visibility ?? 'visible',
    });
  });
}

/** Records each hold: the run's numbers when the frozen copy came and when it went. */
async function watchHolds(page: Page) {
  await withWorld(page, (world) => {
    const seen = (window as unknown as Probe).__repair;
    seen.world = world;
    const numbers = () => ({
      frames: world.stats.frames,
      kills: world.stats.kills,
      growth: world.growth,
      level: world.progression.level,
    });
    new MutationObserver(() => {
      const still = document.querySelector<HTMLCanvasElement>('.frozen-picture'),
        open = seen.holds.at(-1)?.released === null;
      if (still && !open) {
        seen.holds.push({ at: numbers(), released: null });
        seen.copyMs.push(still.dataset.copyMs!);
      } else if (!still && open) seen.holds.at(-1)!.released = numbers();
    }).observe(document.querySelector('.game-canvas')!, { childList: true });
  });
}

const frames = (page: Page) => withWorld(page, (world) => world.stats.frames as number);
const playsOn = async (page: Page) => {
  const now = await frames(page);
  await expect.poll(() => frames(page), { timeout: 60000 }).toBeGreaterThan(now + 5);
};

/** Takes the game canvas's context away and marks that canvas. */
const lose = (page: Page) =>
  page.evaluate((selector) => {
    const canvas = document.querySelector<HTMLCanvasElement>(selector)!;
    canvas.dataset.lost = 'yes';
    const seen = (window as unknown as Probe).__repair;
    seen.extension = canvas.getContext('webgl2')!.getExtension('WEBGL_lose_context');
    seen.extension!.loseContext();
  }, GAME);
const restore = (page: Page) =>
  page.evaluate(() => (window as unknown as Probe).__repair.extension!.restoreContext());

/** Waits for hold number `count` to be over; the run stood still through it. */
async function repaired(page: Page, count: number) {
  await page.waitForFunction(
    (count) => (window as unknown as Probe).__repair.holds[count - 1]?.released,
    count,
    { timeout: 90000 },
  );
  const hold = await page.evaluate(
    (at) => (window as unknown as Probe).__repair.holds[at]!,
    count - 1,
  );
  expect(hold.released, 'nothing moved or was counted while held').toEqual(hold.at);
  await expect(page.locator('.frozen-picture')).toHaveCount(0);
  expect(
    await withWorld(page, (world) => world === (window as unknown as Probe).__repair.world),
    'the same run',
  ).toBe(true);
}

const newCanvas = (page: Page) =>
  expect(page.locator(GAME), 'a new canvas').not.toHaveAttribute('data-lost', 'yes');

const seen = (page: Page) =>
  page.evaluate(() => {
    const { mostAlive, mostGameAlive, copyMs } = (window as unknown as Probe).__repair;
    return { mostAlive, mostGameAlive, copyMs };
  });

function watchErrors(page: Page) {
  const errors = watchForPageErrors(page);
  page.on('console', (message) => {
    const text = message.text();
    // A renderer taken down on a lost context asks to release it once more: said, and harmless.
    if (/loseContext: context already lost/.test(text)) return;
    if (message.type() === 'error' || /INVALID_|does not belong/.test(text)) errors.push(text);
  });
  return errors;
}

async function start(page: Page) {
  await watch(page);
  await page.setViewportSize({ width: 600, height: 400 });
  await enterRunFromLanding(page, '/');
  await expect
    .poll(() => page.evaluate(() => window.__soaptankPhotoreal), { timeout: 30000 })
    .toBe(true);
  // The flash that opens a run fades.
  await page.waitForTimeout(3500);
}

/** Moves the pointer beside the tank and waits until the tank has turned to it. */
async function aims(page: Page) {
  const box = (await page.locator(GAME).boundingBox())!;
  for (const [dx, dy, angle] of [
    [0, -120, -90],
    [150, 0, 0],
  ] as const) {
    await page.mouse.move(box.x + box.width / 2 + dx, box.y + box.height / 2 + dy);
    await expect
      .poll(
        () =>
          withWorld(
            page,
            (world, angle) => Math.abs(((world.player.rotation - angle + 540) % 360) - 180),
            angle,
          ),
        { timeout: 30000 },
      )
      .toBeLessThan(8);
  }
}

test('a lost context is repaired silently: restored, or with a new canvas', async ({ page }) => {
  test.setTimeout(240000);
  const errors = watchErrors(page);
  await start(page);
  await watchHolds(page);

  // Restored within a second: the same canvas.
  await lose(page);
  await expect(page.locator('.frozen-picture')).toHaveCount(1);
  const held = await frames(page);
  const background = () =>
    page
      .locator('.main-background canvas')
      .evaluate((node) => (node as HTMLCanvasElement).toDataURL());
  const still = await background();
  await page.waitForTimeout(700);
  expect(await frames(page), 'the world stands still').toBe(held);
  expect((await background()) === still, 'and its background').toBe(true);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('alert').filter({ hasText: /./ })).toHaveCount(0);
  await restore(page);
  await repaired(page, 1);
  await expect(page.locator(GAME)).toHaveAttribute('data-lost', 'yes');
  await playsOn(page);

  // Never restored: after 3 s a new renderer on a new canvas, and the old context stays gone.
  await lose(page);
  await repaired(page, 2);
  await newCanvas(page);
  await playsOn(page);
  // All that held the old renderer follows the new one: the pointer, the window, the pause.
  await aims(page);
  await page.setViewportSize({ width: 760, height: 480 });
  await expect
    .poll(async () => (await page.locator(GAME).boundingBox())!.width)
    .toBeGreaterThanOrEqual(760);
  await expect
    .poll(() => page.locator(GAME).evaluate((node) => (node as HTMLCanvasElement).width))
    .toBeGreaterThanOrEqual(760);
  await playsOn(page);
  await aims(page);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: 'Paused', exact: true })).toBeVisible();
  await page.waitForTimeout(500);
  expect((await gamePicture(page)).length).toBeGreaterThan(20000);

  const { mostGameAlive, copyMs } = await seen(page);
  console.log(`frozen copy cost (ms): ${copyMs.join(', ')}`);
  expect(mostGameAlive, 'one game context at a time').toBe(1);
  expect(errors).toEqual([]);
});

test('again and again: with the upgrade menu, in a hidden page and after failed draws', async ({
  page,
}) => {
  test.setTimeout(300000);
  const errors = watchErrors(page);
  await useRealPictures(page);
  await start(page);
  await watchHolds(page);

  // As the menu opens, so that its cards are still asking the picture maker.
  await withWorld(page, (world) => {
    world.growth = world.growthLength;
  });
  const menu = page.getByRole('dialog', { name: 'Upgrade your tank', exact: true });
  await expect(menu).toBeVisible({ timeout: 60000 });
  await lose(page);
  await repaired(page, 1);
  await newCanvas(page);
  await expect(menu).toBeVisible();
  for (const card of await menu.locator('.upgrade-pick canvas.tank-preview').all()) {
    // A card asks for its picture when it is in view.
    await card.scrollIntoViewIfNeeded();
    await expect(card).toHaveAttribute('data-picture', 'ready', { timeout: 90000 });
  }
  await expectFewContexts(page);
  await menu.locator('.upgrade-pick').first().click();
  await expect(menu).toBeHidden({ timeout: 60000 });
  await playsOn(page);

  // A hidden page: held, and nothing is tried until it is shown again.
  const show = (state: DocumentVisibilityState) =>
    page.evaluate((state) => {
      (window as unknown as Probe).__repair.visibility = state;
      document.dispatchEvent(new Event('visibilitychange'));
    }, state);
  await show('hidden');
  await lose(page);
  await page.waitForTimeout(5000);
  await expect(page.locator(GAME)).toHaveAttribute('data-lost', 'yes');
  await show('visible');
  await repaired(page, 2);
  await newCanvas(page);
  await playsOn(page);

  // Three draws in a row that throw: the game goes on with its picture, not in another look.
  await page.evaluate((selector) => {
    const gl = document.querySelector<HTMLCanvasElement>(selector)!.getContext('webgl2')!;
    let left = 3;
    for (const name of ['drawElements', 'drawArrays', 'drawElementsInstanced'] as const) {
      const real = (gl[name] as (...args: unknown[]) => void).bind(gl);
      Object.assign(gl, {
        [name]: (...args: unknown[]) => {
          if (left > 0 && left--) throw new Error('forced draw failure');
          real(...args);
        },
      });
    }
  }, GAME);
  await repaired(page, 3);
  await playsOn(page);
  expect(await page.evaluate(() => window.__soaptankPhotoreal)).toBe(true);
  expect((await seen(page)).mostGameAlive, 'one game context at a time').toBe(1);
  expect(errors).toEqual([]);
});

test('a picture maker still loading when the game is built anew gives no context beside it', async ({
  page,
}) => {
  test.setTimeout(240000);
  const errors = watchErrors(page);
  await useRealPictures(page);
  // Holds back the atlas of the first load asked for once `__atlas` says so (`loadFilmAtlas`).
  await page.addInitScript(() => {
    const state = window as unknown as { __atlas?: string; __release: () => void };
    const gate = new Promise<void>((resolve) => (state.__release = resolve));
    const all = Promise.allSettled.bind(Promise);
    Promise.allSettled = (async (list: Iterable<unknown>) => {
      const results = await all(list);
      const frames = (results[1] as { value?: { frames?: unknown } } | undefined)?.value?.frames;
      if (frames && state.__atlas === 'next') {
        state.__atlas = 'held';
        await gate;
      }
      return results;
    }) as typeof Promise.allSettled;
  });
  await start(page);
  await watchHolds(page);
  // The menu's picture maker goes 10 s after its last use.
  await page.waitForTimeout(11000);
  await page.evaluate(() => ((window as unknown as { __atlas: string }).__atlas = 'next'));
  await withWorld(page, (world) => {
    world.growth = world.growthLength;
  });
  const menu = page.getByRole('dialog', { name: 'Upgrade your tank', exact: true });
  await expect(menu).toBeVisible({ timeout: 60000 });
  await page.waitForFunction(() => (window as unknown as { __atlas: string }).__atlas === 'held');
  await lose(page);
  await repaired(page, 1);
  await newCanvas(page);
  await page.evaluate(() => (window as unknown as { __release: () => void }).__release());
  for (const card of await menu.locator('.upgrade-pick canvas.tank-preview').all()) {
    await card.scrollIntoViewIfNeeded();
    await expect(card).toHaveAttribute('data-picture', 'ready', { timeout: 90000 });
  }
  const { mostHeld } = await page.evaluate(() => (window as unknown as Probe).__repair);
  expect(mostHeld, 'during step B only the new game context').toBe(1);
  await expectFewContexts(page);
  expect(errors).toEqual([]);
});

test('the pad pauses and resumes during a hold', async ({ page }) => {
  test.setTimeout(240000);
  const errors = watchErrors(page);
  // A pad with the standard mapping, which a headless browser does not have.
  await page.addInitScript(() => {
    const buttons = Array.from({ length: 17 }, () => ({ pressed: false }));
    const pad = { index: 0, connected: true, mapping: 'standard', axes: [0, 0, 0, 0], buttons };
    Object.assign(window, { __buttons: buttons });
    navigator.getGamepads = () => [pad as unknown as Gamepad];
  });
  /** Start, held for a few steps and let go. */
  const press = async () => {
    for (const pressed of [true, false]) {
      await page.evaluate((pressed) => {
        (window as unknown as { __buttons: { pressed: boolean }[] }).__buttons[9]!.pressed =
          pressed;
      }, pressed);
      await page.waitForTimeout(500);
    }
  };
  await start(page);
  await watchHolds(page);
  await playsOn(page);
  // Hidden, so that no try ends the hold in the middle of this.
  await page.evaluate(() => {
    (window as unknown as Probe).__repair.visibility = 'hidden';
    document.dispatchEvent(new Event('visibilitychange'));
  });
  const menu = page.getByRole('dialog', { name: 'Paused', exact: true });
  await lose(page);
  await expect(page.locator('.frozen-picture')).toHaveCount(1);
  await press();
  await expect(menu).toBeVisible({ timeout: 30000 });
  await press();
  await expect(menu).toBeHidden({ timeout: 30000 });
  await expect(page.locator('.frozen-picture')).toHaveCount(1);
  expect(errors).toEqual([]);
});

test('the run is saved as the hold begins, and Continue goes on from there', async ({ page }) => {
  test.setTimeout(240000);
  const errors = watchErrors(page);
  await start(page);
  await watchHolds(page);
  await playsOn(page);
  await lose(page);
  await expect(page.locator('.frozen-picture')).toHaveCount(1);
  const held = await frames(page);
  /** The frames of the stored checkpoint of slot 1. */
  const stored = () =>
    page.evaluate(async () => {
      const database = await new Promise<IDBDatabase>((resolve) => {
        const open = indexedDB.open('soaptank.runs');
        open.onsuccess = () => resolve(open.result);
      });
      const text = await new Promise<string | undefined>((resolve) => {
        const get = database.transaction('runs').objectStore('runs').get('1.current');
        get.onsuccess = () => resolve(get.result);
      });
      database.close();
      return text === undefined ? null : JSON.parse(text).checkpoint.stats.frames;
    });
  await expect.poll(stored, { message: 'saved at once' }).toBe(held);

  await page.reload();
  await passStartScreen(page);
  await waitForMainMenu(page);
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await expect(page.locator(GAME)).toBeVisible({ timeout: 30000 });
  await expect(page.getByLabel('Tank health')).toBeAttached();
  expect(await frames(page)).toBeGreaterThanOrEqual(held);
  await playsOn(page);
  expect(errors).toEqual([]);
});
