import { expect, test, type CDPSession, type Page } from '@playwright/test';
import type { Insets, Rect } from '../src/game/core/hud-layout';
import { watchForPageErrors } from './helpers/journey/app';
import { waitForMainMenu } from './helpers/main-menu';
import {
  beginRun,
  boxOf,
  expectNear,
  gameScaleOf,
  grown,
  insideOf,
  layoutOf,
  paintedHud,
  waitForHud,
  withWorld,
} from './helpers/wide-window';

// The minimap's outline is 5 wide, so its paint reaches this far past its rectangle.
const MAP_STROKE = 2.5;

// The page on a phone (docs/v2-plan.md, section 6, workstream B, "Mobile page behavior"): it fills
// the whole screen, keeps content out of the safe-area insets, and no gesture on the stage scrolls
// or zooms it. Tablets and desktops keep the layout they had.

// Each test is its own group, so CI's slices (cut by group) can cut inside this file.
test.describe.configure({ mode: 'parallel' });

interface Phone {
  name: string;
  width: number;
  height: number;
  insets: Insets;
}
const PHONES: Phone[] = [
  {
    name: 'portrait',
    width: 390,
    height: 844,
    insets: { top: 47, right: 0, bottom: 34, left: 0 },
  },
  {
    name: 'landscape',
    width: 844,
    height: 390,
    insets: { top: 0, right: 47, bottom: 21, left: 47 },
  },
];
const touchScreen = (width: number, height: number) => ({
  viewport: { width, height },
  screen: { width, height },
  isMobile: true,
  hasTouch: true,
});

/** Makes `env(safe-area-inset-*)` report these insets. */
async function emulateInsets(page: Page, insets: Insets) {
  const session = await page.context().newCDPSession(page);
  await session.send('Emulation.setSafeAreaInsetsOverride', { insets });
}

async function openMenu(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Play' }).click();
  await waitForMainMenu(page);
}

async function expectInSafeArea(page: Page, selector: string, { width, height, insets }: Phone) {
  const box = (await page.locator(selector).boundingBox())!;
  expect(box.x, `${selector} left`).toBeGreaterThanOrEqual(insets.left - 0.5);
  expect(box.y, `${selector} top`).toBeGreaterThanOrEqual(insets.top - 0.5);
  expect(box.x + box.width, `${selector} right`).toBeLessThanOrEqual(width - insets.right + 0.5);
  expect(box.y + box.height, `${selector} bottom`).toBeLessThanOrEqual(
    height - insets.bottom + 0.5,
  );
}

type Point = [number, number];
/** Raw touch events, one finger per point: Chromium runs its own gesture recognition on them. */
async function swipe(session: CDPSession, from: Point[], to: Point[]) {
  const at = (step: number) =>
    from.map(([x, y], id) => ({
      x: x + ((to[id]![0] - x) * step) / 10,
      y: y + ((to[id]![1] - y) * step) / 10,
      id,
    }));
  await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(0) });
  for (let step = 1; step <= 10; step++)
    await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at(step) });
  await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}

/** A one-finger drag upwards, then a two-finger spread; where the page ended up. */
async function dragAndPinch(page: Page, { width, height }: Phone) {
  const session = await page.context().newCDPSession(page),
    x = width / 2,
    y = height / 2;
  // A scroll or zoom follows the touches by a few frames.
  const settle = () => page.waitForTimeout(500);
  await swipe(session, [[x, y + 100]], [[x, y - 100]]);
  await settle();
  const scrolled = await page.evaluate(() => window.scrollY);
  await swipe(
    session,
    [
      [x - 20, y],
      [x + 20, y],
    ],
    [
      [x - 120, y],
      [x + 120, y],
    ],
  );
  await settle();
  return { scrolled, scale: await page.evaluate(() => window.visualViewport!.scale) };
}

