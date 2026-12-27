import { expect, test, type Page } from '@playwright/test';
import { builtInTanks } from './helpers/built-in-tanks';
import { contextsAtRest, expectFewContexts } from './helpers/contexts';
import { expectMyTankLaidOut, myTank } from './helpers/my-tank';
import { enterRunFromLanding, useRealPictures, useRealRenderer } from './helpers/photoreal';
import { withWorld } from './helpers/wide-window';

test.beforeEach(({ page }) => useRealRenderer(page));

// The tank information portrait in the photoreal film (step 8): a live picture of the tank in the
// shared picture maker, over a paused photoreal run.

type Contexts = { contexts: WebGL2RenderingContext[]; mostAlive: number; loaderSeen: number };

/** Keeps every GL context made and notes, at each animation frame, how many of them live. */
async function watchContexts(page: Page) {
  await page.addInitScript(() => {
    const seen: Contexts = { contexts: [], mostAlive: 0, loaderSeen: 0 };
    (window as unknown as { __seen: Contexts }).__seen = seen;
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
      if (document.querySelector('.tank-portrait .tank-loader')) seen.loaderSeen++;
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  });
}

const seen = (page: Page, key: 'loaderSeen') =>
  page.evaluate((key) => (window as unknown as { __seen: Contexts }).__seen[key], key);

/** A paused photoreal run with the tank information open and its portrait drawn. */
async function openPortrait(page: Page) {
  await useRealPictures(page);
  await watchContexts(page);
  await page.setViewportSize({ width: 600, height: 400 });
  await enterRunFromLanding(page, '/');
  await expect
    .poll(() => page.evaluate(() => window.__soaptankPhotoreal), { timeout: 30000 })
    .toBe(true);
  // The Basic tank has nothing to lose: take the first upgrade, a tank with body parts.
  await withWorld(page, (world) => {
    world.growth = world.growthLength;
  });
  const menu = page.getByRole('dialog', { name: 'Upgrade your tank', exact: true });
  await expect(menu).toBeVisible({ timeout: 60000 });
  await menu.locator('.upgrade-pick').first().click();
  await expect(menu).toBeHidden({ timeout: 60000 });
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: 'Paused', exact: true })).toBeVisible({
    timeout: 30000,
  });
  await page.getByRole('button', { name: 'My tank', exact: true }).click();
  const portrait = page.locator('.tank-portrait canvas');
  await expect(portrait).toHaveAttribute('data-picture', 'ready', { timeout: 90000 });
  return portrait;
}

/** How many pixels of the portrait are more than `alpha` opaque. */
const painted = (page: Page, alpha = 32) =>
  page.locator('.tank-portrait canvas').evaluate((node, alpha) => {
    const canvas = node as HTMLCanvasElement;
    const { data } = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height);
    let count = 0;
    for (let i = 3; i < data.length; i += 4) if (data[i]! > alpha) count++;
    return count;
  }, alpha);

/**
 * Takes the tank's body parts away, as a degraded tank has them (`hiddenParts`), so only its guns
 * are left. Set by hand: a hit takes only life from the player's own tank, never a part. All of
 * them: the painted pixels move by about a tenth on their own, and half of the parts can be small
 * bubbles that cover less than that.
 */
const hurt = (page: Page) =>
  withWorld(page, (world) => {
    for (const part of world.player.design.parts)
      if (part.type < 2000) world.player.hiddenParts.add(part.key);
  });

/** Gives the parts back. */
const heal = (page: Page) =>
  withWorld(page, (world) => {
    world.player.hiddenParts.clear();
  });

/** Keeps the portrait's shape as it is now, under `name`. */
const keepShape = (page: Page, name: string) =>
  page.locator('.tank-portrait canvas').evaluate((node, name) => {
    const canvas = node as HTMLCanvasElement,
      shapes = ((window as unknown as { __shapes?: Record<string, Uint8ClampedArray> }).__shapes ??=
        {});
    shapes[name] = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data;
  }, name);

/** How much of the portrait's shape is that of the kept one: 1 is the same, 0 nothing (or bare). */
const likeShape = (page: Page, name: string) =>
  page.locator('.tank-portrait canvas').evaluate((node, name) => {
    const canvas = node as HTMLCanvasElement,
      kept = (window as unknown as { __shapes: Record<string, Uint8ClampedArray> }).__shapes[name]!,
      { data } = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height);
    if (data.length !== kept.length) return 0;
    let both = 0,
      either = 0;
    for (let i = 3; i < data.length; i += 4) {
      const now = data[i]! > 32,
        then = kept[i]! > 32;
      if (now && then) both++;
      if (now || then) either++;
    }
    return either ? both / either : 0;
  }, name);

