import { expect, test, type Page } from '@playwright/test';
import { backToMainMenu, openGame, watchForPageErrors } from './helpers/journey/app';
import { openEditor, openMyTanks, placePart, saveTank } from './helpers/journey/editor';
import { waitForMainMenu } from './helpers/main-menu';

/** Load the editor's own address with the development switch, and press Play on the start screen. */
async function openNewEditor(page: Page) {
  await page.goto('/editor?layout=new');
  await expect(page.getByRole('heading', { name: 'Build a tank out of bubbles.' })).toBeVisible();
  await page.getByRole('button', { name: 'Play' }).click();
  await expect(page.locator('.editor-screen')).toBeVisible();
}

const box = async (page: Page, selector: string) => {
  const rect = await page.locator(selector).boundingBox();
  if (!rect) throw new Error(`${selector} is not shown`);
  return { ...rect, right: rect.x + rect.width, bottom: rect.y + rect.height };
};
const fact = (page: Page, name: string) =>
  page
    .locator('.editor-facts > div')
    .filter({ has: page.getByText(name, { exact: true }) })
    .locator('dd');
const undo = (page: Page) => page.getByRole('button', { name: 'Undo', exact: true });
const redo = (page: Page) => page.getByRole('button', { name: 'Redo', exact: true });
const placed = (page: Page) => page.locator('.editor-count');

