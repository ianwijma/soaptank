import { expect, test, type Page } from '@playwright/test';
import { builtInTanks } from './helpers/built-in-tanks';
import type { TankDesign, TankPart } from '../src/game/core/types';
import { watchForPageErrors } from './helpers/journey/app';
import { openMyTanks } from './helpers/journey/editor';
import { waitForMainMenu } from './helpers/main-menu';

// The new editor on a phone held upright (docs/v2-plan.md, section 8 step 9, row E17; decisions
// 20, 21, 36, 46, 49): top bar with a menu, the two bars, the canvas with a Fit button and no
// mini-map, a tab bar (Parts, Placed, Edit, Stats) that opens sheets with every desktop feature.
test.describe.configure({ mode: 'parallel' });

const data = builtInTanks;
const starter: TankDesign = data.avatar_defaults[0];

const part = (key: string, over: Partial<TankPart>): TankPart => ({
  key,
  type: 1001,
  twin: '',
  x: 0,
  y: 0,
  rotation: 0,
  scale: 1,
  radius: 7,
  ...over,
});
/** Back to front: a bubble, a single bubble, a mirror pair of bubbles and a cannon. */
const tank: TankDesign = {
  ...starter,
  id: 'phone17',
  name: 'Phone Tank',
  avatar: false,
  sourceCode: undefined,
  parts: [
    part('bg', { x: -100, y: -80 }),
    part('solo', { x: -60, y: 10 }),
    part('pair', { x: 50, y: 30, twin: 'pair-twin' }),
    part('pair-twin', { x: 50, y: -30, twin: 'pair' }),
    part('gun', { type: 4001, x: 20, y: 90 }),
  ],
};
const SOLO = { x: -60, y: 10 },
  EMPTY = { x: 0, y: -110 };

async function openTank(page: Page) {
  await page.goto('/editor');
  await expect(page.getByRole('heading', { name: 'Build a tank out of bubbles.' })).toBeVisible();
  await page.getByRole('button', { name: 'Play' }).click();
  await expect(page.locator('.editor-screen')).toBeVisible();
  await page.getByRole('button', { name: 'Menu', exact: true }).click();
  await waitForMainMenu(page);
  await openMyTanks(page);
  await page.getByLabel('Import tank design').setInputFiles({
    name: 'phone.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(tank)),
  });
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await expect(canvas(page)).toBeVisible();
  await expect(canvas(page)).toHaveAttribute('data-parts', String(tank.parts.length));
  // The first view (the fit of the tank) lands once the canvas has a size: wait until it stays.
  let last = '',
    same = 0;
  await expect
    .poll(
      async () => {
        const now = (await canvas(page).getAttribute('data-view')) ?? '';
        same = now === last ? same + 1 : 0;
        last = now;
        return same;
      },
      { intervals: [300], timeout: 15000 },
    )
    .toBeGreaterThanOrEqual(3);
}

const canvas = (page: Page) => page.locator('.editor-canvas');
const tab = (page: Page, name: string) => page.getByRole('tab', { name: new RegExp(`^${name}`) });
const sheet = (page: Page) => page.locator('.editor-phone-sheet');
const undo = (page: Page) => page.getByRole('button', { name: 'Undo', exact: true });
const field = (page: Page, name: string) => page.getByLabel(name, { exact: true });
const row = (page: Page, key: string) => page.locator(`.editor-row[data-key="${key}"]`);
const order = (page: Page) =>
  page.locator('.editor-row').evaluateAll((rows) => rows.map((r) => r.getAttribute('data-key')));
const box = async (locator: ReturnType<Page['locator']>) => {
  const rect = await locator.boundingBox();
  if (!rect) throw new Error('not shown');
  return { ...rect, right: rect.x + rect.width, bottom: rect.y + rect.height };
};
async function at(page: Page, point: { x: number; y: number }) {
  const rect = (await page.locator('.editor-canvas-draw').boundingBox())!,
    [zoom, cx, cy] = (await canvas(page).getAttribute('data-view'))!.split(' ').map(Number);
  return {
    x: rect.x + rect.width / 2 + (point.x - cx) * zoom,
    y: rect.y + rect.height / 2 + (point.y - cy) * zoom,
  };
}