/** Counts from now on the animation frames that show a bare portrait; answers with how to read it. */
async function watchBare(page: Page) {
  await page.evaluate(() => {
    const canvas = document.querySelector<HTMLCanvasElement>('.tank-portrait canvas')!,
      kept = { bare: 0 };
    (window as unknown as { __kept: typeof kept }).__kept = kept;
    const copy = document.createElement('canvas'),
      ctx = copy.getContext('2d', { willReadFrequently: true })!;
    const frame = () => {
      copy.width = canvas.width;
      copy.height = canvas.height;
      ctx.drawImage(canvas, 0, 0);
      if (
        !ctx.getImageData(0, 0, copy.width, copy.height).data.some((v, i) => i % 4 === 3 && v > 32)
      )
        kept.bare++;
      requestAnimationFrame(frame);
    };
    frame();
  });
  return () => page.evaluate(() => (window as unknown as { __kept: { bare: number } }).__kept.bare);
}

/** The painted part of the portrait, as shares of its canvas from the left and the top. */
const spread = (page: Page) =>
  page.locator('.tank-portrait canvas').evaluate((node) => {
    const { width, height } = node as HTMLCanvasElement,
      { data } = (node as HTMLCanvasElement).getContext('2d')!.getImageData(0, 0, width, height);
    let left = 1,
      right = 0,
      top = 1,
      bottom = 0;
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++)
        if (data[(y * width + x) * 4 + 3]! > 24) {
          left = Math.min(left, x / width);
          right = Math.max(right, (x + 1) / width);
          top = Math.min(top, y / height);
          bottom = Math.max(bottom, (y + 1) / height);
        }
    return { left, right, top, bottom };
  });

test('the largest tanks are whole, in any window', async ({ page }) => {
  test.setTimeout(240000);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await openPortrait(page);
  for (const name of ['Kraken', 'Trident']) {
    await page.keyboard.press('KeyP');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    // As an edit installs it, but for the tier the run has come to.
    await withWorld(
      page,
      (world, design) => {
        const { level } = world.progression;
        world.progression.level = 30;
        world.editPlayer(design);
        world.progression.level = level;
      },
      builtInTanks.avatar_defaults.find((tank) => tank.name === name),
    );
    const help = page.getByRole('button', { name: 'Close secondary weapon help' });
    await expect(help.or(page.locator('.game-canvas'))).not.toHaveCount(0);
    await page.waitForTimeout(500);
    if (await help.count()) await help.click();
    await expect(help).toHaveCount(0);
    await page.keyboard.press('KeyP');
    await page.getByRole('button', { name: 'My tank', exact: true }).click();
    await expect(myTank(page).getByRole('heading', { level: 3 })).toHaveText(name);
    await expect(page.locator('.tank-portrait canvas')).toHaveAttribute('data-picture', 'ready', {
      timeout: 90000,
    });
    for (const [width, height] of [
      [390, 844],
      [844, 390],
      [667, 375],
      [744, 1100],
      [1280, 800],
    ]) {
      await page.setViewportSize({ width: width!, height: height! });
      await expectMyTankLaidOut(page, `${name} ${width}x${height}`);
      const large = async () => {
        const { left, right, top, bottom } = await spread(page);
        const whole = left > 0 && right < 1 && top > 0 && bottom < 1;
        return whole ? Math.max(right - left, bottom - top) : 0;
      };
      // Nothing at an edge, and it fills the room in one direction.
      await expect
        .poll(large, { timeout: 30000, message: `${name} ${width}x${height}` })
        .toBeGreaterThan(0.75);
    }
  }
  expect(errors).toEqual([]);
});

test('the portrait shows the damaged tank, with no third context', async ({ page }) => {
  test.setTimeout(240000);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await openPortrait(page);
  await expect(page.locator('.tank-portrait .tank-loader')).toHaveCount(0);
  const whole = await painted(page);
  expect(whole).toBeGreaterThan(100);
  await hurt(page);
  await expect.poll(() => painted(page), { timeout: 30000 }).toBeLessThan(whole * 0.9);
  await expectFewContexts(page);
  expect(errors).toEqual([]);
});

test('a shielded tank shows its shield round it, with no third context', async ({ page }) => {
  test.setTimeout(240000);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await openPortrait(page);
  // A low bar, so the dome's faint body counts (its alpha is about 18 of 255).
  const unshielded = await painted(page, 8);
  // Set by hand, as the run attaches a shield's film to a tank.
  await withWorld(page, (world) => {
    world.player.displayChildren.push('shield-film');
  });
  // The dome's faint body covers far more than the tank's own bubbles and rim.
  await expect.poll(() => painted(page, 8), { timeout: 30000 }).toBeGreaterThan(unshielded * 1.1);
  await withWorld(page, (world) => {
    world.player.displayChildren.pop();
  });
  await expect.poll(() => painted(page, 8), { timeout: 30000 }).toBeLessThan(unshielded * 1.05);
  await expectFewContexts(page);
  expect(errors).toEqual([]);
});

