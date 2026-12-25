import { expect, test, type Page, type Request } from '@playwright/test';
import { readAttachments } from '../server/src/feedback-attachments';
import { waitForMainMenu } from './helpers/main-menu';
import { enterRunFromLanding, useRealRenderer } from './helpers/photoreal';
import { withWorld } from './helpers/wide-window';

test.beforeEach(({ page }) => useRealRenderer(page));

// The crash pop-up and its report (decisions 282 and 283). Every fault is forced from here: a method
// patched in the page, or the graphics context taken away.

const GAME = '.game-canvas canvas:not(.frozen-picture)';
const CRASHED = 'The game looks like it crashed';
const WORKS = 'The game works again';

type Probe = typeof window & {
  __crash: {
    noContext?: boolean;
    visibility?: DocumentVisibilityState;
    extension?: WEBGL_lose_context | null;
    renders: number;
    broken?: boolean;
  };
};

const FAKE_TURNSTILE = `window.turnstile = {
  render(container, options) {
    window.__crash.renders++;
    setTimeout(() => options.callback('test-token'), 0);
    return 'w1';
  },
  reset() {}, remove() {},
};`;

/** Starts a photoreal run with the report's services answered here; returns the sends. */
async function start(page: Page) {
  const sends: Request[] = [];
  await page.route('**/feedback-config', (route) =>
    route.fulfill({ json: { turnstileSiteKey: 'test-site-key' } }),
  );
  await page.route(/challenges\.cloudflare\.com\/turnstile\//, (route) =>
    route.fulfill({ contentType: 'application/javascript', body: FAKE_TURNSTILE }),
  );
  await page.route(/\/api\/feedback$/, (route) => {
    sends.push(route.request());
    return route.fulfill({
      status: 201,
      json: { issue: 7 },
      headers: { 'Access-Control-Allow-Origin': '*' },
    });
  });
  await page.addInitScript(() => {
    const seen: Probe['__crash'] = { renders: 0 };
    (window as unknown as Probe).__crash = seen;
    const get = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (
      this: HTMLCanvasElement,
      ...args: unknown[]
    ) {
      if (seen.noContext && String(args[0]).startsWith('webgl')) return null;
      return Reflect.apply(get, this, args);
    } as typeof get;
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => seen.visibility ?? 'visible',
    });
  });
  await page.setViewportSize({ width: 600, height: 400 });
  await enterRunFromLanding(page, '/');
  await running(page);
  return sends;
}

async function running(page: Page) {
  await expect
    .poll(() => page.evaluate(() => window.__soaptankPhotoreal), { timeout: 60000 })
    .toBe(true);
  // The flash that opens a run fades.
  await page.waitForTimeout(3000);
}

/** From the reloaded page: start screen, Play, menu, Continue. */
async function continueRun(page: Page) {
  await page.getByRole('button', { name: 'Play' }).click();
  await waitForMainMenu(page);
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await expect(page.getByLabel('Tank health')).toBeAttached({ timeout: 30000 });
  await expect(page.locator('.crash-host')).toHaveCount(0);
  await running(page);
}

const frames = (page: Page) => withWorld(page, (world) => world.stats.frames as number);
const playsOn = async (page: Page) => {
  const now = await frames(page);
  await expect.poll(() => frames(page), { timeout: 60000 }).toBeGreaterThan(now + 5);
};
const standsStill = async (page: Page) => {
  const now = await frames(page);
  await page.waitForTimeout(700);
  expect(await frames(page), 'the world stands still').toBe(now);
};

/** The frames of the stored checkpoint of slot 1. */
const stored = (page: Page) =>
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
    return text === undefined ? null : (JSON.parse(text).checkpoint.stats.frames as number);
  });
const leavePage = (page: Page) => page.evaluate(() => window.dispatchEvent(new Event('pagehide')));