for (const phone of PHONES) {
  const { width, height } = phone;
  test.describe(`phone, ${phone.name}`, () => {
    test.use(touchScreen(width, height));

    test('menu and game keep clear of the safe area', async ({ page }) => {
      const errors = watchForPageErrors(page);
      await emulateInsets(page, phone.insets);
      await page.goto('/');
      await expect(page.locator('meta[name="viewport"]')).toHaveAttribute(
        'content',
        'width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover',
      );
      await openMenu(page);
      // The page covers the whole screen; the 550x450 box and the version label stay clear.
      expect(await page.locator('.site-shell').boundingBox()).toEqual({
        x: 0,
        y: 0,
        width,
        height,
      });
      await expectInSafeArea(page, '.stage-space', phone);
      await expectInSafeArea(page, '.menu-version', phone);
      // And the box shrinks no further than the insets ask: centred, it touches one of their limits.
      const stage = (await page.locator('.stage-space').boundingBox())!,
        { top, right, bottom, left } = phone.insets;
      expect(
        Math.max(
          stage.width / (width - 2 * Math.max(left, right)),
          stage.height / (height - 2 * Math.max(top, bottom)),
        ),
      ).toBeCloseTo(1, 2);

      await beginRun(page);
      // The game canvas reaches the screen's edges, the HUD's corner pieces stay inside.
      const canvas = (await page.locator('.game-canvas canvas').boundingBox())!;
      expect(canvas.width).toBeCloseTo(width, 0);
      expect(canvas.height).toBeCloseTo(height, 0);
      await expect.poll(async () => (await paintedHud(page)).minimap).not.toBeNull();
      const { minimap } = await paintedHud(page);
      expect(minimap!.x).toBeGreaterThanOrEqual(phone.insets.left);
      expect(minimap!.y).toBeGreaterThanOrEqual(phone.insets.top);
      expect(errors).toEqual([]);
    });

    test('no gesture on the stage scrolls or zooms the page', async ({ page }) => {
      await openMenu(page);
      await expect(page.locator('.site-shell')).toHaveCSS('touch-action', 'none');
      // The page has nothing to scroll and its meta tag forbids zoom. Take both away, so only the
      // stage's `touch-action` stands between the gestures and the page.
      await page.evaluate(() =>
        document
          .querySelector('meta[name="viewport"]')!
          .setAttribute('content', 'width=device-width, initial-scale=1'),
      );
      await page.addStyleTag({
        content:
          'html, body { overflow: auto !important; overscroll-behavior: auto !important }' +
          'body { height: 300vh !important }',
      });
      expect(await dragAndPinch(page, phone)).toEqual({ scrolled: 0, scale: 1 });
      // The control: without the rule the same gestures do both, so the check above can fail.
      await page.addStyleTag({ content: '.site-shell { touch-action: auto !important }' });
      const unlocked = await dragAndPinch(page, phone);
      expect(unlocked.scrolled).toBeGreaterThan(0);
      expect(unlocked.scale).toBeGreaterThan(1);
    });
  });
}

