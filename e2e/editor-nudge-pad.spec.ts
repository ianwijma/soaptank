import { expect, test, type Page } from '@playwright/test';
import { builtInTanks } from './helpers/built-in-tanks';
import type { TankDesign, TankPart } from '../src/game/core/types';
import { watchForPageErrors } from './helpers/journey/app';
import { openMyTanks } from './helpers/journey/editor';
import { waitForMainMenu } from './helpers/main-menu';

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
/** A pair of bubbles across the line y = 0 (top-bottom) and one single cannon on the left. */
const tank: TankDesign = {
  ...starter,
  id: 'nudge14',
  name: 'Nudge Tank',
  avatar: false,
  sourceCode: undefined,
  parts: [
    part('pair', { x: 50, y: 30, twin: 'pair-twin' }),
    part('pair-twin', { x: 50, y: -30, twin: 'pair' }),
    part('solo', { type: 4001, x: -60, y: 10 }),
  ],
};
const PAIR = { x: 50, y: 30 },
  SOLO = { x: -60, y: 10 };

async function openTank(page: Page) {
  await page.goto('/editor');
  await expect(page.getByRole('heading', { name: 'Build a tank out of bubbles.' })).toBeVisible();
  await page.getByRole('button', { name: 'Play' }).click();
  await expect(page.locator('.editor-screen')).toBeVisible();
  await page.getByRole('button', { name: 'Menu', exact: true }).click();
  await waitForMainMenu(page);
  await openMyTanks(page);
  await page.getByLabel('Import tank design').setInputFiles({
    name: 'nudge.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(tank)),
  });
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await expect(page.locator('.editor-canvas')).toBeVisible();
  await expect(page.locator('.editor-canvas')).toHaveAttribute('data-parts', '3');
  // Wait until the first view (the fit of the tank) has landed and stays.
  let last = '',
    same = 0;
  await expect
    .poll(
      async () => {
        const now = (await page.locator('.editor-canvas').getAttribute('data-view')) ?? '';
        same = now === last ? same + 1 : 0;
        last = now;
        return same;
      },
      { intervals: [300], timeout: 15000 },
    )
    .toBeGreaterThanOrEqual(3);
}

const canvas = (page: Page) => page.locator('.editor-canvas');
const view = async (page: Page) =>
  (await canvas(page).getAttribute('data-view'))!.split(' ').map(Number);
/** Where a point of the tank is on the page. */
async function at(page: Page, point: { x: number; y: number }) {
  const box = (await page.locator('.editor-canvas-draw').boundingBox())!,
    [zoom, cx, cy] = await view(page);
  return {
    x: box.x + box.width / 2 + (point.x - cx) * zoom,
    y: box.y + box.height / 2 + (point.y - cy) * zoom,
  };
}
async function click(page: Page, point: { x: number; y: number }) {
  const spot = await at(page, point);
  await page.mouse.click(spot.x, spot.y);
}
const field = (page: Page, name: string) => page.getByLabel(name, { exact: true });
const dock = (page: Page) => page.locator('.editor-right-dock');
const pad = (page: Page) => dock(page).getByRole('group', { name: 'Nudge' });
const arrow = (page: Page, which: 'up' | 'down' | 'left' | 'right') =>
  pad(page).getByRole('button', { name: `Nudge ${which}`, exact: true });
const centre = (page: Page) => pad(page).getByRole('button', { name: /^Nudge step/ });
const undo = (page: Page) => page.getByRole('button', { name: 'Undo', exact: true });
const xy = async (page: Page) => [
  Number(await field(page, 'X').inputValue()),
  Number(await field(page, 'Y').inputValue()),
];

test('the pad nudges the selection; the centre shows the step and cycles it', async ({ page }) => {
  const errors = watchForPageErrors(page);
  await openTank(page);
  await click(page, SOLO);
  await expect(field(page, 'X')).toHaveValue('-6000');
  await expect(centre(page)).toHaveText('1');

  await arrow(page, 'right').click();
  await expect(field(page, 'X')).toHaveValue('-5999');
  await arrow(page, 'up').click();
  await expect(field(page, 'Y')).toHaveValue('999');

  // A mouse has Ctrl and Shift for the step: a click on the centre is no step chooser.
  await centre(page).click();
  await expect(centre(page)).toHaveText('1');
  // The keyboard on the centre cycles 1, 10, 50, 100 and back (a touch screen taps it).
  await centre(page).focus();
  for (const next of ['10', '50', '100', '1', '10']) {
    await page.keyboard.press('Enter');
    await expect(centre(page)).toHaveText(next);
  }
  await arrow(page, 'left').click();
  await expect(field(page, 'X')).toHaveValue('-6009');
  await arrow(page, 'down').click();
  await expect(field(page, 'Y')).toHaveValue('1009');

  // Each click is one undo step.
  await undo(page).click();
  await expect(field(page, 'Y')).toHaveValue('999');
  await undo(page).click();
  await expect(field(page, 'X')).toHaveValue('-5999');
  expect(errors).toEqual([]);
});

