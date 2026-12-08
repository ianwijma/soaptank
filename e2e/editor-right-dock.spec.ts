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
  id: 'sel13',
  name: 'Select Tank',
  avatar: false,
  sourceCode: undefined,
  parts: [
    part('pair', { x: 50, y: 30, twin: 'pair-twin' }),
    part('pair-twin', { x: 50, y: -30, twin: 'pair' }),
    part('solo', { type: 4001, x: -60, y: 10 }),
  ],
};
const PAIR = { x: 50, y: 30 },
  COPY = { x: 50, y: -30 },
  SOLO = { x: -60, y: 10 },
  EMPTY = { x: 0, y: 90 };

async function openTank(page: Page, design: TankDesign = tank) {
  await page.goto('/editor');
  await expect(page.getByRole('heading', { name: 'Build a tank out of bubbles.' })).toBeVisible();
  await page.getByRole('button', { name: 'Play' }).click();
  await expect(page.locator('.editor-screen')).toBeVisible();
  await page.getByRole('button', { name: 'Menu', exact: true }).click();
  await waitForMainMenu(page);
  await openMyTanks(page);
  await page.getByLabel('Import tank design').setInputFiles({
    name: 'select.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(design)),
  });
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await expect(page.locator('.editor-canvas')).toBeVisible();
  await expect(page.locator('.editor-canvas')).toHaveAttribute(
    'data-parts',
    String(design.parts.length),
  );
  // The first view (the fit of the tank) lands once the canvas has a size: wait until it is there
  // and stays, so no click is aimed at a view that is about to change.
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
async function click(page: Page, point: { x: number; y: number }, modifier?: 'Control' | 'Shift') {
  const spot = await at(page, point);
  if (modifier) await page.keyboard.down(modifier);
  await page.mouse.click(spot.x, spot.y);
  if (modifier) await page.keyboard.up(modifier);
}
const field = (page: Page, name: string) => page.getByLabel(name, { exact: true });
const dock = (page: Page) => page.locator('.editor-right-dock');
const selected = (page: Page) => expect(canvas(page));
const type = async (page: Page, name: string, value: string) => {
  await field(page, name).fill(value);
  await field(page, name).press('Enter');
};
const mirror = (page: Page, name: string) =>
  page.getByRole('group', { name: 'Mirror' }).getByRole('button', { name, exact: true });
const undo = (page: Page) => page.getByRole('button', { name: 'Undo', exact: true });

test('a click selects the whole mirror group and the dock shows it; empty space clears it', async ({
  page,
}) => {
  const errors = watchForPageErrors(page);
  await openTank(page);
  await expect(dock(page)).toContainText('Select a part to see it here.');

  await click(page, PAIR);
  await selected(page).toHaveAttribute('data-selected', '2');
  await expect(dock(page).locator('strong')).toHaveText('Small Bubble');
  await expect(dock(page)).toContainText('with 1 mirror copy');
  await expect(dock(page)).toContainText('0 GP · 2 BP');
  // Whole numbers in hundredths; the clicked part leads.
  await expect(field(page, 'X')).toHaveValue('5000');
  await expect(field(page, 'Y')).toHaveValue('3000');
  await click(page, COPY);
  await expect(field(page, 'Y')).toHaveValue('-3000');

  await click(page, SOLO);
  await selected(page).toHaveAttribute('data-selected', '1');
  await expect(dock(page).locator('strong')).toHaveText('Basic Cannon');
  await expect(dock(page)).toContainText('1 GP · 2 BP');

  await click(page, EMPTY);
  await selected(page).toHaveAttribute('data-selected', '0');
  await expect(dock(page)).toContainText('Select a part to see it here.');
  expect(errors).toEqual([]);
});

// Decision (E22 report): the X and Y fields round as the tank code does, half away from zero, so
// the number shown is the one the code will hold: -9.875 shows -988 (-9.88), never -987.
test('X and Y show a tie the way the tank code rounds it', async ({ page }) => {
  const errors = watchForPageErrors(page);
  const odd: TankDesign = {
    ...tank,
    id: 'round23',
    parts: [part('only', { type: 4001, x: -9.875, y: 7.125 }), part('far', { x: 80, y: 60 })],
  };
  await openTank(page, odd);
  await click(page, { x: -9.875, y: 7.125 });
  await expect(canvas(page)).toHaveAttribute('data-selected', '1');
  await expect(field(page, 'X')).toHaveValue('-988');
  await expect(field(page, 'Y')).toHaveValue('713');
  expect(errors).toEqual([]);
});

test('the dock tells the selected part’s damage, description and complexity from the game data', async ({
  page,
}) => {
  const errors = watchForPageErrors(page);
  await openTank(page);
  const details = (name: string) => dock(page).getByRole('region', { name: `${name} details` });

  // The cannon: a damage line, a summary and its story; it adds 2 BP.
  await click(page, SOLO);
  await expect(details('Basic Cannon')).toBeVisible();
  await expect(details('Basic Cannon').locator('dt')).toHaveText([
    'Damage',
    'Complexity',
    'Description',
  ]);
  await expect(details('Basic Cannon')).toContainText('Damage1');
  await expect(details('Basic Cannon')).toContainText('ComplexityAdds 2 BP');
  await expect(details('Basic Cannon')).toContainText('Your standard enemy weapon.');
  await expect(details('Basic Cannon')).toContainText('This is the standard gun on most bad guys.');

  // A bubble has no damage line and no summary: only what it has is shown.
  await click(page, PAIR);
  await expect(details('Small Bubble').locator('dt')).toHaveText(['Complexity', 'Description']);
  await expect(details('Small Bubble')).toContainText('ComplexityAdds 1 BP');
  await expect(details('Small Bubble')).toContainText("Small Bubble knows he's small");

  // Several parts selected: no one part to tell about.
  await click(page, SOLO, 'Shift');
  await selected(page).toHaveAttribute('data-selected', '3');
  await expect(dock(page).getByRole('region')).toHaveCount(0);

  // Nothing selected: nothing to tell.
  await click(page, EMPTY);
  await expect(dock(page).getByRole('region')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('typed X and Y move the part and its copy; one undo step each', async ({ page }) => {
  const errors = watchForPageErrors(page);
  await openTank(page);
  await click(page, PAIR);
  await type(page, 'X', '1235');
  await expect(field(page, 'X')).toHaveValue('1235');
  await expect(field(page, 'Y')).toHaveValue('3000');
  // The copy followed: same x, mirrored y.
  await click(page, EMPTY);
  await click(page, { x: 12.35, y: -30 });
  await selected(page).toHaveAttribute('data-selected', '2');
  await expect(field(page, 'X')).toHaveValue('1235');
  await expect(field(page, 'Y')).toHaveValue('-3000');
  await type(page, 'Y', '-2500');
  await click(page, EMPTY);
  await click(page, { x: 12.35, y: 25 });
  await expect(field(page, 'Y')).toHaveValue('2500');

  // Not a whole number: back to what it was.
  await type(page, 'X', '12.5x');
  await expect(field(page, 'X')).toHaveValue('1235');

  // One undo takes back the last typed Y only.
  await undo(page).click();
  await click(page, { x: 12.35, y: 30 });
  await expect(field(page, 'Y')).toHaveValue('3000');
  await expect(field(page, 'X')).toHaveValue('1235');
  expect(errors).toEqual([]);
});

test('rotation and scale: typed, slid, one undo step per slide, copies follow', async ({
  page,
}) => {
  const errors = watchForPageErrors(page);
  await openTank(page);
  await click(page, SOLO);
  await type(page, 'Rotation in degrees', '45');
  await expect(field(page, 'Rotation in degrees')).toHaveValue('45');
  await expect(dock(page).getByRole('slider', { name: 'Rotation' })).toHaveValue('45');

  // A slide changes it live and is one undo step when it ends.
  const slider = dock(page).getByRole('slider', { name: 'Rotation' });
  await slider.fill('90');
  await expect(field(page, 'Rotation in degrees')).toHaveValue('90');
  await slider.blur();
  await undo(page).click();
  await expect(field(page, 'Rotation in degrees')).toHaveValue('45');

  // Scale is whole percent from 25 to 300.
  await expect(field(page, 'Scale in percent')).toHaveValue('100');
  await type(page, 'Scale in percent', '150');
  await expect(field(page, 'Scale in percent')).toHaveValue('150');
  await type(page, 'Scale in percent', '10');
  await expect(field(page, 'Scale in percent')).toHaveValue('25');
  await type(page, 'Scale in percent', '999');
  await expect(field(page, 'Scale in percent')).toHaveValue('300');
  await dock(page).getByRole('slider', { name: 'Scale' }).fill('80');
  await expect(field(page, 'Scale in percent')).toHaveValue('80');

  // A mirror pair turns as mirror images and keeps one size.
  await click(page, EMPTY);
  await click(page, PAIR);
  await type(page, 'Rotation in degrees', '30');
  await type(page, 'Scale in percent', '200');
  await click(page, EMPTY);
  await click(page, COPY);
  await expect(field(page, 'Rotation in degrees')).toHaveValue('-30');
  await expect(field(page, 'Scale in percent')).toHaveValue('200');
  expect(errors).toEqual([]);
});

test('hit size: typed and slid from 100 to 500 %, copies follow, the canvas shows a ring, undo', async ({
  page,
}) => {
  const errors = watchForPageErrors(page);
  await openTank(page);
  const canvas = page.locator('.editor-canvas');
  await expect(canvas).toHaveAttribute('data-hit-rings', '0');
  await click(page, PAIR);
  await expect(field(page, 'Hit size in percent')).toHaveValue('100');
  await type(page, 'Hit size in percent', '250');
  await expect(field(page, 'Hit size in percent')).toHaveValue('250');
  await expect(dock(page).getByRole('slider', { name: 'Hit size' })).toHaveValue('250');
  // The pair is one group: both bubbles carry the hit size, each with its ring.
  await expect(canvas).toHaveAttribute('data-hit-rings', '2');
  // Never below the art, never above five times it.
  await type(page, 'Hit size in percent', '50');
  await expect(field(page, 'Hit size in percent')).toHaveValue('100');
  await expect(canvas).toHaveAttribute('data-hit-rings', '0');
  await type(page, 'Hit size in percent', '999');
  await expect(field(page, 'Hit size in percent')).toHaveValue('500');
  // A slide is one undo step.
  const slider = dock(page).getByRole('slider', { name: 'Hit size' });
  await slider.fill('300');
  await expect(field(page, 'Hit size in percent')).toHaveValue('300');
  await slider.blur();
  await undo(page).click();
  await expect(field(page, 'Hit size in percent')).toHaveValue('500');
  // The art is the same size: the scale stays where it was.
  await expect(field(page, 'Scale in percent')).toHaveValue('100');
  // The copy has it too, and the other part has none.
  await click(page, EMPTY);
  await click(page, COPY);
  await expect(field(page, 'Hit size in percent')).toHaveValue('500');
  await click(page, SOLO);
  await expect(field(page, 'Hit size in percent')).toHaveValue('100');
  // Both selected: mixed, and one value sets them all.
  await click(page, PAIR, 'Control');
  await expect(field(page, 'Hit size in percent')).toHaveAttribute('placeholder', 'mixed');
  await type(page, 'Hit size in percent', '200');
  await expect(canvas).toHaveAttribute('data-hit-rings', '3');
  expect(errors).toEqual([]);
});

test('several selected: the count and cost together, mixed values, and edits for all', async ({
  page,
}) => {
  const errors = watchForPageErrors(page);
  await openTank(page);
  await click(page, SOLO);
  await type(page, 'Rotation in degrees', '90');
  await click(page, PAIR, 'Control');
  await selected(page).toHaveAttribute('data-selected', '3');
  await expect(dock(page).locator('strong')).toHaveText('3 parts selected');
  await expect(dock(page)).toContainText('together 1 GP · 4 BP');
  // Positions differ, so X and Y are empty; rotation differs, so it is mixed too.
  await expect(field(page, 'X')).toHaveValue('');
  await expect(field(page, 'X')).toHaveAttribute('placeholder', 'mixed');
  await expect(field(page, 'Y')).toHaveAttribute('placeholder', 'mixed');
  await expect(field(page, 'Rotation in degrees')).toHaveAttribute('placeholder', 'mixed');
  await expect(field(page, 'Scale in percent')).toHaveValue('100');
  // The groups have different mirror modes: none is pressed and the dock says so.
  await expect(page.locator('.editor-mirror-mixed')).toHaveText('mixed');
  await expect(page.locator('.editor-mirror [aria-pressed="true"]')).toHaveCount(0);

  // Rotation typed for the selection turns every group.
  await type(page, 'Rotation in degrees', '10');
  await expect(field(page, 'Rotation in degrees')).toHaveValue('10');
  // Ctrl-click on a selected group takes it out again.
  await click(page, PAIR, 'Control');
  await selected(page).toHaveAttribute('data-selected', '1');
  expect(errors).toEqual([]);
});

test('the mirror pill acts on the selection, one undo step; with none it is for new parts', async ({
  page,
}) => {
  const errors = watchForPageErrors(page);
  await openTank(page);
  await click(page, SOLO);
  // The selection's own mode: this part has no copy.
  await expect(mirror(page, 'No mirror')).toHaveAttribute('aria-pressed', 'true');
  await mirror(page, 'Four-way mirror').click();
  await expect(canvas(page)).toHaveAttribute('data-parts', '6');
  await selected(page).toHaveAttribute('data-selected', '4');
  await expect(canvas(page)).toHaveAttribute('data-mirror-lines', 'y x');
  await expect(dock(page)).toContainText('with 3 mirror copies');
  await mirror(page, 'Top-bottom mirror').click();
  await expect(canvas(page)).toHaveAttribute('data-parts', '4');
  await mirror(page, 'No mirror').click();
  await expect(canvas(page)).toHaveAttribute('data-parts', '3');
  await undo(page).click();
  await expect(canvas(page)).toHaveAttribute('data-parts', '4');

  // Nothing selected: the pill shows the mode for new parts and the parts stay as they are.
  await click(page, EMPTY);
  await expect(mirror(page, 'Top-bottom mirror')).toHaveAttribute('aria-pressed', 'true');
  await mirror(page, 'Left-right mirror').click();
  await expect(canvas(page)).toHaveAttribute('data-parts', '4');
  await expect(canvas(page)).toHaveAttribute('data-mirror-lines', 'x');
  expect(errors).toEqual([]);
});

test('an undo that brings a copy back selects it with its group', async ({ page }) => {
  const errors = watchForPageErrors(page);
  await openTank(page);
  await click(page, PAIR);
  await mirror(page, 'No mirror').click();
  await selected(page).toHaveAttribute('data-selected', '1');
  await undo(page).click();
  await selected(page).toHaveAttribute('data-selected', '2');
  await expect(dock(page)).toContainText('with 1 mirror copy');
  expect(errors).toEqual([]);
});

test('Escape in a field gives the typed number up; leaving a field unchanged does nothing', async ({
  page,
}) => {
  const errors = watchForPageErrors(page);
  await openTank(page);
  await click(page, PAIR);
  await field(page, 'X').fill('777');
  await field(page, 'X').press('Escape');
  await expect(field(page, 'X')).toHaveValue('5000');
  // The part did not move: it is still where a click finds it.
  await click(page, EMPTY);
  await click(page, PAIR);
  await selected(page).toHaveAttribute('data-selected', '2');
  // A visit to a field without typing is not an edit: the one undo step is the next real one.
  await field(page, 'Y').focus();
  await field(page, 'Y').blur();
  await type(page, 'Y', '2000');
  await undo(page).click();
  await expect(field(page, 'Y')).toHaveValue('3000');
  expect(errors).toEqual([]);
});

test('typed X past the edge is allowed, marked invalid and said so in the dock', async ({
  page,
}) => {
  const errors = watchForPageErrors(page);
  await openTank(page);
  await expect(canvas(page)).toHaveAttribute('data-invalid', '0');
  await click(page, SOLO);
  await type(page, 'X', '60000');
  await expect(field(page, 'X')).toHaveValue('60000');
  await expect(canvas(page)).toHaveAttribute('data-invalid', '1');
  await expect(dock(page).getByRole('note')).toHaveText('Past the edge: move it inside to save');
  await type(page, 'X', '-6000');
  await expect(canvas(page)).toHaveAttribute('data-invalid', '0');
  await expect(dock(page).getByRole('note')).toHaveCount(0);
  expect(errors).toEqual([]);
});

/** A drag of the solo part that is still going: the pointer is down and has moved. */
async function holdSolo(page: Page) {
  const from = await at(page, SOLO);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + 40, from.y + 25, { steps: 6 });
  await expect(field(page, 'X')).not.toHaveValue(String(SOLO.x * 100));
}
/** The drag is gone: the part is back, selected, and undo goes straight to the empty tank. */
async function expectJumpedBack(page: Page) {
  await expect(field(page, 'X')).toHaveValue(String(SOLO.x * 100));
  await expect(field(page, 'Y')).toHaveValue(String(SOLO.y * 100));
  await selected(page).toHaveAttribute('data-selected', '1');
  // No undo step was left behind: the one undo takes the imported tank away, not "the move".
  await undo(page).click();
  await expect(canvas(page)).toHaveAttribute('data-parts', '0');
}

test('Escape during a drag puts the part back and leaves no undo step', async ({ page }) => {
  const errors = watchForPageErrors(page);
  await openTank(page);
  await holdSolo(page);
  await page.keyboard.press('Escape');
  // The pointer is still down and moves on: the cancelled drag does not take the part again.
  const spot = await at(page, SOLO);
  await page.mouse.move(spot.x + 60, spot.y + 40, { steps: 4 });
  await page.mouse.up();
  await expectJumpedBack(page);
  expect(errors).toEqual([]);
});

test('a pointer cancel during a drag puts the part back and leaves no undo step', async ({
  page,
}) => {
  const errors = watchForPageErrors(page);
  await openTank(page);
  await holdSolo(page);
  await page.locator('.editor-canvas-draw').evaluate((element) => {
    element.dispatchEvent(new PointerEvent('pointercancel', { pointerId: 1, bubbles: true }));
  });
  await page.mouse.up();
  await expectJumpedBack(page);
  expect(errors).toEqual([]);
});

test('a drag that was recorded by a lost window focus is taken back when it is cancelled', async ({
  page,
}) => {
  const errors = watchForPageErrors(page);
  await openTank(page);
  await holdSolo(page);
  // The window loses focus mid-drag (which records a step), then the pointer is cancelled.
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  await page.locator('.editor-canvas-draw').evaluate((element) => {
    element.dispatchEvent(new PointerEvent('pointercancel', { pointerId: 1, bubbles: true }));
  });
  await page.mouse.up();
  await expectJumpedBack(page);
  expect(errors).toEqual([]);
});

test('Escape while the pointer is down on a part, before it moved, keeps the selection', async ({
  page,
}) => {
  const errors = watchForPageErrors(page);
  await openTank(page);
  const from = await at(page, SOLO);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await selected(page).toHaveAttribute('data-selected', '1');
  expect(errors).toEqual([]);
});

test('a drag whose pointer is lost without a release puts the part back', async ({ page }) => {
  const errors = watchForPageErrors(page);
  await openTank(page);
  await holdSolo(page);
  await page.locator('.editor-canvas-draw').evaluate((element) => {
    (element as HTMLCanvasElement).releasePointerCapture(1);
  });
  await page.mouse.up();
  await expectJumpedBack(page);
  expect(errors).toEqual([]);
});

test('a finished drag is kept and one undo step; Escape after it clears the selection', async ({
  page,
}) => {
  const errors = watchForPageErrors(page);
  await openTank(page);
  await holdSolo(page);
  await page.mouse.up();
  await expect(field(page, 'X')).not.toHaveValue(String(SOLO.x * 100));
  await page.keyboard.press('Escape');
  await selected(page).toHaveAttribute('data-selected', '0');
  // The move was one undo step: the tank is still the three parts, the solo one back in place.
  await undo(page).click();
  await expect(canvas(page)).toHaveAttribute('data-parts', '3');
  await click(page, SOLO);
  await expect(field(page, 'X')).toHaveValue(String(SOLO.x * 100));
  expect(errors).toEqual([]);
});

test('keys pressed in the open top right menu are the menu’s: the selection is not deleted or nudged', async ({
  page,
}) => {
  const errors = watchForPageErrors(page);
  await openTank(page);
  await click(page, SOLO);
  await selected(page).toHaveAttribute('data-selected', '1');
  await page.getByRole('button', { name: 'More' }).click();
  // The switch keeps the menu open and the focus on it; Delete and the arrows stay in the menu.
  await page.getByRole('menuitemcheckbox', { name: 'Animation' }).click();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Delete');
  await expect(canvas(page)).toHaveAttribute('data-parts', '3');
  await selected(page).toHaveAttribute('data-selected', '1');
  await expect(field(page, 'X')).toHaveValue(String(SOLO.x * 100));
  expect(errors).toEqual([]);
});

test('dragging a part moves it and never pans; empty space pans; Ctrl-drag there is a marquee', async ({
  page,
}) => {
  const errors = watchForPageErrors(page);
  await openTank(page);
  const before = await view(page);

  // A part moves by the distance of the drag (at this zoom) and the view stays.
  const from = await at(page, SOLO);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + 20, from.y + 10, { steps: 6 });
  await page.mouse.up();
  expect(await view(page)).toEqual(before);
  await selected(page).toHaveAttribute('data-selected', '1');
  const [zoom] = before;
  const x = Number(await field(page, 'X').inputValue()),
    y = Number(await field(page, 'Y').inputValue());
  expect(x / 100).toBeCloseTo(SOLO.x + 20 / zoom, 0);
  expect(y / 100).toBeCloseTo(SOLO.y + 10 / zoom, 0);
  // One undo step for the whole drag.
  await undo(page).click();
  await expect(field(page, 'X')).toHaveValue(String(SOLO.x * 100));

  // Empty space pans the view and keeps the selection.
  const empty = await at(page, { x: 0, y: 120 });
  await page.mouse.move(empty.x, empty.y);
  await page.mouse.down();
  await page.mouse.move(empty.x + 40, empty.y, { steps: 6 });
  await page.mouse.up();
  expect((await view(page))[1]).not.toBe(before[1]);
  await selected(page).toHaveAttribute('data-selected', '1');

  // A marquee with Ctrl round the pair adds it.
  const a = await at(page, { x: 20, y: -60 }),
    b = await at(page, { x: 80, y: 60 });
  await page.keyboard.down('Control');
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 8 });
  await page.mouse.up();
  await page.keyboard.up('Control');
  await selected(page).toHaveAttribute('data-selected', '3');
  expect(errors).toEqual([]);
});