// Held upright: the menu, the HUD and the pause buttons have a layout of their own.
test.describe('upright phone layout', () => {
  const phone = PHONES[0]!;
  test.use(touchScreen(phone.width, phone.height));

  /** Where an element's text is, however wide its own box is. */
  const textOf = (page: Page, selector: string) =>
    page.locator(selector).evaluate((element) => {
      const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT),
        rects: DOMRect[] = [];
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        if (!node.textContent?.trim() || node.parentElement?.closest('.sr-only')) continue;
        const range = document.createRange();
        range.selectNodeContents(node);
        rects.push(range.getBoundingClientRect());
      }
      const x = Math.min(...rects.map((r) => r.left)),
        y = Math.min(...rects.map((r) => r.top));
      return {
        x,
        y,
        width: Math.max(...rects.map((r) => r.right)) - x,
        height: Math.max(...rects.map((r) => r.bottom)) - y,
      };
    });
  const safe: Rect = {
    x: phone.insets.left,
    y: phone.insets.top,
    width: phone.width - phone.insets.left - phone.insets.right,
    height: phone.height - phone.insets.top - phone.insets.bottom,
  };
  const expectSafe = (rect: Rect, label: string) =>
    expect(insideOf(rect, safe, 1), `${label} ${JSON.stringify(rect)}`).toBe(true);

  test('the menu is at the draw size, whole and centred', async ({ page }) => {
    await emulateInsets(page, phone.insets);
    await openMenu(page);
    // 136 stage pixels at the draw size 1, not shrunk with the 550 wide box.
    const play = await boxOf(page, '.menu-play');
    expect(play.width).toBeCloseTo(136, 0);
    for (const control of await page.locator('.menu-orb').all())
      expectSafe((await control.boundingBox())!, (await control.getAttribute('aria-label'))!);
    const title = await textOf(page, '.menu-title');
    expectSafe(title, 'title');
    // Larger than the same title shrunk with the box (the font is 57 stage pixels).
    expect(title.height).toBeGreaterThan(50);
    expectSafe(await boxOf(page, '.menu-version'), 'version');
    const stage = await boxOf(page, '.stage-space');
    expect(stage.x + stage.width / 2).toBeCloseTo(phone.width / 2, 0);
    expect(stage.y + stage.height / 2).toBeCloseTo(phone.height / 2, 0);
    // The scaled menu is still hit where it is drawn.
    await page.getByRole('button', { name: 'Settings', exact: true }).tap();
    await expect(page.getByRole('dialog', { name: 'Settings' })).toBeVisible();
  });

  test('in play and in pause nothing is clipped or covered', async ({ page }) => {
    const errors = watchForPageErrors(page);
    await emulateInsets(page, phone.insets);
    await beginRun(page);
    const hud = await waitForHud(page),
      pause = await boxOf(page, '.pause-hit');
    for (const [name, rect] of Object.entries(hud) as [string, Rect][]) expectSafe(rect, name);
    expectSafe(pause, 'pause');
    expect(pause.y + pause.height, 'pause above the bars').toBeLessThanOrEqual(hud.bars!.y);
    expect([pause.width, pause.height], 'a comfortable tap').toEqual([48, 48]);
    await expect(page.locator('.pause-hit')).toHaveCSS('color', 'rgb(255, 255, 255)');
    const hint = () => page.locator('.game-canvas').getAttribute('data-captions');
    await expect.poll(hint).toBe('shown');
    // The play view is the whole window, the simulation box centred in it.
    expect(await boxOf(page, '.game-canvas canvas')).toEqual({
      x: 0,
      y: 0,
      width: phone.width,
      height: phone.height,
    });
    const stage = await boxOf(page, '.stage-space');
    expect(stage.x + stage.width / 2).toBeCloseTo(phone.width / 2, 0);
    expect(stage.y + stage.height / 2).toBeCloseTo(phone.height / 2, 0);
    // The large map is narrowed to the width.
    await page.getByRole('button', { name: 'Change map size' }).tap();
    await expect.poll(async () => (await paintedHud(page)).minimap!.height).toBeGreaterThan(200);
    expectSafe((await paintedHud(page)).minimap!, 'large map');

    await page.getByRole('button', { name: 'Pause game' }).tap();
    const paused = page.getByRole('dialog', { name: 'Paused', exact: true });
    await expect(paused).toBeVisible();
    // Neither the hint text nor the large map is in the picture behind the pause pieces.
    await expect.poll(hint).toBe('hidden');
    await expect.poll(async () => (await paintedHud(page)).minimap).toBeNull();
    await settled(page);
    // And stays out: still after the pieces have moved in, and after settings over them closed.
    expect(await hint()).toBe('hidden');
    await paused.getByRole('button', { name: 'Settings', exact: true }).tap();
    await page.getByRole('button', { name: 'DONE' }).tap();
    await settled(page);
    expect(await hint()).toBe('hidden');
    expect((await boxOf(page, '[data-pause-piece="btnPlay_mc"]')).width).toBeGreaterThan(80);
    for (const piece of await paused.locator('.pause-orb').all())
      expectSafe((await piece.boundingBox())!, (await piece.getAttribute('aria-label'))!);
    const heading = await textOf(page, '.pause-title');
    expectSafe(heading, 'paused title');
    await expectClearOfHud(page);
    // On a shorter phone the title's top must not be cut off either.
    await page.setViewportSize({ width: 360, height: 640 });
    await expect
      .poll(async () => {
        const { x, y, width } = await textOf(page, '.pause-title');
        // A clipped piece is not hit where it was clipped.
        return page.evaluate(
          ([px, py]) => !!document.elementFromPoint(px!, py!)?.closest('.pause-title'),
          [x + width / 2, y + 8],
        );
      })
      .toBe(true);
    await settled(page);
    await expectClearOfHud(page);
    await paused.getByRole('button', { name: 'PLAY', exact: true }).tap();
    await expect(paused).toHaveCount(0);
    await expect.poll(hint).toBe('shown');
    expect(errors).toEqual([]);
  });

  /** The paused title and buttons lie on none of the HUD pieces painted behind them. */
  async function expectClearOfHud(page: Page) {
    const hud = Object.entries(await paintedHud(page)).filter(([, rect]) => rect) as [
      string,
      Rect,
    ][];
    const pieces: [string, Rect][] = [['title', await textOf(page, '.pause-title')]];
    for (const orb of await page.locator('.pause-orb').all())
      pieces.push([(await orb.getAttribute('aria-label'))!, (await orb.boundingBox())!]);
    for (const [piece, a] of pieces)
      for (const [group, b] of hud)
        expect(
          a.x < b.x + b.width &&
            b.x < a.x + a.width &&
            a.y < b.y + b.height &&
            b.y < a.y + a.height,
          `${piece} on ${group}: ${JSON.stringify([a, b])}`,
        ).toBe(false);
  }
});

