import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import type { TankDesign } from '../src/game/core/types';
import { watchForPageErrors } from './helpers/journey/app';
import { openMyTanks } from './helpers/journey/editor';
import { waitForMainMenu } from './helpers/main-menu';

// The new editor follows the address (docs/v2-plan.md, section 4, "Which tank"; step 9, row E20):
// `?tank=local:<id>` opens the library tank in the new editor, the address keeps the switch that
// asked for the new editor (`?layout=new`, until E21), so a reload returns to the same editor and
// the same tank, and a link to a tank the library lacks says so.
test.describe.configure({ mode: 'parallel' });

const data = JSON.parse(readFileSync(resolve('src/game/data/tanks.json'), 'utf8'));
const first: TankDesign = { ...data.avatar_defaults[0], id: 'L10000001', name: 'Address one' };
const second: TankDesign = { ...data.avatar_defaults[1], id: 'L10000002', name: 'Address two' };
delete first.sourceCode;
delete second.sourceCode;

/** A profile with the tanks in its library, put in before the page loads. */
async function withLibrary(page: Page) {
  await page.addInitScript(
    (tanks) =>
      localStorage.setItem(
        'soaptank.profile.v1',
        JSON.stringify({
          version: 1,
          creatorHelpSeen: true,
          tanks,
          achievements: [],
          progression: [],
          nextTankId: 10000100,
          settings: {},
        }),
      ),
    [first, second],
  );
}
async function pressPlay(page: Page) {
  await expect(page.getByRole('heading', { name: 'Build a tank out of bubbles.' })).toBeVisible();
  await page.getByRole('button', { name: 'Play' }).click();
}
const where = (page: Page) => {
  const url = new URL(page.url());
  return {
    path: url.pathname,
    layout: url.searchParams.get('layout'),
    tank: url.searchParams.get('tank'),
  };
};
/** Edit a tank of My tanks (the library screen is the same for both editors). */
const editInLibrary = (page: Page, name: string) =>
  page
    .locator('.saved-tanks article')
    .filter({ has: page.getByText(name, { exact: true }) })
    .getByRole('button', { name: 'Edit', exact: true })
    .click();
const editorName = (page: Page) => page.locator('.editor-name strong');
const placed = (page: Page) => page.locator('.editor-count');
const notice = (page: Page) => page.locator('.address-notice').filter({ hasText: /tank/ });
const codeWindow = (page: Page) => page.getByRole('dialog', { name: 'Enter tank code' });

test('a link to a library tank opens it in the new editor, and a reload returns to it', async ({
  page,
}) => {
  const errors = watchForPageErrors(page);
  await withLibrary(page);
  await page.goto('/editor?layout=new&tank=local:L10000001');
  await pressPlay(page);
  await expect(page.locator('.editor-screen')).toBeVisible();
  await expect(page.locator('.creator')).toHaveCount(0);
  await expect(editorName(page)).toHaveText(first.name);
  const count = await placed(page).textContent();
  expect(Number(count)).toBeGreaterThan(0);
  // The address stays as it was: the new editor and the tank.
  expect(where(page)).toEqual({ path: '/editor', layout: 'new', tank: 'local:L10000001' });
  await expect(notice(page)).toHaveCount(0);

  await page.reload();
  await pressPlay(page);
  await expect(page.locator('.editor-screen')).toBeVisible();
  await expect(editorName(page)).toHaveText(first.name);
  await expect(placed(page)).toHaveText(count!);
  expect(where(page)).toEqual({ path: '/editor', layout: 'new', tank: 'local:L10000001' });
  expect(errors).toEqual([]);
});

test('a link to a tank the library lacks opens a new tank in the new editor and says so', async ({
  page,
}) => {
  const errors = watchForPageErrors(page);
  await withLibrary(page);
  await page.goto('/');
  await page.goto('/editor?layout=new&tank=local:L99999999');
  await pressPlay(page);
  await expect(page.locator('.editor-screen')).toBeVisible();
  // The address names what is shown, and still asks for the new editor.
  await expect.poll(() => where(page)).toEqual({ path: '/editor', layout: 'new', tank: null });
  await expect(notice(page)).toContainText('This tank is not in your library');
  await expect(notice(page)).toContainText('workshop');
  await expect(placed(page)).toHaveText('0');

  await page.reload();
  await pressPlay(page);
  await expect(page.locator('.editor-screen')).toBeVisible();
  await expect(notice(page)).toHaveCount(0);
  // Rewritten, not pushed on: Back leaves the link, to the entry before it.
  await page.goBack();
  await expect.poll(() => where(page).path).toBe('/');
  expect(errors).toEqual([]);
});