const popup = (page: Page, name = CRASHED) => page.getByRole('dialog', { name, exact: true });
const form = (page: Page) => page.getByRole('dialog', { name: 'Feedback', exact: true });
const buttons = (page: Page) => page.locator('.crash-actions button').allTextContents();

async function everything(page: Page) {
  const toggle = form(page).getByRole('button', { name: 'Show everything' });
  if (await toggle.count()) await toggle.click();
  return JSON.parse((await form(page).getByTestId('feedback-everything').textContent())!);
}

async function send(page: Page, sends: Request[]) {
  await form(page).getByRole('button', { name: 'SEND' }).click();
  await expect(form(page).getByTestId('feedback-report-number')).toHaveText('Report #7');
  const request = sends.at(-1)!;
  const body = await new Response(new Uint8Array(request.postDataBuffer()!), {
    headers: { 'Content-Type': request.headers()['content-type']! },
  }).formData();
  const files = await readAttachments(body);
  if (!Array.isArray(files)) throw new Error(`refused: ${JSON.stringify(files)}`);
  await form(page).getByRole('button', { name: 'CLOSE' }).click();
  return {
    message: body.get('message'),
    category: body.get('category'),
    details: JSON.parse(body.get('details') as string),
    files: files.map((file) => file.name).sort(),
  };
}

/** Takes the game canvas's context away; no new one is to be had while `noContext`. */
const breakPicture = (page: Page) =>
  page.evaluate((selector) => {
    const seen = (window as unknown as Probe).__crash;
    seen.noContext = false;
    const gl = document.querySelector<HTMLCanvasElement>(selector)!.getContext('webgl2')!;
    seen.extension = gl.getExtension('WEBGL_lose_context');
    seen.noContext = true;
    seen.extension!.loseContext();
  }, GAME);

/** A new context can be had again, and the page comes back to the front: a try at once. */
const mendPicture = (page: Page) =>
  page.evaluate(() => {
    const seen = (window as unknown as Probe).__crash;
    seen.noContext = false;
    for (const state of ['hidden', 'visible'] as const) {
      seen.visibility = state;
      document.dispatchEvent(new Event('visibilitychange'));
    }
  });