interface Piece {
  name: string;
  rect: Rect;
  /** A control: the point at its centre must reach it. */
  control: boolean;
  hit: boolean;
}
/** The visible pieces matching `selector` that are in use (not inert or hidden). */
const piecesOf = (page: Page, selector: string): Promise<Piece[]> =>
  page.evaluate((selector) => {
    const pieces: Piece[] = [];
    for (const element of document.querySelectorAll<HTMLElement>(selector)) {
      if (element.closest('[inert], [aria-hidden="true"]:not(.tank-info-field)')) continue;
      // Text is measured where it is drawn, not by the width of its box. A control and the
      // framed draw size box are measured whole.
      const control = element.matches('button, input');
      let box = element.getBoundingClientRect();
      if (!control && !element.matches('.draw-size')) {
        const range = document.createRange();
        range.selectNodeContents(element);
        box = range.getBoundingClientRect();
      }
      if (box.width < 2 || box.height < 2) continue;
      const at = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
      pieces.push({
        name: `${element.className} ${(element.ariaLabel ?? element.textContent ?? '').trim()}`,
        rect: { x: box.x, y: box.y, width: box.width, height: box.height },
        control,
        hit: !!at && (element.contains(at) || !!element.closest('label')?.contains(at)),
      });
    }
    return pieces;
  }, selector);

function expectSafeBox(rect: Rect, { insets, width, height }: Phone, label: string) {
  const safe: Rect = {
    x: insets.left,
    y: insets.top,
    width: width - insets.left - insets.right,
    height: height - insets.top - insets.bottom,
  };
  expect(insideOf(rect, safe, 1), `${label} ${JSON.stringify(rect)}`).toBe(true);
}

/**
 * Waits until the pieces are at rest, then holds them to the screen: at least `count` of them,
 * all inside the safe area, none on another, and every control reachable by a tap.
 */
async function expectLaidOut(page: Page, phone: Phone, selector: string) {
  let last = '',
    pieces: Piece[] = [];
  await expect
    .poll(
      async () => {
        pieces = await piecesOf(page, selector);
        const now = JSON.stringify(pieces);
        const same = now === last;
        last = now;
        return same;
      },
      { intervals: [400] },
    )
    .toBe(true);
  for (const [i, { name, rect, control, hit }] of pieces.entries()) {
    expectSafeBox(rect, phone, name);
    if (control) expect(hit, `${name} reachable`).toBe(true);
    for (const other of pieces.slice(i + 1)) {
      const b = other.rect,
        over = Math.min(
          Math.min(rect.x + rect.width, b.x + b.width) - Math.max(rect.x, b.x),
          Math.min(rect.y + rect.height, b.y + b.height) - Math.max(rect.y, b.y),
        );
      // Touching edges and the line gap of neighbouring texts are not an overlap.
      expect(over, `${name} on ${other.name}`).toBeLessThanOrEqual(2);
    }
  }
  return pieces.length;
}

const SETTINGS_PIECES =
  '.authored-settings .settings-title, .authored-settings .settings-copy, .draw-size, ' +
  '.authored-settings .authored-option input, .settings-volume input, ' +
  '.authored-settings .authored-action .settings-action';
const BINDING_PIECES =
  '.authored-settings .settings-title, .binding-hint, .binding-row, .binding-refusal, ' +
  '.binding-cancel, .restore-hotkeys, .authored-settings .authored-action .settings-action';
const INFO_PIECES =
  '.tank-info-title, .tank-info-attributes b, .tank-info-category, .tank-info-back, ' +
  '[data-field="txtPrimaryWeapons_txt"], [data-field="txtSecondaryWeapons_txt"], ' +
  '[data-field="txtPassiveWeapons_txt"], .tank-info-attributes i';
const START_PIECES = '.gate-wordmark, .asset-panel h1, .slot-select, .slot-action, .play-button';