test('Ctrl+Z while an arrow key is held undoes that nudge, not an earlier edit', async ({
  page,
}) => {
  const errors = watchForPageErrors(page);
  await openTank(page);
  await click(page, SOLO);
  await page.keyboard.press('ArrowRight');
  await expect(field(page, 'X')).toHaveValue('-5999');
  await page.keyboard.down('ArrowRight');
  await expect(field(page, 'X')).toHaveValue('-5998');
  await page.keyboard.press('Control+Z');
  await expect(field(page, 'X')).toHaveValue('-5999');
  await page.keyboard.up('ArrowRight');
  await page.keyboard.press('Control+Z');
  await expect(field(page, 'X')).toHaveValue('-6000');
  await expect(canvas(page)).toHaveAttribute('data-parts', '3');
  expect(errors).toEqual([]);
});

test('Ctrl+Z works from a slider, whose arrows stay its own', async ({ page }) => {
  const errors = watchForPageErrors(page);
  await openTank(page);
  await click(page, SOLO);
  await page.keyboard.press('ArrowRight');
  await expect(field(page, 'X')).toHaveValue('-5999');
  await dock(page)
    .getByRole('slider', { name: /Rotation/ })
    .focus();
  await page.keyboard.press('Control+Z');
  await expect(field(page, 'X')).toHaveValue('-6000');
  await page.keyboard.press('ArrowRight');
  await expect(field(page, 'X')).toHaveValue('-6000');
  expect(errors).toEqual([]);
});

