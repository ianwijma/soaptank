import { expect, test, type Locator, type Page } from '@playwright/test';
import { passStartScreen } from './helpers/start-screen';
import { HOLD_MS, HOLD_SLOP } from '../src/game/core/press-hold';
import { watchForPageErrors } from './helpers/journey/app';
import { waitForMainMenu } from './helpers/main-menu';
import { useRealRenderer } from './helpers/photoreal';
import { beginRun } from './helpers/wide-window';

// Press and hold (decided by the maintainer): on a control that acts on a tap, a held finger
// shows what a mouse shows by hovering; lifting hides it and does not act. The gesture's own
// rules are in tests/press-hold.test.ts; here each control is held on a phone.

// Each test is its own group, so CI's slices (cut by group) can cut inside this file.
test.describe.configure({ mode: 'parallel' });

/** Puts a finger on `target`, and returns what moves and lifts it. */
async function finger(page: Page, target: Locator) {
  const box = (await target.boundingBox())!,
    x = box.x + box.width / 2,
    y = box.y + box.height / 2,
    session = await page.context().newCDPSession(page);
  const send = (type: string, points: { x: number; y: number }[]) =>
    session.send('Input.dispatchTouchEvent', {
      type: type as 'touchStart',
      touchPoints: points,
    });
  await send('touchStart', [{ x, y }]);
  return {
    /** Past the hold time, and past the browser's own long press. */
    rest: () => page.waitForTimeout(HOLD_MS + 400),
    moveBy: (dx: number, dy: number) => send('touchMove', [{ x: x + dx, y: y + dy }]),
    lift: async () => {
      await send('touchEnd', []);
      // Whatever the browser still sends for the press has arrived.
      await page.waitForTimeout(300);
    },
  };
}

/** Holds `target`, expects the hint while the finger rests, and lifts. */
async function holdAndLift(page: Page, target: Locator, held: () => Promise<void>) {
  const touch = await finger(page, target);
  await touch.rest();
  await held();
  await touch.lift();
}

