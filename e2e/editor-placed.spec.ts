import { expect, test, type Page } from '@playwright/test';
import { builtInTanks } from './helpers/built-in-tanks';
import type { TankDesign, TankPart } from '../src/game/core/types';
import { watchForPageErrors } from './helpers/journey/app';
import { openMyTanks, readEditorParts } from './helpers/journey/editor';
import { waitForMainMenu } from './helpers/main-menu';
import { useDropLook, useRealPictures } from './helpers/photoreal';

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
const tankOf = (parts: TankPart[]): TankDesign => ({
  ...starter,
  id: 'placed15',
  name: 'Placed Tank',
  avatar: false,
  sourceCode: undefined,
  parts,
});
/**
 * Back to front: a bubble, a single bubble, a mirror pair of big bubbles (across y = 0) and a
 * cannon lying on the lower copy of the pair, so the draw order shows where they overlap.
 */
const overlap = tankOf([
  part('bg', { x: -100, y: -80 }),
  part('solo', { x: -60, y: 10 }),
  part('pair', { x: 50, y: 30, scale: 2, twin: 'pair-twin' }),
  part('pair-twin', { x: 50, y: -30, scale: 2, twin: 'pair' }),
  part('over', { type: 4001, x: 50, y: -30 }),
]);
/** Where the cannon and the copy overlap, on the tank. */
const SPOT = { x: 50, y: -30 };

async function openTank(page: Page, tank: TankDesign) {
  await page.goto('/editor');
  await expect(page.getByRole('heading', { name: 'Build a tank out of bubbles.' })).toBeVisible();
  await page.getByRole('button', { name: 'Play' }).click();
  await expect(page.locator('.editor-screen')).toBeVisible();
  await page.getByRole('button', { name: 'Menu', exact: true }).click();
  await waitForMainMenu(page);
  await openMyTanks(page);
  await page.getByLabel('Import tank design').setInputFiles({
    name: 'placed.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(tank)),
  });
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await expect(page.locator('.editor-canvas')).toBeVisible();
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
  await page.getByRole('tab', { name: /^Placed/ }).click();
  await expect(page.locator('.editor-placed')).toBeVisible();
}

const canvas = (page: Page) => page.locator('.editor-canvas');
const row = (page: Page, key: string) => page.locator(`.editor-row[data-key="${key}"]`);
const order = (page: Page) =>
  page.locator('.editor-row').evaluateAll((rows) => rows.map((r) => r.getAttribute('data-key')));
const undo = (page: Page) => page.getByRole('button', { name: 'Undo', exact: true });
const menu = (page: Page) => page.getByRole('menu');
const item = (page: Page, name: string) => menu(page).getByRole('menuitem', { name, exact: true });

async function view(page: Page) {
  return (await canvas(page).getAttribute('data-view'))!.split(' ').map(Number);
}
/** Where a point of the tank is on the page. */
async function at(page: Page, point: { x: number; y: number }) {
  const box = (await page.locator('.editor-canvas-draw').boundingBox())!,
    [zoom, cx, cy] = await view(page);
  return {
    x: box.x + box.width / 2 + (point.x - cx) * zoom,
    y: box.y + box.height / 2 + (point.y - cy) * zoom,
  };
}
/** The colour the canvas shows at a point of the tank, with nothing selected (a selection tints). */
async function pixel(page: Page, point: { x: number; y: number }) {
  const empty = await at(page, { x: 0, y: 120 });
  await page.mouse.click(empty.x, empty.y);
  await expect(canvas(page)).toHaveAttribute('data-selected', '0');
  const spot = await at(page, point);
  return page.evaluate(({ x, y }) => {
    const element = document.querySelector<HTMLCanvasElement>('.editor-canvas-draw')!,
      box = element.getBoundingClientRect(),
      px = Math.round(((x - box.left) * element.width) / box.width),
      py = Math.round(((y - box.top) * element.height) / box.height);
    return Array.from(element.getContext('2d')!.getImageData(px, py, 1, 1).data).join(',');
  }, spot);
}

