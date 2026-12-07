import { expect, type Page } from '@playwright/test';
import type { TankDesign } from '../../../src/game/core/types';
import { dropPreview, exitCreator, readCreatorDesign, saveCreator } from '../creator';
import { waitForMainMenu } from '../main-menu';

// The journey helpers of the OLD tank creator, for the specs that still run against it (they run
// with the old creator's cookie, `e2e/legacy-creator.ts`). They go with the old creator in row E22;
// `./editor` has the same helpers for the new editor.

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

/** The main menu's enemy tank creator. */
export async function openEditor(page: Page) {
  await page.getByRole('button', { name: 'Enemy tank creator', exact: true }).click();
  await expect(page.locator('.creator')).toBeVisible();
  spotsUsed.set(page, 0);
}

/** Pick a part from the palette and drag it onto the next free spot of the tank. */
export async function placePart(page: Page, part: string) {
  const before = (await readCreatorDesign(page)).parts.length;
  const used = spotsUsed.get(page);
  const spot = used === undefined ? undefined : SPOTS[used];
  if (!spot) throw new Error('placePart needs a freshly opened editor and has four free spots.');
  await page.getByRole('button', { name: `Place ${part}`, exact: true }).click();
  await dropPreview(page, spot[0], spot[1]);
  // A drop does not always add exactly one part, so the count only has to grow.
  await expect
    .poll(async () => (await readCreatorDesign(page)).parts.length)
    .toBeGreaterThan(before);
  spotsUsed.set(page, used! + 1);
}

/** Save under `name`, leave the editor, and return what was saved. */
export async function saveTank(page: Page, name: string): Promise<SavedTank> {
  const design = await readCreatorDesign(page);
  await saveCreator(page, { name });
  await waitForMainMenu(page);
  return { name, parts: design.parts };
}

/** Leave the editor without saving; it returns to the screen it was opened from. */
export async function leaveEditor(page: Page) {
  await exitCreator(page);
  await expect(page.locator('.creator')).toHaveCount(0);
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
  await expect(page.locator('.creator')).toBeVisible();
  spotsUsed.delete(page);
}

/** The editor holds the tank as it was saved: the same parts, of the same types, in the same places. */
export async function expectEditorHolds(page: Page, tank: SavedTank) {
  await expect.poll(async () => (await readCreatorDesign(page)).name).toBe(tank.name);
  expect(tank.parts.length).toBeGreaterThan(0);
  expect((await readCreatorDesign(page)).parts).toEqual(tank.parts);
}