for (const phone of [
  { name: 'portrait', width: 390, height: 844 },
  { name: 'landscape', width: 844, height: 390 },
]) {
  test.describe(`phone, ${phone.name}`, () => {
    test.use({
      viewport: { width: phone.width, height: phone.height },
      screen: { width: phone.width, height: phone.height },
      isMobile: true,
      hasTouch: true,
    });

    test('a main menu icon: hold names it, a tap opens it', async ({ page }) => {
      const errors = watchForPageErrors(page);
      await page.goto('/');
      await passStartScreen(page, { tap: true });
      await waitForMainMenu(page);
      // The page's own handlers see whether the browser's long-press menu was allowed.
      await page.evaluate(() =>
        window.addEventListener('contextmenu', (event) => {
          document.body.dataset.menuAllowed = String(!event.defaultPrevented);
        }),
      );
      const settings = page.getByRole('button', { name: 'Settings', exact: true }),
        dialog = page.getByRole('dialog', { name: 'Settings' }),
        caption = page.locator('.menu-rollover-caption');
      await expect(caption).toHaveText('');
      await holdAndLift(page, settings, async () => {
        await expect(caption).toContainText('Settings');
        // An injected touch never makes this browser ask for its long-press menu, so the test
        // asks: the page must refuse it while the finger rests.
        await settings.dispatchEvent('contextmenu');
      });
      await expect(caption).toHaveText('');
      await expect(dialog).toHaveCount(0);
      expect(await page.evaluate(() => document.body.dataset.menuAllowed ?? 'never asked')).toBe(
        'false',
      );
      expect(await page.evaluate(() => String(window.getSelection()))).toBe('');
      // Once the finger has lifted, a mouse's menu on the same control is still refused: the
      // game cancels every right-click (`GameShell`), not only a finger's.
      await page.evaluate(() => delete document.body.dataset.menuAllowed);
      await settings.click({ button: 'right' });
      expect(await page.evaluate(() => document.body.dataset.menuAllowed ?? 'never asked')).toBe(
        'false',
      );
      // A finger that moves away: no hint, and nothing happens.
      const touch = await finger(page, settings);
      await touch.moveBy(0, -40);
      await touch.rest();
      await expect(caption).toHaveText('');
      await touch.lift();
      await expect(dialog).toHaveCount(0);
      // The arena button stays an icon: its name too is a hold away, and a hold stays here.
      const arena = page.getByRole('button', { name: 'Test arena', exact: true });
      await holdAndLift(page, arena, () => expect(caption).toContainText('Test Arena'));
      await expect(page.locator('.game-canvas')).toHaveCount(0);
      expect(new URL(page.url()).pathname).toBe('/');
      await settings.tap();
      await expect(dialog).toBeVisible();
      expect(errors).toEqual([]);
    });

    test('a quick tap that shakes a little still acts', async ({ page }) => {
      await page.goto('/');
      await passStartScreen(page, { tap: true });
      await waitForMainMenu(page);
      // Past the hold's slop, within what the browser still takes for a tap.
      const touch = await finger(page, page.getByRole('button', { name: 'Settings', exact: true }));
      await touch.moveBy(0, HOLD_SLOP + 2);
      await touch.lift();
      await expect(page.getByRole('dialog', { name: 'Settings' })).toBeVisible();
    });

    test('a pause button: hold describes it, a tap does it', async ({ page }) => {
      const errors = watchForPageErrors(page);
      // `data-captions` says what the game's own renderer obeys; no pixel is read.
      await useRealRenderer(page, { unpainted: true });
      await beginRun(page);
      await page.getByRole('button', { name: 'Pause game' }).tap();
      const paused = page.getByRole('dialog', { name: 'Paused', exact: true }),
        info = paused.getByRole('button', { name: 'Tank info' }),
        caption = page.locator('.pause-caption');
      // The buttons have moved in.
      await page.waitForTimeout(1500);
      // An upright phone's pause picture is bare already; on its side the lettering is there.
      const picture = page.locator('.game-canvas'),
        behind = phone.name === 'portrait' ? 'hidden' : 'shown';
      await expect(picture).toHaveAttribute('data-captions', behind);
      await holdAndLift(page, info, async () => {
        await expect(caption).toContainText('Tank Information');
        // Nothing of the field's lettering behind the words, and spaced as the menu's are.
        await expect(picture).toHaveAttribute('data-captions', 'hidden');
        await expect(caption.locator('.bubble-lettering')).toHaveCSS('letter-spacing', 'normal');
      });
      await expect(caption).not.toContainText('Tank Information');
      await expect(picture).toHaveAttribute('data-captions', behind);
      await expect(page.getByRole('dialog', { name: 'Tank information' })).toHaveCount(0);
      await holdAndLift(page, paused.getByRole('button', { name: 'PLAY', exact: true }), () =>
        expect(caption).toContainText('Continue Playing'),
      );
      await expect(paused).toBeVisible();
      await info.tap();
      await expect(page.getByRole('dialog', { name: 'Tank information' })).toBeVisible();
      expect(errors).toEqual([]);
    });

    test('the minimap: hold says what a tap does, and does not do it', async ({ page }) => {
      const errors = watchForPageErrors(page);
      await beginRun(page);
      const map = page.getByRole('button', { name: 'Change map size' }),
        words = page.locator('.map-held-hint');
      await holdAndLift(page, map, async () => {
        await expect(words).toHaveText('Map: Compact. Click to cycle compact, large, and hidden.');
        const box = (await words.boundingBox())!;
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(phone.width);
        // Off the map: it starts where the button does and is 94 stage pixels high when compact.
        const button = (await map.boundingBox())!,
          scale = button.height / (await map.evaluate((node: HTMLElement) => node.offsetHeight));
        expect(box.y).toBeGreaterThanOrEqual(button.y + 94 * scale);
      });
      await expect(words).toHaveCount(0);
      await expect(map).toHaveAttribute('aria-expanded', 'false');
      await map.tap();
      await expect(map).toHaveAttribute('aria-expanded', 'true');
      expect(errors).toEqual([]);
    });
  });
}

test.describe('a finger on the field', () => {
  test.use({
    viewport: { width: 844, height: 390 },
    screen: { width: 844, height: 390 },
    isMobile: true,
    hasTouch: true,
  });

  test('stays a stick however long it rests: the field is no hint target', async ({ page }) => {
    const errors = watchForPageErrors(page);
    await beginRun(page);
    // The aim stick's half: held, it fires.
    const canvas = page.locator('.game-canvas canvas'),
      session = await page.context().newCDPSession(page);
    await expect(canvas).toBeVisible();
    await session.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [{ x: 650, y: 150 }],
    });
    await page.waitForTimeout(HOLD_MS + 400);
    await expect(page.locator('.touch-sticks .touch-stick-ring:visible')).toHaveCount(1);
    await expect(page.locator('.map-held-hint')).toHaveCount(0);
    await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    expect(errors).toEqual([]);
  });
});

test('with a mouse a long press still acts', async ({ page }) => {
  await page.goto('/');
  await passStartScreen(page);
  await waitForMainMenu(page);
  await page.getByRole('button', { name: 'Settings', exact: true }).hover();
  await expect(page.locator('.menu-rollover-caption')).toContainText('Settings');
  await page.mouse.down();
  await page.waitForTimeout(HOLD_MS + 400);
  await page.mouse.up();
  await expect(page.getByRole('dialog', { name: 'Settings' })).toBeVisible();
});