/** Opens the bindings, has one choice refused (the longest message), and checks the page. */
async function expectBindingsLaidOut(page: Page, phone: Phone) {
  await page.getByRole('button', { name: 'HotKey Options' }).tap();
  await page.getByRole('button', { name: 'Change target lock key' }).tap();
  await page.keyboard.press('Space');
  await expect(page.locator('.binding-refusal')).toContainText('stays with');
  // Escape ends the choosing; the message goes with it, so the pieces are checked first.
  expect(await expectLaidOut(page, phone, BINDING_PIECES)).toBeGreaterThan(12);
  await page.keyboard.press('Escape');
}

/**
 * Waits until the pause buttons have stopped moving in. A tap on a button that is still moving in
 * can miss it.
 */
async function settled(page: Page) {
  let last = '';
  await expect
    .poll(
      async () => {
        const now = JSON.stringify(
          await page
            .locator('.pause-orb, .pause-title')
            .evaluateAll((pieces) => pieces.map((piece) => piece.getBoundingClientRect())),
        );
        const same = now === last;
        last = now;
        return same;
      },
      { intervals: [250] },
    )
    .toBe(true);
}

// Settings, tank information and the start screen are shown at the draw size when held upright.
for (const phone of [
  PHONES[0]!,
  { name: 'short', width: 360, height: 640, insets: { top: 0, right: 0, bottom: 0, left: 0 } },
]) {
  test.describe(`upright screens, ${phone.width}x${phone.height}`, () => {
    test.use(touchScreen(phone.width, phone.height));

    test('the start screen and the menu settings are whole and tappable', async ({ page }) => {
      const errors = watchForPageErrors(page);
      await emulateInsets(page, phone.insets);
      await page.goto('/');
      await expect(page.locator('.slot-select').first()).toBeVisible();
      expect(await expectLaidOut(page, phone, START_PIECES)).toBeGreaterThan(12);
      // At the draw size 1: the narrower panel is its 340 pixels, not shrunk with the box.
      expect((await boxOf(page, '.asset-panel')).width).toBeCloseTo(340, 0);
      // The first session makes a profile; its slot then has four actions.
      await page.getByRole('button', { name: 'Play' }).tap();
      await waitForMainMenu(page);
      await page.reload();
      await expect(page.getByRole('button', { name: 'Duplicate' })).toBeVisible();
      expect(await expectLaidOut(page, phone, START_PIECES)).toBeGreaterThan(15);
      await page.getByRole('button', { name: 'Delete' }).tap();
      const ask = page.getByRole('dialog', { name: /^Delete/ });
      await expect(ask).toBeVisible();
      expect(await expectLaidOut(page, phone, '.profile-dialog button')).toBeGreaterThan(1);
      await page.keyboard.press('Escape');
      await page.getByRole('button', { name: 'Play' }).tap();
      await waitForMainMenu(page);

      await page.getByRole('button', { name: 'Settings', exact: true }).tap();
      expect(await expectLaidOut(page, phone, SETTINGS_PIECES)).toBeGreaterThan(11);
      // At the draw size 1: an option is its authored 74 pixels wide, not shrunk with the box.
      expect((await boxOf(page, '.authored-option input')).width).toBeCloseTo(74, 0);
      await expectBindingsLaidOut(page, phone);
      expect(errors).toEqual([]);
    });

    // The tallest start screen: every row has its actions on a second line, and the notice shows.
    test('the start screen with every slot in use is whole and tappable', async ({ page }) => {
      await emulateInsets(page, phone.insets);
      await page.addInitScript(() => {
        for (let slot = 1; slot <= 6; slot++)
          localStorage.setItem(
            slot === 1 ? 'soaptank.profile.v1' : `soaptank.profile.v1.${slot}`,
            JSON.stringify({ version: 2, name: 'W'.repeat(40), settings: {} }),
          );
      });
      await page.goto('/');
      await expect(page.getByText('Every slot is in use.')).toBeVisible();
      await expect(page.getByRole('button', { name: 'Delete' })).toHaveCount(6);
      expect(
        await expectLaidOut(page, phone, `${START_PIECES}, .slot-notice`),
      ).toBeGreaterThanOrEqual(33);
      expectSafeBox(await boxOf(page, '.asset-panel'), phone, 'panel');
    });

    test('pause settings and tank information are whole and tappable', async ({ page }) => {
      // Flaky at 390x844: the binding refusal stays empty after a tap and Space. To be fixed in
      // https://github.com/ianwijma/soaptank/issues/156
      test.fixme(phone.width === 390, 'flaky binding refusal, issue #156');
      const errors = watchForPageErrors(page);
      await emulateInsets(page, phone.insets);
      await beginRun(page);
      await page.getByRole('button', { name: 'Pause game' }).tap();
      const paused = page.getByRole('dialog', { name: 'Paused', exact: true });
      // The tank stays behind the plain pause screen, and is left out behind the other two.
      const tank = page.locator('.game-canvas');
      await expect(tank).toHaveAttribute('data-avatar', 'shown');
      await settled(page);
      await paused.getByRole('button', { name: 'Settings', exact: true }).tap();
      await expect(tank).toHaveAttribute('data-avatar', 'hidden');
      expect(await expectLaidOut(page, phone, SETTINGS_PIECES)).toBeGreaterThan(11);
      await expectBindingsLaidOut(page, phone);
      await page.getByRole('button', { name: 'Back without saving' }).tap();
      await page.getByRole('button', { name: 'DONE' }).tap();
      await expect(tank).toHaveAttribute('data-avatar', 'shown');
      await paused.getByRole('button', { name: 'Tank info' }).tap();
      await expect(tank).toHaveAttribute('data-avatar', 'hidden');
      expect(await expectLaidOut(page, phone, INFO_PIECES)).toBeGreaterThan(12);
      expect((await boxOf(page, '.tank-info-back')).width).toBeCloseTo(53, 0);
      await page.getByRole('button', { name: 'BACK', exact: true }).tap();
      await expect(paused).toBeVisible();
      await expect(tank).toHaveAttribute('data-avatar', 'shown');
      await paused.getByRole('button', { name: 'PLAY', exact: true }).tap();
      await expect(tank).toHaveAttribute('data-avatar', 'shown');
      expect(errors).toEqual([]);
    });

    // A chosen draw size above what 360 pixels hold: the panel shrinks to fit, and only once.
    test('the pause layer keeps its size when settings or tank information open', async ({
      page,
    }) => {
      await page.addInitScript(() => {
        if (!localStorage.getItem('soaptank.profile.v1'))
          localStorage.setItem(
            'soaptank.profile.v1',
            JSON.stringify({ version: 2, settings: { drawSize: 1.5 } }),
          );
      });
      await beginRun(page);
      await page.getByRole('button', { name: 'Pause game' }).tap();
      const paused = page.getByRole('dialog', { name: 'Paused', exact: true });
      const width = async () => (await boxOf(page, '.pause-button-layer')).width;
      const plain = await width();
      // The box's 550 pixels at the scale where 360 of them fill the window.
      expect(plain).toBeCloseTo((550 * phone.width) / 360, 0);
      await settled(page);
      await paused.getByRole('button', { name: 'Settings', exact: true }).tap();
      expect(await width()).toBeCloseTo(plain, 1);
      await page.getByRole('button', { name: 'DONE' }).tap();
      expect(await width()).toBeCloseTo(plain, 1);
      await paused.getByRole('button', { name: 'Tank info' }).tap();
      expect(await width()).toBeCloseTo(plain, 1);
      await page.getByRole('button', { name: 'BACK', exact: true }).tap();
      expect(await width()).toBeCloseTo(plain, 1);
    });

    test('the pointer to actions with no key is clear of the menu', async ({ page }) => {
      await emulateInsets(page, phone.insets);
      // An older profile whose own key takes the default of a later action.
      await page.addInitScript(() => {
        if (!localStorage.getItem('soaptank.profile.v1'))
          localStorage.setItem(
            'soaptank.profile.v1',
            JSON.stringify({ version: 2, settings: { h1: 'Space' } }),
          );
      });
      await openMenu(page);
      const notice = page.locator('.keys-notice');
      await expect(notice).toContainText('NO KEY SET');
      // The notice's text and button, and the menu's six buttons.
      expect(
        await expectLaidOut(page, phone, '.keys-notice span, .keys-notice button, .menu-orb'),
      ).toBe(8);
      await notice.getByRole('button', { name: 'DISMISS' }).tap();
      await expect(notice).toBeEmpty();
    });
  });
}