test('the list shows the front first with names, counts and a mirror mark; search narrows it', async ({
  page,
}) => {
  const errors = watchForPageErrors(page);
  await openTank(page, tankOf([...overlap.parts, part('far', { x: 1500, y: 0 })]));
  await expect(page.locator('.editor-count')).toHaveText('6');
  // One row for the pair: five rows for six parts, the part drawn last first.
  expect(await order(page)).toEqual(['far', 'over', 'pair', 'solo', 'bg']);
  await expect(row(page, 'over')).toContainText('Basic Cannon');
  await expect(row(page, 'over')).toContainText('5000, -3000');
  await expect(row(page, 'pair')).toContainText('Small Bubble');
  // The counts of the member drawn first; the mark names its copy.
  await expect(row(page, 'pair')).toContainText('5000, 3000');
  await expect(row(page, 'pair')).toContainText('with 1 mirror copy');
  await expect(row(page, 'solo')).not.toContainText('mirror copy');
  // Past the edge: the row says so.
  await expect(row(page, 'far')).toContainText('past the edge');
  await expect(row(page, 'bg')).not.toContainText('past the edge');
  await expect(page.locator('.editor-placed-order').first()).toContainText('Front');
  await expect(page.locator('.editor-placed-order').last()).toContainText('Back');

  const search = page.getByLabel('Search placed parts');
  await search.fill('cannon');
  expect(await order(page)).toEqual(['over']);
  await search.fill('zzz');
  await expect(page.locator('.editor-placed-list')).toContainText('No placed part matches “zzz”.');
  await search.fill('');
  expect(await order(page)).toHaveLength(5);
  expect(errors).toEqual([]);
});

// Decision 190 (the hint decision 159 ruled out): the list does not say how to open the menu. The
// right-click and the press and hold themselves keep working (the tests below).
test('the list has no hint line about the menu, and a right-click still opens it (decision 190)', async ({
  page,
}) => {
  const errors = watchForPageErrors(page);
  await openTank(page, overlap);
  const list = page.locator('.editor-placed');
  await expect(list).not.toContainText(/right-click/i);
  await expect(list).not.toContainText(/press and hold/i);
  await expect(list).not.toContainText('for the menu');
  // The line about selecting several and reordering stays.
  await expect(list).toContainText('Ctrl-click or Shift-click selects several.');
  await row(page, 'solo').locator('.editor-row-main').click({ button: 'right' });
  await expect(menu(page)).toBeVisible();
  expect(errors).toEqual([]);
});