test('a rule step that throws: nothing saved, the report sent, then only reload', async ({
  page,
}) => {
  test.setTimeout(240000);
  const sends = await start(page);
  await leavePage(page);
  await expect.poll(() => stored(page)).not.toBeNull();
  const saved = await stored(page);
  await playsOn(page);
  await withWorld(page, (world) => {
    world.step = () => {
      throw new Error('forced step');
    };
  });

  const dialog = popup(page);
  await expect(dialog).toBeVisible();
  await expect(dialog).toBeFocused();
  await expect(dialog).toHaveAttribute('aria-modal', 'true');
  await expect(dialog).toHaveAccessibleDescription(
    'Do you want to report it? You can go on from your last save.',
  );
  await expect(page.locator('.site-shell')).toHaveAttribute('inert', '');
  // Tab stays inside; Escape and the game's keys do nothing.
  const report = dialog.getByRole('button', { name: 'Report', exact: true }),
    reload = dialog.getByRole('button', { name: 'Reload the game', exact: true });
  for (const button of [report, reload, report]) {
    await page.keyboard.press('Tab');
    await expect(button).toBeFocused();
  }
  for (const key of ['Escape', 'p', 'w']) await page.keyboard.press(key);
  await expect(page.getByRole('dialog')).toHaveCount(1);
  expect(await withWorld(page, (world) => world.mode)).toBe('playing');
  // The narrowest phone: nothing sticks out.
  await page.setViewportSize({ width: 320, height: 568 });
  for (const part of [dialog, report, reload]) {
    const box = (await part.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(320);
  }
  // (The kit paints a bubble's soft edge a little outside its box; the words and buttons must fit.)
  await page.addStyleTag({ content: '.kit-canvas { display: none }' });
  for (const box of [dialog, dialog.locator('.dialog-body')])
    expect(await box.evaluate((node) => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(
      0,
    );
  await leavePage(page);
  await page.waitForTimeout(500);
  expect(await stored(page), 'the half changed world is not saved').toBe(saved);

  await report.click();
  await expect(form(page).getByRole('textbox')).toHaveValue('Game crash');
  await expect(form(page).locator('.feedback-chips [aria-pressed="false"]')).toHaveCount(4);
  await expect(form(page).locator('.feedback-chips [aria-pressed="true"]')).toHaveCount(0);
  for (const row of ['screenshot', 'save', 'error', 'graphics-chip', 'browser', 'version', 'level'])
    await expect(form(page).locator(`[data-feedback-item="${row}"]`)).toBeVisible();
  await expect(form(page).locator('[data-feedback-item="tank"]')).toBeVisible();
  await expect(form(page)).not.toContainText('Wave');
  const shown = await everything(page);
  const sent = await send(page, sends);
  expect(sent.details).toEqual(shown);
  expect(sent).toMatchObject({ message: 'Game crash', category: null });
  expect(sent.files).toEqual(['profile.json.gz', 'run.json.gz', 'screenshot.webp']);
  expect(sent.details.crash).toMatchObject({ kind: 'loop', name: 'Error', message: 'forced step' });
  expect(sent.details.crash.randomState).toBeGreaterThan(0);
  expect(sent.details.crash.log.join('\n')).toContain('crash: loop');

  await expect(dialog).toBeVisible();
  expect(await buttons(page)).toEqual(['Reload the game']);
  await reload.click();
  await continueRun(page);
  await playsOn(page);
});

test('an error in the painting or in the page: the run is saved, reload and Continue', async ({
  page,
}) => {
  test.setTimeout(300000);
  await start(page);
  // The painting after a step: the world is whole and is saved at once.
  await page.evaluate(() => {
    type Fiber = { memoizedProps?: { stage?: Record<string, unknown> }; return?: Fiber };
    const host = document.querySelector('.game-canvas')!;
    const key = Object.keys(host).find((name) => name.startsWith('__reactFiber$'))!;
    let fiber = (host as unknown as Record<string, Fiber>)[key];
    while (fiber && !fiber.memoizedProps?.stage) fiber = fiber.return!;
    fiber.memoizedProps!.stage!.flashesHeld = () => {
      throw new Error('forced draw');
    };
  });
  await expect(popup(page)).toContainText('Your run is saved.');
  const held = await frames(page);
  await expect.poll(() => stored(page)).toBe(held);
  await standsStill(page);
  await popup(page).getByRole('button', { name: 'Reload the game' }).click();
  await continueRun(page);
  expect(await frames(page)).toBeGreaterThanOrEqual(held);

  // A React error while the page is drawn: the game's page part is gone, the pop-up stays. The
  // value is one only the drawing of the page reads; twice, as React tries a failed render again.
  await playsOn(page);
  await withWorld(page, (world) => {
    let left = 2,
      inFrame = false;
    const frame = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (run) =>
      frame((time) => {
        inFrame = true;
        try {
          run(time);
        } finally {
          inFrame = false;
        }
      });
    const value = world.growthLength as number;
    // After the loop has taken the new `requestAnimationFrame`.
    setTimeout(() => {
      Object.defineProperty(world, 'growthLength', {
        get: () => {
          if (!inFrame && left > 0 && left--) throw new Error('forced page');
          return value;
        },
      });
    }, 500);
  });
  await page.waitForTimeout(1000);
  await page.keyboard.press('Escape');
  await expect(popup(page)).toContainText('Your run is saved.');
  await expect(page.locator('.site-shell')).toHaveCount(0);
  await expect(page.locator('img.crash-picture')).toBeVisible();
  await popup(page).getByRole('button', { name: 'Report' }).click();
  const shown = await everything(page);
  expect(shown.crash).toMatchObject({ kind: 'page', message: 'forced page' });
  expect(shown.crash.componentStack.length).toBeGreaterThan(20);
  await form(page).getByRole('button', { name: 'Cancel' }).click();
  await popup(page).getByRole('button', { name: 'Reload the game' }).click();
  await continueRun(page);
});

test('a repair that fails for 10 s: held until Continue, also while the form is open', async ({
  page,
}) => {
  test.setTimeout(300000);
  const sends = await start(page);
  await breakPicture(page);
  await page.waitForTimeout(7000);
  await expect(page.getByRole('dialog'), 'nothing in the first 10 s').toHaveCount(0);
  const dialog = popup(page);
  await expect(dialog).toBeVisible({ timeout: 30000 });
  await expect(dialog).toContainText('Your run is saved.');
  await expect(dialog.getByRole('status')).toHaveText('');
  await dialog.getByRole('button', { name: 'Reload the game' }).focus();
  await standsStill(page);
  const held = await frames(page);

  await mendPicture(page);
  const works = popup(page, WORKS);
  await expect(works).toBeVisible({ timeout: 60000 });
  await expect(works.getByRole('status')).toHaveText(WORKS);
  await expect(works, 'the focus stays in the dialog').toBeFocused();
  expect(await buttons(page)).toEqual(['Continue', 'Report']);
  await standsStill(page);
  expect(await frames(page), 'nobody moved since the crash').toBe(held);
  await works.getByRole('button', { name: 'Continue' }).click();
  await expect(page.locator('.crash-host')).toHaveCount(0);
  await expect(page.locator('.game-canvas')).toBeFocused();
  await playsOn(page);

  // A new crash, and this time the form is open while the repair succeeds.
  await breakPicture(page);
  await expect(dialog).toBeVisible({ timeout: 30000 });
  await dialog.getByRole('button', { name: 'Report' }).click();
  const box = form(page).getByRole('textbox');
  await box.fill('my own words');
  await box.focus();
  expect((await everything(page)).crash.repairSucceeded).toBeUndefined();
  await box.focus();
  await mendPicture(page);
  await expect(page.locator('.frozen-picture')).toHaveCount(0, { timeout: 60000 });
  await expect(box).toHaveValue('my own words');
  await expect(box).toBeFocused();
  expect(await page.evaluate(() => (window as unknown as Probe).__crash.renders)).toBe(1);
  await standsStill(page);
  const shown = await everything(page);
  expect(shown.crash.repairSucceeded).toBe(true);
  expect(shown.crash.repairSteps.length).toBeGreaterThan(0);
  expect(shown.crash.contextLost.length).toBe(2);
  const sent = await send(page, sends);
  expect(sent.details).toEqual(shown);
  expect(sent.files).toContain('screenshot.webp');
  expect(await buttons(page)).toEqual(['Continue']);
  await popup(page, WORKS).getByRole('button', { name: 'Continue' }).click();
  await playsOn(page);
});

test('a broken chooser picture and a failed request open no pop-up', async ({ page }) => {
  test.setTimeout(180000);
  await start(page);
  await page.route('**/no-such-thing', (route) => route.abort());
  await page.evaluate(() => {
    const seen = (window as unknown as Probe).__crash;
    seen.broken = true;
    const draw = CanvasRenderingContext2D.prototype.drawImage;
    CanvasRenderingContext2D.prototype.drawImage = function (
      this: CanvasRenderingContext2D,
      ...args: unknown[]
    ) {
      if (seen.broken && this.canvas.classList.contains('tank-preview'))
        throw new Error('forced picture');
      Reflect.apply(draw, this, args);
    } as typeof draw;
    void fetch('/no-such-thing');
    void Promise.reject(new Error('forced rejection'));
    setTimeout(() => {
      throw new Error('forced handler error');
    });
  });
  await withWorld(page, (world) => {
    world.growth = world.growthLength;
  });
  const menu = page.getByRole('dialog', { name: 'Upgrade your tank', exact: true });
  await expect(menu).toBeVisible({ timeout: 60000 });
  await expect(menu.locator('.upgrade-pick .tank-loader').first()).toBeAttached();
  await expect(menu.locator('canvas.tank-preview[data-picture="ready"]')).toHaveCount(0);
  await page.waitForTimeout(5000);
  await expect(page.locator('.crash-host')).toHaveCount(0);
  // Its tries are used up: the box stays, with no loader for ever. (The first card is in view; one
  // further down is only asked for once it is scrolled to.)
  await expect(menu.locator('.upgrade-pick').first().locator('.tank-loader')).toHaveCount(0, {
    timeout: 30000,
  });
  await menu.locator('.upgrade-pick').first().click();
  await expect(menu).toBeHidden({ timeout: 60000 });
  await playsOn(page);

  // A paint of the portrait that throws stays in its box: no pop-up, and the game goes on. The
  // maker catches its own errors, so the throw is where the portrait clears for another tank.
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Tank info', exact: true }).click();
  const portrait = page.locator('.tank-portrait canvas');
  await expect(portrait).toHaveAttribute('data-picture', 'ready', { timeout: 30000 });
  const warned = page.waitForEvent('console', {
    predicate: (message) => message.text().includes('the portrait could not be drawn'),
    timeout: 30000,
  });
  await withWorld(page, (world) => {
    const player = world.player as { uid: number };
    const uid = player.uid;
    const clear = CanvasRenderingContext2D.prototype.clearRect;
    let thrown = false,
      reads = 0;
    Object.defineProperty(player, 'uid', { configurable: true, get: () => uid + ++reads });
    CanvasRenderingContext2D.prototype.clearRect = function (
      this: CanvasRenderingContext2D,
      ...args: Parameters<typeof clear>
    ) {
      if (!thrown && this.canvas.closest?.('.tank-portrait')) {
        thrown = true;
        Object.defineProperty(player, 'uid', { configurable: true, writable: true, value: uid });
        throw new Error('forced portrait');
      }
      Reflect.apply(clear, this, args);
    };
  });
  await warned;
  await expect(portrait).toHaveAttribute('data-picture', 'ready', { timeout: 30000 });
  await expect(page.locator('.crash-host')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await page
    .getByRole('dialog', { name: 'Paused', exact: true })
    .getByRole('button', { name: 'PLAY', exact: true })
    .click();
  await playsOn(page);

  // A part icon that fails in the editor: its loader, no pop-up, and the editor goes on.
  await page.goto('/editor');
  await page.getByRole('button', { name: 'Play' }).click();
  const icons = page.locator('.editor-cards canvas.editor-part-icon');
  await expect(icons.first()).toHaveAttribute('data-picture', 'ready', { timeout: 60000 });
  await page.evaluate(() => {
    const draw = CanvasRenderingContext2D.prototype.drawImage;
    CanvasRenderingContext2D.prototype.drawImage = function (
      this: CanvasRenderingContext2D,
      ...args: unknown[]
    ) {
      if (this.canvas.classList.contains('editor-part-icon')) throw new Error('forced icon');
      Reflect.apply(draw, this, args);
    } as typeof draw;
  });
  // Off the list and back: the icons are mounted again, from the pictures already made.
  const search = page.getByRole('searchbox', { name: 'Search parts' });
  await search.fill('no such part');
  await expect(icons).toHaveCount(0);
  await search.fill('');
  await expect(page.locator('.editor-card .tank-loader').first()).toBeAttached();
  await page.waitForTimeout(5000);
  await expect(page.locator('.crash-host')).toHaveCount(0);
  // Given up: the tile's name alone.
  await expect(page.locator('.editor-card').first().locator('.tank-loader')).toHaveCount(0, {
    timeout: 30000,
  });
  const card = page.locator('.editor-card:not([aria-disabled])').first();
  await card.click();
  await expect(card).toHaveAttribute('aria-pressed', 'true');
});