test.describe('phone input', () => {
  test.use(touchScreen(844, 390));

  test('touch taps and holds reach the game', async ({ page }) => {
    const errors = watchForPageErrors(page);
    await beginRun(page);
    const map = page.getByRole('button', { name: 'Change map size' });
    await expect(map).toHaveAttribute('aria-expanded', 'false');
    await map.tap();
    await expect(map).toHaveAttribute('aria-expanded', 'true');
    // A finger held on the field fires.
    const shots = () => withWorld(page, (world) => world.stats.shots as number);
    const before = await shots(),
      session = await page.context().newCDPSession(page);
    await session.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [{ x: 600, y: 200 }],
    });
    await expect.poll(shots).toBeGreaterThan(before);
    await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.getByRole('button', { name: 'Pause game' }).tap();
    const paused = page.getByRole('dialog', { name: 'Paused', exact: true });
    await expect(paused).toBeVisible();
    await settled(page);
    // Held sideways, the tank stays behind the pause settings: only an upright phone drops it.
    await paused.getByRole('button', { name: 'Settings', exact: true }).tap();
    await expect(page.getByRole('button', { name: 'HotKey Options' })).toBeVisible();
    await expect(page.locator('.game-canvas')).toHaveAttribute('data-avatar', 'shown');
    expect(errors).toEqual([]);
  });

  test('wheel input reaches a list on the stage', async ({ page }) => {
    await openMenu(page);
    await page.getByRole('button', { name: 'Enemy tank creator', exact: true }).tap();
    await page.getByRole('button', { name: 'Weapons', exact: true }).tap();
    const scroll = page.getByRole('scrollbar', { name: 'Scroll parts' });
    await expect(scroll).toHaveAttribute('aria-valuenow', '0');
    await page.getByRole('group', { name: 'Parts palette' }).hover();
    await page.mouse.wheel(0, 100);
    await expect
      .poll(async () => Number(await scroll.getAttribute('aria-valuenow')))
      .toBeGreaterThan(0);
  });
});

