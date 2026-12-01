import { expect, type Page } from '@playwright/test';
import { dropPreview, exitCreator, readCreatorDesign, saveCreator } from '../creator';
import { waitForMainMenu } from '../main-menu';

export type SavedTank = { name: string; parts: number };

/** Free spots around the tank's centre, used in turn by `placePart`. */
const SPOTS = [
  [5, -10],
  [-30, 25],
  [35, 30],
  [0, 45],
] as const;
const placed = new WeakMap<Page, number>();

/** The main menu's enemy tank creator. */
export async function openEditor(page: Page) {
  await page.getByRole('button', { name: 'Enemy tank creator', exact: true }).click();
  await expect(page.locator('.creator')).toBeVisible();
  placed.set(page, 0);
}

/** Pick a part from the palette and drag it onto the next free spot of the tank. */
export async function placePart(page: Page, part: string) {
  const before = (await readCreatorDesign(page)).parts.length;
  const index = placed.get(page) ?? 0;
  placed.set(page, index + 1);
  await page.getByRole('button', { name: `Place ${part}`, exact: true }).click();
  const [x, y] = SPOTS[index % SPOTS.length];
  await dropPreview(page, x, y);
  await expect
    .poll(async () => (await readCreatorDesign(page)).parts.length)
    .toBeGreaterThan(before);
}

/** Save under `name`, leave the editor, and return what was saved. */
export async function saveTank(page: Page, name: string): Promise<SavedTank> {
  const design = await readCreatorDesign(page);
  await saveCreator(page, { name });
  await waitForMainMenu(page);
  return { name, parts: design.parts.length };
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
}

export async function expectEditorHolds(page: Page, tank: SavedTank) {
  await expect.poll(async () => (await readCreatorDesign(page)).name).toBe(tank.name);
  expect((await readCreatorDesign(page)).parts).toHaveLength(tank.parts);
}