for (const size of [
  { width: 1200, height: 1000 },
  { width: 1600, height: 900 },
]) {
  test(`the new editor opens behind ?layout=new at ${size.width}x${size.height}`, async ({
    page,
  }) => {
    const errors = watchForPageErrors(page);
    await page.setViewportSize(size);
    await openNewEditor(page);
    expect(new URL(page.url()).pathname).toBe('/editor');
    await expect(page.locator('.creator')).toHaveCount(0);

    // The top bar, the three docks and the stats bar, each in its place and inside the window.
    const top = await box(page, '.editor-top'),
      left = await box(page, '.editor-left-dock'),
      canvas = await box(page, '.editor-canvas'),
      right = await box(page, '.editor-right-dock'),
      stats = await box(page, '.editor-stats');
    expect(top.bottom).toBeLessThanOrEqual(left.y + 1);
    expect(left.right).toBeLessThanOrEqual(canvas.x + 1);
    expect(canvas.right).toBeLessThanOrEqual(right.x + 1);
    expect(left.bottom).toBeLessThanOrEqual(stats.y + 1);
    expect(right.bottom).toBeLessThanOrEqual(stats.y + 1);
    expect(stats.bottom).toBeLessThanOrEqual(size.height);
    expect(right.right).toBeLessThanOrEqual(size.width);
    expect(top.right).toBeLessThanOrEqual(size.width);
    expect(right.width).toBeGreaterThanOrEqual(240);
    expect(right.width).toBeLessThanOrEqual(260);
    const overflow = await page.evaluate(() => {
      const screen = document.querySelector('.editor-screen')!;
      return [screen.scrollWidth - screen.clientWidth, screen.scrollHeight - screen.clientHeight];
    });
    expect(overflow).toEqual([0, 0]);

    // The top bar: Back, the tank code window, Share and Test in arena work
    // (`editor-code-share.spec.ts`, `editor-test-arena.spec.ts`); the name has its Save and
    // version, and nothing else unwired is live.
    await expect(page.getByRole('button', { name: 'Menu', exact: true })).toBeEnabled();
    await expect(page.locator('.editor-name')).toContainText('My Enemy Tank');
    await expect(page.locator('.editor-version')).toHaveText('Not published');
    for (const name of ['Enter tank code', 'Share', 'Test in arena'])
      await expect(page.getByRole('button', { name, exact: true })).toBeEnabled();
    for (const name of ['Save', 'Publish'])
      await expect(page.getByRole('button', { name, exact: true })).toBeDisabled();
    await expect(undo(page)).toBeDisabled();
    await expect(redo(page)).toBeDisabled();

    // The left dock's two tabs.
    await expect(page.getByRole('tab', { name: 'Available' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await page.getByRole('tab', { name: /^Placed/ }).click();
    await expect(page.getByRole('tab', { name: /^Placed/ })).toHaveAttribute(
      'aria-selected',
      'true',
    );

    // The stats bar of a tank with no parts.
    await expect(page.getByRole('meter', { name: 'Gun points' })).toHaveAttribute(
      'aria-valuenow',
      '0',
    );
    await expect(page.getByRole('meter', { name: 'Complexity' })).toHaveAttribute(
      'aria-valuemax',
      '100',
    );
    await expect(fact(page, 'Tier')).toHaveText('Tier 1');
    expect(errors).toEqual([]);
  });
}

test('the old editor still opens without the switch', async ({ page }) => {
  await openGame(page);
  await openEditor(page);
  await expect(page.locator('.editor-screen')).toHaveCount(0);
});

test('the switch counts on any address of the frame, so a run can open the new editor', async ({
  page,
}) => {
  // (E21 lets an edit in a run open the new editor; a run has no editor address to load.)
  await page.goto('/?layout=new');
  await expect(page.getByRole('heading', { name: 'Build a tank out of bubbles.' })).toBeVisible();
  await page.getByRole('button', { name: 'Play' }).click();
  await waitForMainMenu(page);
  await page.getByRole('button', { name: 'Enemy tank creator', exact: true }).click();
  await expect(page.locator('.editor-screen')).toBeVisible();
  await expect(page.locator('.creator')).toHaveCount(0);
});

test('the parts tabs move with the arrow keys', async ({ page }) => {
  await openNewEditor(page);
  const available = page.getByRole('tab', { name: 'Available' }),
    placedTab = page.getByRole('tab', { name: /^Placed/ });
  await available.focus();
  await page.keyboard.press('ArrowRight');
  await expect(placedTab).toBeFocused();
  await expect(placedTab).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('tabpanel')).toHaveCount(1);
  await page.keyboard.press('Home');
  await expect(available).toHaveAttribute('aria-selected', 'true');
  // One stop in the Tab order: the tab that is not selected is skipped.
  await expect(placedTab).toHaveAttribute('tabindex', '-1');
});

test('a device that refuses the draft says so', async ({ page }) => {
  await openGame(page);
  await openEditor(page);
  await placePart(page, 'Small Bubble');
  const saved = await saveTank(page, 'Refused Minnow');
  await page.addInitScript(() => {
    const set = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key: string, value: string) {
      if (key.includes('editor-drafts')) throw new Error('quota');
      return set.call(this, key, value);
    };
  });
  await openNewEditor(page);
  await page.getByRole('button', { name: 'Menu', exact: true }).click();
  await waitForMainMenu(page);
  await openMyTanks(page);
  await page
    .locator('.saved-tanks article')
    .filter({ has: page.getByText(saved.name, { exact: true }) })
    .getByRole('button', { name: 'Edit', exact: true })
    .click();
  await expect(page.locator('.editor-screen')).toBeVisible();
  await undo(page).click();
  await expect(page.locator('.editor-draft')).toHaveText('Draft not saved on this device');
  await expect(redo(page)).toBeEnabled();
});

test('the stats follow the loaded tank, and undo and redo walk the work, kept as a draft', async ({
  page,
}) => {
  const errors = watchForPageErrors(page);
  await openGame(page);
  await openEditor(page);
  await placePart(page, 'Small Bubble');
  await placePart(page, 'Medium Bubble');
  const saved = await saveTank(page, 'Frame Minnow');

  await openNewEditor(page);
  const emptySize = await fact(page, 'Size / next tier').innerText();
  await page.getByRole('button', { name: 'Menu', exact: true }).click();
  await waitForMainMenu(page);

  /** From My tanks, which Back of the editor returns to. */
  const edit = async () => {
    await page
      .locator('.saved-tanks article')
      .filter({ has: page.getByText(saved.name, { exact: true }) })
      .getByRole('button', { name: 'Edit', exact: true })
      .click();
    await expect(page.locator('.editor-screen')).toBeVisible();
  };
  await openMyTanks(page);
  await edit();
  await expect(page.locator('.editor-name')).toContainText(saved.name);
  // Each placed bubble came with its mirror copy: the count is the tank's parts.
  const count = String(saved.parts.length);
  await expect(placed(page)).toHaveText(count);
  const loadedSize = await fact(page, 'Size / next tier').innerText();
  expect(loadedSize).not.toBe(emptySize);
  await expect(page.locator('.editor-draft')).toHaveCount(0);

  // Loading the tank is the first step of the history: it can be undone, and nothing is redone.
  await expect(undo(page)).toBeEnabled();
  await expect(redo(page)).toBeDisabled();
  await undo(page).click();
  await expect(placed(page)).toHaveText('0');
  await expect(fact(page, 'Size / next tier')).toHaveText(emptySize);
  await expect(undo(page)).toBeDisabled();
  await expect(redo(page)).toBeEnabled();
  await expect(page.locator('.editor-draft')).toHaveText('Draft saved');

  await redo(page).click();
  await expect(placed(page)).toHaveText(count);
  await expect(fact(page, 'Size / next tier')).toHaveText(loadedSize);
  await expect(redo(page)).toBeDisabled();

  // Undone again and left: the draft comes back with its redo.
  await undo(page).click();
  await page.getByRole('button', { name: 'Library', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'MY TANKS' })).toBeVisible();
  await edit();
  await expect(placed(page)).toHaveText('0');
  await expect(redo(page)).toBeEnabled();
  await expect(page.locator('.editor-draft')).toHaveText('Draft saved');
  await redo(page).click();
  await expect(placed(page)).toHaveText(count);
  await page.getByRole('button', { name: 'Library', exact: true }).click();
  await backToMainMenu(page);
  expect(errors).toEqual([]);
});