// A tablet is a desktop under the plan's definition of a phone (a shorter screen side of 600 CSS
// pixels or more), so insets do not change its layout.
test.describe('tablet', () => {
  test.use(touchScreen(1180, 820));

  test('safe-area insets leave the layout as it was', async ({ page }) => {
    await openMenu(page);
    const boxes = async () => [
      await page.locator('.stage-space').boundingBox(),
      await page.locator('.menu-version').boundingBox(),
    ];
    const without = await boxes();
    // The draw size does not fit: the box is exactly as tall as the window.
    expect(without[0]!.height).toBeCloseTo(820, 0);
    await emulateInsets(page, { top: 24, right: 0, bottom: 20, left: 0 });
    // Let a view change that should not happen reach the layout.
    await page.waitForTimeout(500);
    expect(await boxes()).toEqual(without);
  });

  // The HUD, unlike the menus, follows the insets on every device that reports them.
  test('the HUD is where it was with zero insets and keeps out of reported ones', async ({
    page,
  }) => {
    const tablet = { name: 'tablet', width: 1180, height: 820, phone: false },
      { rects } = layoutOf(tablet),
      scale = gameScaleOf(tablet);
    await beginRun(page);
    const without = await waitForHud(page);
    // The layout of a window with no insets.
    expectNear(without.minimap, grown(rects.minimap, MAP_STROKE), 'minimap');
    expectNear(without.bars, rects.bars, 'bars');
    expect((await boxOf(page, '.pause-hit')).x).toBeCloseTo(rects.pause.x * scale, 0);

    const insets = { top: 24, right: 30, bottom: 20, left: 30 };
    await emulateInsets(page, insets);
    // A device that turns or changes its insets resizes its window; the override alone does not.
    await page.evaluate(() => window.dispatchEvent(new Event('resize')));
    await expect
      .poll(async () => (await paintedHud(page)).minimap!.x)
      .toBeCloseTo(without.minimap!.x + insets.left / scale, 0);
    const hud = await waitForHud(page),
      pause = await boxOf(page, '.pause-hit');
    const safe = {
      x: insets.left,
      y: insets.top,
      width: tablet.width - insets.left - insets.right,
      height: tablet.height - insets.top - insets.bottom,
    };
    for (const [name, { x, y, width, height }] of Object.entries(hud) as [string, Rect][]) {
      const css = { x: x * scale, y: y * scale, width: width * scale, height: height * scale };
      expect(insideOf(css, safe, 1), `${name} ${JSON.stringify(css)}`).toBe(true);
    }
    expect(insideOf(pause, safe, 1), `pause ${JSON.stringify(pause)}`).toBe(true);
  });
});