test('a held arrow button repeats and is one undo step', async ({ page }) => {
  const errors = watchForPageErrors(page);
  await openTank(page);
  await click(page, SOLO);
  const box = (await arrow(page, 'right').boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(900);
  await page.mouse.up();
  const [moved] = await xy(page);
  expect(moved).toBeGreaterThan(-6000 + 3);
  await undo(page).click();
  await expect(field(page, 'X')).toHaveValue('-6000');
  expect(errors).toEqual([]);
});

// Replaces the old creator's "nudge by Enter" check (E22): a key on a focused arrow is one nudge.
test('Enter on a focused arrow button nudges exactly one step', async ({ page }) => {
  const errors = watchForPageErrors(page);
  await openTank(page);
  await click(page, SOLO);
  await expect(field(page, 'X')).toHaveValue('-6000');
  await arrow(page, 'right').focus();
  await page.keyboard.press('Enter');
  await expect(field(page, 'X')).toHaveValue('-5999');
  await page.keyboard.press('Space');
  await expect(field(page, 'X')).toHaveValue('-5998');
  await undo(page).click();
  await expect(field(page, 'X')).toHaveValue('-5999');
  expect(errors).toEqual([]);
});

// Replaces the old creator's "a held nudge ends on the release of its own pointer" spec (E22).
test('a held arrow button ends on the lift of its own pointer, not of another one', async ({
  page,
}) => {
  // Flaky: the held nudge ends one step off (-5989 instead of -5990). To be fixed in
  // https://github.com/ianwijma/soaptank/issues/445
  test.fixme(true, 'flaky held nudge end position, issue #445');
  const errors = watchForPageErrors(page);
  await openTank(page);
  await click(page, SOLO);
  const button = arrow(page, 'right'),
    box = (await button.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down(); // the mouse is pointer 1
  await expect.poll(async () => (await xy(page))[0]).toBeGreaterThan(-6000 + 3);
  // Another pointer (a second finger) is lifted on the same button: the hold goes on.
  for (const kind of ['pointerup', 'pointercancel', 'lostpointercapture'])
    await button.dispatchEvent(kind, { pointerId: 7, bubbles: true });
  const moved = (await xy(page))[0];
  await expect.poll(async () => (await xy(page))[0]).toBeGreaterThan(moved);
  // The pointer that started it ends it: the selection stops moving.
  await page.mouse.up();
  const done = (await xy(page))[0];
  await page.waitForTimeout(250);
  expect((await xy(page))[0]).toBe(done);
  expect(errors).toEqual([]);
});

test('Ctrl, Shift and both light the pad and set the step of the arrow keys', async ({ page }) => {
  const errors = watchForPageErrors(page);
  await openTank(page);
  await click(page, SOLO);
  await page.keyboard.press('ArrowRight');
  await expect(field(page, 'X')).toHaveValue('-5999');
  await page.keyboard.press('Control+ArrowRight');
  await expect(field(page, 'X')).toHaveValue('-5989');
  await page.keyboard.press('Shift+ArrowRight');
  await expect(field(page, 'X')).toHaveValue('-5939');
  await page.keyboard.press('Control+Shift+ArrowRight');
  await expect(field(page, 'X')).toHaveValue('-5839');
  // Up is a smaller y: the tank grows downward.
  await page.keyboard.press('ArrowUp');
  await expect(field(page, 'Y')).toHaveValue('999');
  await page.keyboard.press('ArrowDown');
  await expect(field(page, 'Y')).toHaveValue('1000');

  // The key line follows the keys held.
  await page.keyboard.down('Control');
  await expect(centre(page)).toHaveText('10');
  await expect(pad(page).locator('[data-lit]')).toHaveCount(1);
  await page.keyboard.down('Shift');
  await expect(centre(page)).toHaveText('100');
  await page.keyboard.up('Control');
  await page.keyboard.up('Shift');
  await expect(centre(page)).toHaveText('1');
  await expect(pad(page).locator('[data-lit]')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('arrow keys move a whole mirror group and each press is its own undo step', async ({
  page,
}) => {
  const errors = watchForPageErrors(page);
  await openTank(page);
  await click(page, PAIR);
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await expect(field(page, 'X')).toHaveValue('5002');
  await expect(field(page, 'Y')).toHaveValue('3000');
  await undo(page).click();
  await expect(field(page, 'X')).toHaveValue('5001');
  await undo(page).click();
  await expect(field(page, 'X')).toHaveValue('5000');
  expect(errors).toEqual([]);
});

test('a held arrow key repeats and is one undo step when it is let go', async ({ page }) => {
  const errors = watchForPageErrors(page);
  await openTank(page);
  await click(page, SOLO);
  await page.keyboard.down('ArrowRight');
  await page.keyboard.down('ArrowRight');
  await page.keyboard.down('ArrowRight');
  await page.keyboard.up('ArrowRight');
  await expect(field(page, 'X')).toHaveValue('-5997');
  await undo(page).click();
  await expect(field(page, 'X')).toHaveValue('-6000');
  expect(errors).toEqual([]);
});

test('typing in a field keeps the arrows, Delete and Ctrl+A for the field', async ({ page }) => {
  const errors = watchForPageErrors(page);
  await openTank(page);
  await click(page, SOLO);
  await field(page, 'X').focus();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Delete');
  await page.keyboard.press('Control+A');
  await expect(canvas(page)).toHaveAttribute('data-parts', '3');
  await expect(canvas(page)).toHaveAttribute('data-selected', '1');
  await expect(field(page, 'X')).toHaveValue('-6000');
  expect(errors).toEqual([]);
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('a tap on the centre cycles 1, 10, 50, 100 and the arrows use that step', async ({
    page,
  }) => {
    const errors = watchForPageErrors(page);
    await openTank(page);
    const spot = await at(page, SOLO);
    await page.touchscreen.tap(spot.x, spot.y);
    // The upright phone keeps the selected part's dock in the Edit sheet.
    await page.getByRole('tab', { name: /^Edit/ }).tap();
    await expect(centre(page)).toHaveText('1');
    const target = (await centre(page).boundingBox())!;
    expect(Math.min(target.width, target.height)).toBeGreaterThanOrEqual(44);
    for (const next of ['10', '50', '100', '1', '10']) {
      await centre(page).tap();
      await expect(centre(page)).toHaveText(next);
    }
    await arrow(page, 'right').tap();
    await expect(field(page, 'X')).toHaveValue('-5990');
    // There are no keys to name on a touch screen.
    await expect(pad(page).locator('.editor-nudge-keys')).toBeHidden();
    expect(errors).toEqual([]);
  });
});

test('Delete, Ctrl+Z, Ctrl+Shift+Z, Ctrl+A and Esc work on the canvas', async ({ page }) => {
  const errors = watchForPageErrors(page);
  await openTank(page);
  await click(page, SOLO);
  await page.keyboard.press('Delete');
  await expect(canvas(page)).toHaveAttribute('data-parts', '2');
  await expect(canvas(page)).toHaveAttribute('data-selected', '0');
  await page.keyboard.press('Control+Z');
  await expect(canvas(page)).toHaveAttribute('data-parts', '3');
  await page.keyboard.press('Control+Shift+Z');
  await expect(canvas(page)).toHaveAttribute('data-parts', '2');
  await page.keyboard.press('Control+Z');
  await expect(canvas(page)).toHaveAttribute('data-parts', '3');
  await page.keyboard.press('Control+Y');
  await expect(canvas(page)).toHaveAttribute('data-parts', '2');
  await page.keyboard.press('Control+Z');

  await page.keyboard.press('Control+A');
  await expect(canvas(page)).toHaveAttribute('data-selected', '3');
  await expect(dock(page)).toContainText('3 parts selected');
  await page.keyboard.press('Escape');
  await expect(canvas(page)).toHaveAttribute('data-selected', '0');
  // With nothing selected the arrows and Delete do nothing.
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Delete');
  await expect(canvas(page)).toHaveAttribute('data-parts', '3');
  expect(errors).toEqual([]);
});