test('rows that scroll out of sight in front are counted', async ({ page }) => {
  const errors = watchForPageErrors(page);
  const many = Array.from({ length: 30 }, (_, i) =>
    part(`m${i}`, { x: -170 + (i % 10) * 34, y: -80 + Math.floor(i / 10) * 40 }),
  );
  await openTank(page, tankOf(many));
  await expect(page.locator('.editor-placed-more')).toHaveCount(0);
  await page.locator('.editor-placed-scroll').evaluate((el) => (el.scrollTop = 100));
  await expect(page.locator('.editor-placed-more')).toHaveText('2 more in front');
  await page.locator('.editor-placed-scroll').evaluate((el) => (el.scrollTop = 0));
  await expect(page.locator('.editor-placed-more')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('click, Ctrl and Shift select rows and the canvas shows the same parts', async ({ page }) => {
  const errors = watchForPageErrors(page);
  await openTank(page, overlap);
  // A group row selects the whole group: the part and its copy.
  await row(page, 'pair').locator('.editor-row-main').click();
  await expect(canvas(page)).toHaveAttribute('data-selected', '2');
  await expect(row(page, 'pair')).toHaveAttribute('data-selected', 'true');
  await expect(page.locator('.editor-right-dock strong')).toHaveText('Small Bubble');
  await row(page, 'solo').locator('.editor-row-main').click();
  await expect(canvas(page)).toHaveAttribute('data-selected', '1');
  await expect(row(page, 'pair')).not.toHaveAttribute('data-selected', 'true');
  // Ctrl adds and takes away.
  await row(page, 'bg')
    .locator('.editor-row-main')
    .click({ modifiers: ['Control'] });
  await expect(canvas(page)).toHaveAttribute('data-selected', '2');
  await row(page, 'solo')
    .locator('.editor-row-main')
    .click({ modifiers: ['Control'] });
  await expect(canvas(page)).toHaveAttribute('data-selected', '1');
  // Shift takes the rows between the last one clicked and this one: over, pair and solo, the
  // pair counting both of its parts.
  await row(page, 'solo').locator('.editor-row-main').click();
  await row(page, 'over')
    .locator('.editor-row-main')
    .click({ modifiers: ['Shift'] });
  await expect(canvas(page)).toHaveAttribute('data-selected', '4');
  await expect(page.locator('.editor-right-dock strong')).toHaveText('4 parts selected');
  // A click on the canvas takes over, and the list follows it.
  const solo = await at(page, { x: -60, y: 10 });
  await page.mouse.click(solo.x, solo.y);
  await expect(canvas(page)).toHaveAttribute('data-selected', '1');
  await expect(row(page, 'solo')).toHaveAttribute('data-selected', 'true');
  await expect(row(page, 'over')).not.toHaveAttribute('data-selected', 'true');
  // A Shift range starts from what the canvas selected last, not from the row clicked before.
  const pair = await at(page, { x: 50, y: 30 });
  await page.mouse.click(pair.x, pair.y);
  await expect(row(page, 'pair')).toHaveAttribute('data-selected', 'true');
  await row(page, 'bg')
    .locator('.editor-row-main')
    .click({ modifiers: ['Shift'] });
  await expect(canvas(page)).toHaveAttribute('data-selected', '4');
  expect(errors).toEqual([]);
});

test('the menu sends a row to the bottom and the draw order shows on the canvas', async ({
  page,
}) => {
  const errors = watchForPageErrors(page);
  // The drawn picture of an old look: the photoreal film draws every gun over the bubbles, as the
  // game does, whatever the order (step 9, decision 290).
  await useDropLook(page);
  await openTank(page, overlap);
  const front = await pixel(page, SPOT);
  expect(await order(page)).toEqual(['over', 'pair', 'solo', 'bg']);

  // A right-click selects the row under it and opens the five items of decision 36.
  await row(page, 'over').click({ button: 'right' });
  await expect(menu(page)).toBeVisible();
  await expect(row(page, 'over')).toHaveAttribute('data-selected', 'true');
  expect(await menu(page).getByRole('menuitem').allInnerTexts()).toEqual([
    'Send to top',
    'Send to bottom',
    'Move up one',
    'Move down one',
    'Delete',
  ]);
  // Already the front row: nothing to do for top and up.
  await expect(item(page, 'Send to top')).toBeDisabled();
  await expect(item(page, 'Move up one')).toBeDisabled();
  await item(page, 'Send to bottom').click();
  await expect(menu(page)).toHaveCount(0);
  expect(await order(page)).toEqual(['pair', 'solo', 'bg', 'over']);
  // The row that was sent keeps its selection.
  await expect(row(page, 'over')).toHaveAttribute('data-selected', 'true');
  // The cannon now lies under the bubble copy: another colour where they overlap.
  const behind = await pixel(page, SPOT);
  expect(behind).not.toEqual(front);

  // Up one at a time: the cannon passes bg, then solo.
  await row(page, 'over').click({ button: 'right' });
  await item(page, 'Move up one').click();
  expect(await order(page)).toEqual(['pair', 'solo', 'over', 'bg']);
  await row(page, 'over').click({ button: 'right' });
  await item(page, 'Move down one').click();
  expect(await order(page)).toEqual(['pair', 'solo', 'bg', 'over']);

  // One undo step each: the last move goes, then the first.
  await undo(page).click();
  expect(await order(page)).toEqual(['pair', 'solo', 'over', 'bg']);
  await undo(page).click();
  await undo(page).click();
  expect(await order(page)).toEqual(['over', 'pair', 'solo', 'bg']);
  expect(await pixel(page, SPOT)).toEqual(front);
  expect(errors).toEqual([]);
});

/**
 * The canvas's pixels in a square of `reach` CSS pixels each way round a point of the tank, once its
 * picture is of the parts as they are now, with nothing selected.
 */
async function patch(page: Page, point: { x: number; y: number }, reach: number) {
  const empty = await at(page, { x: 0, y: 120 });
  await page.mouse.click(empty.x, empty.y);
  await expect(canvas(page)).toHaveAttribute('data-selected', '0');
  await page.evaluate(
    () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
  );
  await expect(page.locator('.editor-canvas-draw')).toHaveAttribute('data-picture', 'ready', {
    timeout: 90000,
  });
  const spot = await at(page, point);
  return page.locator('.editor-canvas-draw').evaluate(
    (node, { x, y, reach }) => {
      const element = node as HTMLCanvasElement,
        box = element.getBoundingClientRect(),
        ratio = element.width / box.width;
      return Array.from(
        element
          .getContext('2d', { willReadFrequently: true })!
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
/** How many pixels of two reads of one patch differ by more than a rounding step. */
const changed = (a: number[], b: number[]) => {
  let count = 0;
  for (let i = 0; i < a.length; i += 4)
    if ([0, 1, 2, 3].some((c) => Math.abs(a[i + c]! - b[i + c]!) > 2)) count++;
  return count;
};

/** Sends the row to the bottom of the draw order, through its menu. */
async function sendToBottom(page: Page, key: string) {
  await row(page, key).click({ button: 'right' });
  await item(page, 'Send to bottom').click();
}

// The same draw orders in the photoreal film, with the real maker: it does what the game does.
test.describe('the draw order in the photoreal film', () => {
  test.describe.configure({ timeout: 180000 });

  test('the order of two overlapping bubbles shows where they overlap', async ({ page }) => {
    const errors = watchForPageErrors(page);
    await useRealPictures(page);
    await openTank(
      page,
      tankOf([
        part('dark', { type: 1103, x: -12, y: 50, scale: 2 }),
        part('light', { type: 1203, x: 12, y: 50, scale: 2 }),
      ]),
    );
    const spot = { x: 0, y: 50 };
    const before = await patch(page, spot, 20);
    // Something is there: the film, not a clear canvas.
    expect(before.filter((value, i) => i % 4 === 3 && value > 40).length).toBeGreaterThan(100);
    await sendToBottom(page, 'light');
    expect(await order(page)).toEqual(['dark', 'light']);
    expect((await readEditorParts(page)).map((p) => p.key)).toEqual(['light', 'dark']);
    expect(changed(before, await patch(page, spot, 20))).toBeGreaterThan(20);
    await undo(page).click();
    expect(await order(page)).toEqual(['light', 'dark']);
    await expect.poll(async () => changed(before, await patch(page, spot, 20))).toBe(0);
    expect(errors).toEqual([]);
  });

  test('a gun lies above the bubbles whatever the order', async ({ page }) => {
    const errors = watchForPageErrors(page);
    await useRealPictures(page);
    await openTank(page, overlap);
    const before = await patch(page, SPOT, 5);
    expect(before.filter((value, i) => i % 4 === 3 && value > 200).length).toBeGreaterThan(50);
    await sendToBottom(page, 'over');
    expect(await order(page)).toEqual(['pair', 'solo', 'bg', 'over']);
    expect((await readEditorParts(page)).map((p) => p.key)[0]).toBe('over');
    // The gun's solid steel is as it was: still on top of the bubble. (Its see-through edges show
    // the bubbles under it, whose film moves a little with their place in the parts.)
    const after = await patch(page, SPOT, 5);
    const solid = (read: number[]) => read.filter((_, i) => before[i - (i % 4) + 3] === 255);
    expect(solid(before).length / 4).toBeGreaterThan(15);
    expect(changed(solid(before), solid(after))).toBe(0);
    expect(errors).toEqual([]);
  });
});

test('a grouped row moves with its copy', async ({ page }) => {
  const errors = watchForPageErrors(page);
  // As above: only an old look's drawing shows which part lies over which.
  await useDropLook(page);
  await openTank(page, overlap);
  const front = await pixel(page, SPOT);
  // The pair goes to the front: its lower copy now lies over the cannon, not only the pair's own
  // first part.
  await row(page, 'pair').click({ button: 'right' });
  await item(page, 'Send to top').click();
  expect(await order(page)).toEqual(['pair', 'over', 'solo', 'bg']);
  expect(await pixel(page, SPOT)).not.toEqual(front);
  await expect(canvas(page)).toHaveAttribute('data-parts', '5');
  expect(errors).toEqual([]);
});

test('Escape and a press outside close the menu; the keys move through it', async ({ page }) => {
  const errors = watchForPageErrors(page);
  await openTank(page, overlap);
  await row(page, 'solo').click({ button: 'right' });
  await expect(menu(page)).toBeVisible();
  await expect(item(page, 'Send to top')).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(item(page, 'Send to bottom')).toBeFocused();
  await page.keyboard.press('End');
  await expect(item(page, 'Delete')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(menu(page)).toHaveCount(0);
  // The focus is back on the row, not lost.
  await expect(row(page, 'solo').locator('.editor-row-main')).toBeFocused();
  await row(page, 'solo').click({ button: 'right' });
  await expect(menu(page)).toBeVisible();
  await page.locator('.editor-placed .editor-eyebrow').click();
  await expect(menu(page)).toHaveCount(0);
  expect(await order(page)).toEqual(['over', 'pair', 'solo', 'bg']);
  expect(errors).toEqual([]);
});

test('three selected rows are deleted together; a group row takes its copies', async ({ page }) => {
  const errors = watchForPageErrors(page);
  await openTank(page, overlap);
  await row(page, 'over').locator('.editor-row-main').click();
  await row(page, 'solo')
    .locator('.editor-row-main')
    .click({ modifiers: ['Control'] });
  await row(page, 'bg')
    .locator('.editor-row-main')
    .click({ modifiers: ['Control'] });
  await row(page, 'solo').click({ button: 'right' });
  await expect(menu(page)).toHaveAccessibleName('3 parts selected');
  await item(page, 'Delete 3 parts').click();
  expect(await order(page)).toEqual(['pair']);
  await expect(canvas(page)).toHaveAttribute('data-parts', '2');
  await expect(page.locator('.editor-count')).toHaveText('2');
  // One undo brings all three back.
  await undo(page).click();
  await expect(canvas(page)).toHaveAttribute('data-parts', '5');
  expect(await order(page)).toEqual(['over', 'pair', 'solo', 'bg']);

  // The pair is one row: deleting it takes both parts.
  await row(page, 'pair').click({ button: 'right' });
  await item(page, 'Delete').click();
  await expect(canvas(page)).toHaveAttribute('data-parts', '3');
  expect(await order(page)).toEqual(['over', 'solo', 'bg']);
  expect(errors).toEqual([]);
});

test('dragging a grip reorders the rows, a selected row takes the others along', async ({
  page,
}) => {
  const errors = watchForPageErrors(page);
  await openTank(page, overlap);
  const grip = (key: string) => row(page, key).locator('.editor-row-grip');
  // bg to the front: dropped on the upper half of the first row.
  await grip('bg').dragTo(row(page, 'over'), { targetPosition: { x: 80, y: 4 } });
  expect(await order(page)).toEqual(['bg', 'over', 'pair', 'solo']);
  // Dropped on the lower half of the last row: to the back.
  await grip('bg').dragTo(row(page, 'solo'), { targetPosition: { x: 80, y: 40 } });
  expect(await order(page)).toEqual(['over', 'pair', 'solo', 'bg']);

  // Two rows selected: dragging one moves both, in their order.
  await row(page, 'over').locator('.editor-row-main').click();
  await row(page, 'solo')
    .locator('.editor-row-main')
    .click({ modifiers: ['Control'] });
  await grip('solo').dragTo(row(page, 'bg'), { targetPosition: { x: 80, y: 40 } });
  expect(await order(page)).toEqual(['pair', 'bg', 'over', 'solo']);
  // A group moves whole; the tank keeps its five parts.
  await grip('pair').dragTo(row(page, 'solo'), { targetPosition: { x: 80, y: 40 } });
  expect(await order(page)).toEqual(['bg', 'over', 'solo', 'pair']);
  await expect(canvas(page)).toHaveAttribute('data-parts', '5');
  // The drag is one undo step.
  await undo(page).click();
  expect(await order(page)).toEqual(['pair', 'bg', 'over', 'solo']);
  expect(errors).toEqual([]);
});

test('the keys walk the rows and the context-menu key opens the menu', async ({ page }) => {
  const errors = watchForPageErrors(page);
  await openTank(page, overlap);
  await row(page, 'over').locator('.editor-row-main').focus();
  await page.keyboard.press('ArrowDown');
  await expect(row(page, 'pair').locator('.editor-row-main')).toBeFocused();
  await page.keyboard.press('End');
  await expect(row(page, 'bg').locator('.editor-row-main')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(row(page, 'bg')).toHaveAttribute('data-selected', 'true');
  await page.keyboard.press('ContextMenu');
  await expect(menu(page)).toBeVisible();
  await item(page, 'Send to top').click();
  expect(await order(page)).toEqual(['bg', 'over', 'pair', 'solo']);
  expect(errors).toEqual([]);
});

test.describe('on a touch screen', () => {
  test.use({ hasTouch: true });

  test('press and hold selects a row and opens the menu as a sheet; taps add rows', async ({
    page,
  }) => {
    const errors = watchForPageErrors(page);
    await openTank(page, overlap);
    const box = (await row(page, 'solo').locator('.editor-row-main').boundingBox())!,
      x = box.x + box.width / 2,
      y = box.y + box.height / 2;
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    await page.waitForTimeout(800);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await expect(menu(page)).toHaveAttribute('data-sheet', 'true');
    await expect(row(page, 'solo')).toHaveAttribute('data-selected', 'true');
    // Pressing outside the sheet closes it and keeps the select mode: a tap adds a row.
    await page.locator('.editor-placed .editor-eyebrow').tap();
    await expect(menu(page)).toHaveCount(0);
    await expect(page.locator('.editor-placed-mode')).toContainText('1 part selected');
    await row(page, 'bg').locator('.editor-row-main').tap();
    await expect(page.locator('.editor-placed-mode')).toContainText('2 parts selected');
    // The same menu, from the button.
    await page.getByRole('button', { name: 'Actions' }).tap();
    await expect(menu(page)).toHaveAttribute('data-sheet', 'true');
    await item(page, 'Send to top').tap();
    expect(await order(page)).toEqual(['solo', 'bg', 'over', 'pair']);
    await page.getByRole('button', { name: 'Done' }).tap();
    await expect(page.locator('.editor-placed-mode')).toHaveCount(0);
    expect(errors).toEqual([]);
  });
});