test('hidden and shown again, the portrait keeps its picture until the new one is painted', async ({
  page,
}) => {
  test.setTimeout(240000);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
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
  await openPortrait(page);
  const whole = await painted(page);
  const loaders = await seen(page, 'loaderSeen');
  const setHidden = (on: boolean) =>
    page.evaluate(
      (on) => (window as unknown as { __setHidden: (on: boolean) => void }).__setHidden(on),
      on,
    );
  await setHidden(true);
  await page.waitForTimeout(500);
  // The tank changes while the page is hidden.
  await hurt(page);
  const bareFrames = await watchBare(page);
  await setHidden(false);
  await expect.poll(() => painted(page), { timeout: 90000 }).toBeLessThan(whole * 0.9);
  expect(await bareFrames()).toBe(0);
  expect(await seen(page, 'loaderSeen')).toBe(loaders);
  expect(errors).toEqual([]);
});

test('a lost picture context keeps the last picture until the new one, the game keeps its own', async ({
  page,
}) => {
  test.setTimeout(240000);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const portrait = await openPortrait(page);
  const before = await seen(page, 'loaderSeen'),
    whole = await painted(page);
  // What the damaged tank looks like, from the maker that works; then the whole tank again.
  await hurt(page);
  await expect.poll(() => painted(page), { timeout: 30000 }).toBeLessThan(whole * 0.9);
  expect(await painted(page)).toBeGreaterThan(20);
  await keepShape(page, 'damaged');
  await heal(page);
  await expect.poll(() => painted(page), { timeout: 30000 }).toBeGreaterThan(whole * 0.9);
  // Measured, as the tank moves a little by itself: the whole one is at most 0.41 like the damaged
  // one, the damaged one at least 0.79 like itself.
  expect(await likeShape(page, 'damaged')).toBeLessThan(0.55);
  const bareFrames = await watchBare(page);
  await contextsAtRest(page);
  // In one task: the maker's context goes and the tank changes.
  const lost = await page.evaluate(() => {
    const { contexts } = (window as unknown as { __seen: Contexts }).__seen;
    const makers = contexts.filter((gl) => {
      const canvas = gl.canvas as HTMLCanvasElement;
      return !gl.isContextLost() && !canvas.isConnected && canvas.width > 0;
    });
    for (const gl of makers) gl.getExtension('WEBGL_lose_context')!.loseContext();
    return makers.length;
  });
  expect(lost).toBe(1);
  await hurt(page);
  // Never a loader, never a bare canvas: the old picture, then the damaged tank itself.
  await expect.poll(() => likeShape(page, 'damaged'), { timeout: 90000 }).toBeGreaterThan(0.65);
  await expect(portrait).toHaveAttribute('data-picture', 'ready', { timeout: 90000 });
  expect(await bareFrames()).toBe(0);
  expect(await seen(page, 'loaderSeen')).toBe(before);
  await expectFewContexts(page);
  expect(await page.evaluate(() => window.__soaptankPhotoreal)).toBe(true);
  expect(
    await page
      .locator('.game-canvas canvas')
      .evaluate((node) => (node as HTMLCanvasElement).getContext('webgl2')!.isContextLost()),
  ).toBe(false);
  expect(errors).toEqual([]);
});

test('a portrait canvas that cannot be drawn for ever stays in its box, and heals', async ({
  page,
}) => {
  test.setTimeout(240000);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const portrait = await openPortrait(page);
  await withWorld(page, (world) => {
    const seen = window as typeof window & { __broken?: boolean };
    const fail = (canvas: unknown) => {
      if (seen.__broken && (canvas as HTMLCanvasElement).closest?.('.tank-portrait'))
        throw new Error('forced portrait');
    };
    const player = world.player as { uid: number };
    const uid = player.uid;
    let reads = 0;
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
        // (The first clear is the one that throws into the portrait's own catch.)
        if (name === 'clearRect' && seen.__broken && this.canvas.closest?.('.tank-portrait'))
          Object.defineProperty(player, 'uid', { configurable: true, writable: true, value: uid });
        fail(this.canvas);
        draw.apply(this, args);
      };
    }
    // Another tank at each read, so that the next paint clears the canvas first.
    Object.defineProperty(player, 'uid', { configurable: true, get: () => uid + ++reads });
    seen.__broken = true;
  });
  await expect(portrait).toHaveAttribute('data-picture', 'loading', { timeout: 30000 });
  await page.waitForTimeout(3000);
  await expect(page.locator('.crash-host')).toHaveCount(0);
  await page.evaluate(() => ((window as typeof window & { __broken?: boolean }).__broken = false));
  await expect(portrait).toHaveAttribute('data-picture', 'ready', { timeout: 90000 });
  await expect.poll(() => painted(page), { timeout: 30000 }).toBeGreaterThan(100);
  expect(errors).toEqual([]);
});