test('a tank opened from My tanks is in the new editor and in its address; a reload keeps both', async ({
  page,
}) => {
  const errors = watchForPageErrors(page);
  await withLibrary(page);
  await page.goto('/editor?layout=new');
  await pressPlay(page);
  await expect(page.locator('.editor-screen')).toBeVisible();
  expect(where(page)).toEqual({ path: '/editor', layout: 'new', tank: null });
  await page.getByRole('button', { name: 'Menu', exact: true }).click();
  await waitForMainMenu(page);
  await openMyTanks(page);
  await editInLibrary(page, second.name);
  await expect(page.locator('.editor-screen')).toBeVisible();
  await expect(editorName(page)).toHaveText(second.name);
  await expect
    .poll(() => where(page))
    .toEqual({ path: '/editor', layout: 'new', tank: 'local:L10000002' });

  await page.reload();
  await pressPlay(page);
  await expect(page.locator('.editor-screen')).toBeVisible();
  await expect(editorName(page)).toHaveText(second.name);
  expect(where(page)).toEqual({ path: '/editor', layout: 'new', tank: 'local:L10000002' });
  expect(errors).toEqual([]);
});

test('Back and Forward between the library and the new editor open the same tank each time', async ({
  page,
}) => {
  const errors = watchForPageErrors(page);
  await withLibrary(page);
  await page.goto('/editor?layout=new&tank=local:L10000001');
  await pressPlay(page);
  await expect(editorName(page)).toHaveText(first.name);
  await page.getByRole('button', { name: 'Menu', exact: true }).click();
  await waitForMainMenu(page);
  await openMyTanks(page);
  await editInLibrary(page, second.name);
  await expect(editorName(page)).toHaveText(second.name);

  // Back leaves the editor at once (it has no dialog to ask first) and leaves no entry of the
  // editor behind: the next Back is the menu, and Forward twice is the editor again.
  await page.goBack();
  await expect(page.getByRole('heading', { name: 'MY TANKS' })).toBeVisible();
  await page.goBack();
  await waitForMainMenu(page);
  await page.goForward();
  await expect(page.getByRole('heading', { name: 'MY TANKS' })).toBeVisible();
  await page.goForward();
  await expect(editorName(page)).toHaveText(second.name);
  expect(where(page)).toEqual({ path: '/editor', layout: 'new', tank: 'local:L10000002' });
  // Back to the first entry (the link): its tank shows again.
  await page.goBack();
  await page.goBack();
  await waitForMainMenu(page);
  await page.goBack();
  await expect(page.locator('.editor-screen')).toBeVisible();
  await expect(editorName(page)).toHaveText(first.name);
  expect(where(page)).toEqual({ path: '/editor', layout: 'new', tank: 'local:L10000001' });
  expect(errors).toEqual([]);
});

test('Back with a window open keeps the new editor, its tank and its address', async ({ page }) => {
  const errors = watchForPageErrors(page);
  await withLibrary(page);
  await page.goto('/editor?layout=new');
  await pressPlay(page);
  await expect(page.locator('.editor-screen')).toBeVisible();
  await page.getByRole('button', { name: 'Menu', exact: true }).click();
  await waitForMainMenu(page);
  await openMyTanks(page);
  await editInLibrary(page, first.name);
  await expect(page.locator('.editor-screen')).toBeVisible();
  await expect(editorName(page)).toHaveText(first.name);
  const address = { path: '/editor', layout: 'new', tank: 'local:L10000001' };
  await expect.poll(() => where(page)).toEqual(address);

  // The window is open: Back does nothing but put the editor's address back on top.
  await page.getByRole('button', { name: 'Enter tank code', exact: true }).click();
  await expect(codeWindow(page)).toBeVisible();
  await page.goBack();
  await expect.poll(() => where(page)).toEqual(address);
  await expect(codeWindow(page)).toBeVisible();
  await expect(editorName(page)).toHaveText(first.name);
  await expect(page.locator('.editor-screen')).toBeVisible();

  // With the window closed, Back leaves for My tanks, as it does for the editor's own button.
  await page.keyboard.press('Escape');
  await expect(codeWindow(page)).toHaveCount(0);
  await page.goBack();
  await expect(page.getByRole('heading', { name: 'MY TANKS' })).toBeVisible();
  expect(errors).toEqual([]);
});