test.describe('on a phone held upright', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('the layout: top bar, bars, canvas with Fit and no mini-map, sheet, tab bar', async ({
    page,
  }) => {
    const errors = watchForPageErrors(page);
    await openTank(page);
    await expect(page.locator('.editor-screen')).toHaveAttribute('data-phone', '');
    // No dock of the desktop layout.
    await expect(page.locator('.editor-left-dock')).toHaveCount(0);
    await expect(page.locator('.editor-right-dock')).toBeHidden();
    await expect(page.locator('.editor-stats')).toHaveCount(0);

    const top = await box(page.locator('.editor-top')),
      meters = await box(page.locator('.editor-phone-meters')),
      stage = await box(canvas(page)),
      panel = await box(sheet(page)),
      bar = await box(page.locator('.editor-phone-bar'));
    expect(top.bottom).toBeLessThanOrEqual(meters.y + 1);
    expect(meters.bottom).toBeLessThanOrEqual(stage.y + 1);
    expect(stage.bottom).toBeLessThanOrEqual(panel.y + 1);
    expect(panel.bottom).toBeLessThanOrEqual(bar.y + 1);
    expect(bar.bottom).toBeLessThanOrEqual(844);
    expect(stage.height).toBeGreaterThanOrEqual(170);
    const overflow = await page.evaluate(() => {
      const screen = document.querySelector('.editor-screen')!;
      return [screen.scrollWidth - screen.clientWidth, screen.scrollHeight - screen.clientHeight];
    });
    expect(overflow).toEqual([0, 0]);

    // The top bar: Back, the name and the version, Test, the menu. Undo and redo are on the canvas.
    const header = page.getByLabel('Editor tools');
    await expect(header.locator('strong')).toHaveText('Phone Tank');
    await expect(header.getByText('Not published')).toBeVisible();
    await expect(header.getByRole('button', { name: 'Test in arena' })).toBeVisible();
    await expect(header.getByRole('button', { name: 'More' })).toBeVisible();
    await expect(header.getByRole('button', { name: 'Undo' })).toHaveCount(0);
    await expect(canvas(page).getByRole('button', { name: 'Undo' })).toBeVisible();
    await expect(canvas(page).getByRole('button', { name: 'Redo' })).toBeVisible();
    await expect(page.getByRole('meter', { name: 'Gun points' })).toBeVisible();
    await expect(page.getByRole('meter', { name: 'Complexity' })).toBeVisible();

    // The canvas has the Fit button and no mini-map; the mirror pill is there.
    await expect(page.getByRole('button', { name: 'Fit to tank' })).toBeVisible();
    await expect(page.locator('.editor-minimap')).toBeHidden();
    await expect(page.getByRole('button', { name: 'Top-bottom mirror' })).toBeVisible();

    // Four tabs, each a touch target; Parts is open first.
    await expect(page.getByRole('tab')).toHaveCount(4);
    for (const name of ['Parts', 'Placed', 'Edit', 'Stats']) {
      const rect = await box(tab(page, name));
      expect(Math.min(rect.width, rect.height)).toBeGreaterThanOrEqual(44);
    }
    await expect(tab(page, 'Parts')).toHaveAttribute('aria-selected', 'true');
    await expect(sheet(page).getByRole('searchbox', { name: 'Search parts' })).toBeVisible();
    await expect(page.locator('.editor-count')).toHaveText('5');
    expect(errors).toEqual([]);
  });

  test('a tap on a card and then on the canvas places the part; the footer says tap', async ({
    page,
  }) => {
    const errors = watchForPageErrors(page);
    await openTank(page);
    await page.getByRole('button', { name: 'No mirror' }).tap();
    const card = sheet(page).locator('.editor-card:not([aria-disabled])').first();
    await card.tap();
    await expect(card).toHaveAttribute('aria-pressed', 'true');
    await expect(sheet(page).locator('.editor-available-foot')).toContainText(
      'tap the canvas to place',
    );
    // The picked part's details are in the Parts sheet (decision 158), and in the Edit sheet.
    const pickedDetails = sheet(page).getByRole('region', { name: /details$/ });
    await expect(pickedDetails).toBeVisible();
    await expect(pickedDetails).toContainText('Complexity');
    await expect(pickedDetails).toContainText('Description');
    await tab(page, 'Edit').tap();
    await expect(sheet(page).getByRole('region', { name: /details$/ })).toContainText('Complexity');
    await expect(sheet(page)).toContainText('Picked, not placed yet');
    await tab(page, 'Parts').tap();
    const spot = await at(page, EMPTY);
    await page.touchscreen.tap(spot.x, spot.y);
    await expect(canvas(page)).toHaveAttribute('data-parts', '6');
    await expect(page.locator('.editor-count')).toHaveText('6');
    // One undo step takes it away again.
    await undo(page).tap();
    await expect(canvas(page)).toHaveAttribute('data-parts', '5');
    expect(errors).toEqual([]);
  });

  test('a selected part is edited in the Edit sheet: the centre cycles the step', async ({
    page,
  }) => {
    const errors = watchForPageErrors(page);
    await openTank(page);
    const spot = await at(page, SOLO);
    await page.touchscreen.tap(spot.x, spot.y);
    await expect(canvas(page)).toHaveAttribute('data-selected', '1');
    await tab(page, 'Edit').tap();
    await expect(tab(page, 'Edit')).toHaveAttribute('aria-selected', 'true');
    await expect(field(page, 'X')).toHaveValue('-6000');
    // The selected part's details lead the sheet, above the controls (decision 158).
    await expect(sheet(page).getByRole('region', { name: 'Small Bubble details' })).toContainText(
      'ComplexityAdds 1 BP',
    );
    const pad = sheet(page).getByRole('group', { name: 'Nudge' }),
      centre = pad.getByRole('button', { name: /^Nudge step/ });
    await expect(centre).toHaveText('1');
    for (const next of ['10', '50', '100', '1']) {
      await centre.tap();
      await expect(centre).toHaveText(next);
    }
    await centre.tap();
    await pad.getByRole('button', { name: 'Nudge right', exact: true }).tap();
    await expect(field(page, 'X')).toHaveValue('-5990');
    // Rotation and scale have their sliders in the same sheet.
    await expect(sheet(page).getByRole('slider', { name: 'Rotation' })).toBeVisible();
    await expect(sheet(page).getByRole('slider', { name: 'Scale' })).toBeVisible();
    // The hit size is there too, below them, and a typed percent reaches the canvas as a ring.
    await expect(sheet(page).getByRole('slider', { name: 'Hit size' })).toBeAttached();
    await field(page, 'Hit size in percent').scrollIntoViewIfNeeded();
    await expect(field(page, 'Hit size in percent')).toBeVisible();
    await field(page, 'Hit size in percent').fill('200');
    await field(page, 'Hit size in percent').blur();
    await expect(field(page, 'Hit size in percent')).toHaveValue('200');
    await expect(canvas(page)).toHaveAttribute('data-hit-rings', '1');
    expect(errors).toEqual([]);
  });

  test('the Placed sheet has no hint line about press and hold or right-click (decision 190)', async ({
    page,
  }) => {
    const errors = watchForPageErrors(page);
    await openTank(page);
    await tab(page, 'Placed').tap();
    await expect(sheet(page).locator('.editor-placed')).toBeVisible();
    await expect(sheet(page).locator('.editor-placed')).not.toContainText(/press and hold/i);
    await expect(sheet(page).locator('.editor-placed')).not.toContainText(/right-click/i);
    // The other help line is still there: the paragraph was shortened, not removed.
    await expect(sheet(page).locator('.editor-placed')).toContainText(
      'Ctrl-click or Shift-click selects several.',
    );
    expect(errors).toEqual([]);
  });

  test('the Placed sheet: press and hold opens the five-item menu, a part is sent to the top', async ({
    page,
  }) => {
    const errors = watchForPageErrors(page);
    await openTank(page);
    await tab(page, 'Placed').tap();
    await expect(sheet(page).locator('.editor-placed')).toBeVisible();
    // Front first: the cannon, the pair, the single bubble, the bubble.
    expect(await order(page)).toEqual(['gun', 'pair', 'solo', 'bg']);
    await row(page, 'solo').scrollIntoViewIfNeeded();
    const target = await box(row(page, 'solo').locator('.editor-row-main')),
      x = target.x + target.width / 2,
      y = target.y + target.height / 2;
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    await page.waitForTimeout(800);
    const menu = page.getByRole('menu');
    await expect(menu).toHaveAttribute('data-sheet', 'true');
    // The finger leaves (as a cancel: a lifted finger would be sent on as a click, which a real
    // press and hold is not, onto the menu that now lies where the row was).
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
    await expect(menu).toBeVisible();
    await expect(menu.getByRole('menuitem')).toHaveText([
      'Send to top',
      'Send to bottom',
      'Move up one',
      'Move down one',
      'Delete',
    ]);
    await menu.getByRole('menuitem', { name: 'Send to top', exact: true }).tap();
    expect(await order(page)).toEqual(['solo', 'gun', 'pair', 'bg']);
    expect(errors).toEqual([]);
  });

  test('the Stats sheet lists the overview; a tap on the open tab folds the sheet away', async ({
    page,
  }) => {
    const errors = watchForPageErrors(page);
    await openTank(page);
    await tab(page, 'Stats').tap();
    for (const name of [
      'Tier',
      'Health',
      'Speed',
      'Turn rate',
      'Size / next tier',
      'Usable from level',
      'Difficulty',
    ])
      await expect(
        sheet(page).locator('.editor-facts').getByText(name, { exact: true }),
      ).toBeVisible();
    const before = await box(canvas(page));
    await tab(page, 'Stats').tap();
    await expect(sheet(page)).toBeHidden();
    await expect(tab(page, 'Stats')).toHaveAttribute('aria-expanded', 'false');
    expect((await box(canvas(page))).height).toBeGreaterThan(before.height + 100);
    // The tab bar stays at the bottom.
    expect((await box(page.locator('.editor-phone-bar'))).bottom).toBeLessThanOrEqual(844);
    await tab(page, 'Parts').tap();
    await expect(sheet(page)).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('the menu holds Save, Enter tank code, Share and Publish', async ({ page }) => {
    const errors = watchForPageErrors(page);
    await openTank(page);
    const more = page.getByRole('button', { name: 'More' });
    await more.tap();
    const menu = page.getByRole('menu', { name: 'More' });
    await expect(menu.getByRole('menuitem')).toHaveText([
      'Save',
      'Enter tank code',
      'Share',
      'Publish',
    ]);
    // The animation switch (decision 156) is the menu's one checkable item, off at first.
    const animation = menu.getByRole('menuitemcheckbox', { name: 'Animation' });
    await expect(animation).toHaveAttribute('aria-checked', 'false');
    expect((await box(animation)).height).toBeGreaterThanOrEqual(44);
    // All of them work: Publish is the workshop's (workstream G, G3; `e2e/publish.spec.ts`).
    await expect(menu.getByRole('menuitem', { name: 'Save' })).toBeEnabled();
    await expect(menu.getByRole('menuitem', { name: 'Publish' })).toBeEnabled();
    for (const item of await menu.getByRole('menuitem').all())
      expect((await box(item)).height).toBeGreaterThanOrEqual(44);
    // Escape closes it and gives the focus back.
    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
    await expect(more).toBeFocused();

    await more.tap();
    await page.getByRole('menuitem', { name: 'Enter tank code' }).tap();
    await expect(page.getByRole('dialog', { name: 'Enter tank code' })).toBeVisible();
    await expect(menu).toHaveCount(0);
    await page.getByRole('button', { name: 'Close' }).first().tap();

    await more.tap();
    await page.getByRole('menuitem', { name: 'Share' }).tap();
    await expect(page.getByRole('dialog', { name: 'Share tank' })).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('a tap outside the menu closes it', async ({ page }) => {
    const errors = watchForPageErrors(page);
    await openTank(page);
    await page.getByRole('button', { name: 'More' }).tap();
    await expect(page.getByRole('menu', { name: 'More' })).toBeVisible();
    // The menu lies over the right of the bars; the left of them is outside it.
    await page.locator('.editor-phone-meters').tap({ position: { x: 12, y: 12 } });
    await expect(page.getByRole('menu', { name: 'More' })).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  // A touch laptop has a mouse too: a press elsewhere closes what a tap opened.
  test('a mouse press outside the menu closes it as well', async ({ page }) => {
    const errors = watchForPageErrors(page);
    await openTank(page);
    await page.getByRole('button', { name: 'More' }).tap();
    await expect(page.getByRole('menu', { name: 'More' })).toBeVisible();
    const target = (await page.locator('.editor-phone-meters').boundingBox())!;
    await page.mouse.click(target.x + 12, target.y + 12);
    await expect(page.getByRole('menu', { name: 'More' })).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  // Some browsers, iPhone Safari among them, do not focus a button that is tapped. What a tap
  // shows must not lean on focus to stay (it guards `useTapAway`, which the tap-hints specs of
  // the old viewer covered, E22a).
  test('the menu opens and closes on taps in a browser that does not focus a tapped button', async ({
    page,
  }) => {
    const errors = watchForPageErrors(page);
    await page.addInitScript(() =>
      document.addEventListener(
        'mousedown',
        (event) => {
          if ((event.target as Element).closest('button')) event.preventDefault();
        },
        true,
      ),
    );
    await openTank(page);
    const more = page.getByRole('button', { name: 'More' }),
      menu = page.getByRole('menu', { name: 'More' });
    await more.tap();
    await expect(menu).toBeVisible();
    await page.locator('.editor-phone-meters').tap({ position: { x: 12, y: 12 } });
    await expect(menu).toHaveCount(0);
    await more.tap();
    await expect(menu).toBeVisible();
    expect(errors).toEqual([]);
  });
});

test.describe('the menu and the editor keys, on a phone held upright', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('Escape and the arrows in the menu are the menu’s: the selection stays and does not move', async ({
    page,
  }) => {
    const errors = watchForPageErrors(page);
    await openTank(page);
    const spot = await at(page, SOLO);
    await page.touchscreen.tap(spot.x, spot.y);
    await expect(canvas(page)).toHaveAttribute('data-selected', '1');
    const more = page.getByRole('button', { name: 'More' });
    await more.tap();
    const menu = page.getByRole('menu', { name: 'More' });
    // The first item that works has the focus.
    await expect(menu.getByRole('menuitem', { name: 'Save' })).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(menu.getByRole('menuitem', { name: 'Enter tank code' })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
    await expect(more).toBeFocused();
    await expect(canvas(page)).toHaveAttribute('data-selected', '1');
    // Nothing was nudged (the part's dock is in the hidden Edit sheet).
    await expect(field(page, 'X')).toHaveValue('-6000');
    // On the closed button an arrow opens the menu and does not nudge either; Tab closes it.
    await page.keyboard.press('ArrowDown');
    await expect(menu).toBeVisible();
    await page.keyboard.press('Tab');
    await expect(menu).toHaveCount(0);
    await expect(field(page, 'X')).toHaveValue('-6000');
    await expect(field(page, 'Y')).toHaveValue('1000');
    // With the menu closed, Escape is the editor's again and clears the selection.
    await more.focus();
    await page.keyboard.press('Escape');
    await expect(canvas(page)).toHaveAttribute('data-selected', '0');
    expect(errors).toEqual([]);
  });

  test('turning the phone swaps the layout and keeps the build and the selection', async ({
    page,
  }) => {
    const errors = watchForPageErrors(page);
    await openTank(page);
    const spot = await at(page, SOLO);
    await page.touchscreen.tap(spot.x, spot.y);
    await expect(canvas(page)).toHaveAttribute('data-selected', '1');
    await page.setViewportSize({ width: 844, height: 390 });
    await expect(page.locator('.editor-screen')).not.toHaveAttribute('data-phone', '');
    await expect(page.locator('.editor-left-dock')).toBeVisible();
    await expect(canvas(page)).toHaveAttribute('data-parts', String(tank.parts.length));
    await expect(canvas(page)).toHaveAttribute('data-selected', '1');
    await expect(field(page, 'X')).toHaveValue('-6000');
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.locator('.editor-screen')).toHaveAttribute('data-phone', '');
    await expect(page.locator('.editor-left-dock')).toHaveCount(0);
    await expect(canvas(page)).toHaveAttribute('data-selected', '1');
    await tab(page, 'Edit').tap();
    await expect(field(page, 'X')).toHaveValue('-6000');
    expect(errors).toEqual([]);
  });
});

test.describe('a phone turned sideways', () => {
  test.use({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true });

  test('keeps the desktop docks, not the phone layout', async ({ page }) => {
    const errors = watchForPageErrors(page);
    await page.goto('/editor');
    await page.getByRole('button', { name: 'Play' }).click();
    await expect(page.locator('.editor-screen')).toBeVisible();
    await expect(page.locator('.editor-screen')).not.toHaveAttribute('data-phone', '');
    await expect(page.locator('.editor-left-dock')).toBeVisible();
    await expect(page.locator('.editor-phone-bar')).toHaveCount(0);
    expect(errors).toEqual([]);
  });
});
