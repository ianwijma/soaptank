import { expect, type Page } from '@playwright/test';
import type { TankDesign, TankPart } from '../../../src/game/core/types';
import { waitForMainMenu } from '../main-menu';

/** A tank as the editor held it when it was saved: every part with its type and placement. */
export type SavedTank = { name: string; parts: TankDesign['parts'] };

/** Free spots around the tank's centre; the tank's nth part goes on the nth spot. */
const SPOTS = [
  [5, -10],
  [-30, 25],
  [35, 30],
  [0, 45],
] as const;
/** Spots taken in the editor a page has open. Only a freshly opened, empty editor has an entry. */
const spotsUsed = new WeakMap<Page, number>();

/** The parts the open editor holds (the editor's `data-parts-json`). */
export async function readEditorParts(page: Page): Promise<TankPart[]> {
  const value = await page.locator('.editor-screen').getAttribute('data-parts-json');
  if (!value) throw new Error('The tank editor is not mounted.');
  return JSON.parse(value);
}

/** The first view (the fit of the tank) lands once the canvas has a size: wait until it stays. */
export async function waitForEditorView(page: Page) {
  const canvas = page.locator('.editor-canvas');
  await expect(canvas).toBeVisible();
  let last = '',
    same = 0;
  await expect
    .poll(
      async () => {
        const now = (await canvas.getAttribute('data-view')) ?? '';
        same = now === last ? same + 1 : 0;
        last = now;
        return same;
      },
      { intervals: [300], timeout: 15000 },
    )
    .toBeGreaterThanOrEqual(3);
}

/** A point of the tank (its own units, from its centre) as a position on the editor's canvas. */
async function canvasPosition(page: Page, point: { x: number; y: number }) {
  const rect = (await page.locator('.editor-canvas-draw').boundingBox())!,
    [zoom, cx, cy] = (await page.locator('.editor-canvas').getAttribute('data-view'))!
      .split(' ')
      .map(Number);
  return {
    x: rect.width / 2 + (point.x - cx) * zoom,
    y: rect.height / 2 + (point.y - cy) * zoom,
  };
}

/** The main menu's enemy tank creator: a new tank in the editor. */
export async function openEditor(page: Page) {
  await page.getByRole('button', { name: 'Enemy tank creator', exact: true }).click();
  await expect(page.locator('.editor-screen')).toBeVisible();
  await waitForEditorView(page);
  spotsUsed.set(page, 0);
}

/** Pick a part from the Available tab and click it onto a point of the tank (its own units). */
export async function placePartAt(page: Page, part: string, x: number, y: number) {
  const before = (await readEditorParts(page)).length;
  // A card stays armed after a placement, and a press on an armed card lets it go again.
  const card = page.locator('.editor-card', { hasText: part }).first();
  if ((await card.getAttribute('aria-pressed')) !== 'true') await card.click();
  await page
    .locator('.editor-canvas-draw')
    .click({ position: await canvasPosition(page, { x, y }) });
  // The mirror makes a copy as well, so the count only has to grow.
  await expect.poll(async () => (await readEditorParts(page)).length).toBeGreaterThan(before);
}

/** The same, on the next free spot of the tank (four, from a freshly opened editor). */
export async function placePart(page: Page, part: string) {
  const used = spotsUsed.get(page);
  const spot = used === undefined ? undefined : SPOTS[used];
  if (!spot) throw new Error('placePart needs a freshly opened editor and has four free spots.');
  await placePartAt(page, part, spot[0], spot[1]);
  spotsUsed.set(page, used! + 1);
}

/** Rename the tank (a tap on its name), as the editor does. */
export async function renameTank(page: Page, name: string) {
  await page.getByLabel('Editor tools').locator('.editor-rename').click();
  await page.getByLabel('Editor tools').getByRole('textbox', { name: 'Tank name' }).fill(name);
  await page.keyboard.press('Enter');
}

/** Save under `name` (the Save button), leave the editor, and return what was saved. */
export async function saveTank(page: Page, name: string): Promise<SavedTank> {
  await renameTank(page, name);
  // A new tank has both role boxes ticked (decision 169), and a tank the player can use needs a
  // weapon. The tanks these journeys save are bubbles alone: enemy tanks, as they always were.
  const byPlayer = page
    .getByTestId('editor-roles')
    .getByRole('checkbox', { name: 'by the player' });
  if (await byPlayer.isChecked()) await byPlayer.uncheck();
  const parts = await readEditorParts(page);
  await page.getByLabel('Editor tools').getByRole('button', { name: /^Save/ }).click();
  await expect(
    page.getByLabel('Editor tools').getByRole('button', { name: 'Saved', exact: true }),
  ).toBeVisible();
  await leaveEditor(page);
  await waitForMainMenu(page);
  return { name, parts };
}

/** Leave the editor with its Back button; it returns to the screen it was opened from. */
export async function leaveEditor(page: Page) {
  await page
    .getByLabel('Editor tools')
    .getByRole('button', { name: /^(Menu|Library)$/ })
    .click();
  await expect(page.locator('.editor-screen')).toHaveCount(0);
}

export async function openMyTanks(page: Page) {
  await page.getByRole('button', { name: 'My tanks', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'MY TANKS' })).toBeVisible();
}

const libraryEntry = (page: Page, name: string) =>
  page.locator('.saved-tanks article').filter({ has: page.getByText(name, { exact: true }) });

export async function expectTankInLibrary(page: Page, name: string) {
  await expect(libraryEntry(page, name)).toHaveCount(1);
  await expect(libraryEntry(page, name)).toBeVisible();
}

/** Open a saved tank from My tanks in the editor. */
export async function loadTankFromLibrary(page: Page, name: string) {
  await libraryEntry(page, name).getByRole('button', { name: 'Edit', exact: true }).click();
  await expect(page.locator('.editor-screen')).toBeVisible();
  await waitForEditorView(page);
  spotsUsed.delete(page);
}

/** The editor holds the tank as it was saved: the same parts, of the same types, in the same places. */
export async function expectEditorHolds(page: Page, tank: SavedTank) {
  await expect(page.getByLabel('Editor tools').locator('.editor-rename')).toHaveText(tank.name);
  expect(tank.parts.length).toBeGreaterThan(0);
  expect(await readEditorParts(page)).toEqual(tank.parts);
}
