import { builtInTanks } from './helpers/built-in-tanks';
import { expect, test, type Page } from '@playwright/test';
import { ARENA_EDITOR_TEST_ID } from '../src/game/core/arena-setup';
import type { TankDesign } from '../src/game/core/types';
import { openMyTanks } from './helpers/journey/editor';
import { backToMainMenu, watchForPageErrors } from './helpers/journey/app';
import { waitForMainMenu } from './helpers/main-menu';
import { encodeFixtureTank } from './helpers/tank-code';
import { withWorld } from './helpers/wide-window';

// The new editor's "Test in arena" (docs/v2-plan.md, section 8 step 9, row E19): the arena drives
// a player tank or fights an enemy tank, and leaving it returns to the editor with the work and
// its undo and redo; a build that cannot be saved says what is missing instead.
test.describe.configure({ mode: 'parallel' });

const avatars: (TankDesign & { sourceCode?: string })[] = builtInTanks.avatar_defaults;
const starter = avatars[0];
const other = avatars.find((tank) => tank.id === 'A10000057')!;
const base = { ...starter, sourceCode: undefined };
const player: TankDesign = { ...base, id: 'L10000001', name: 'Round tripper', avatar: true };
const enemy: TankDesign = { ...base, id: 'L10000002', name: 'Test opponent', avatar: false };

const undo = (page: Page) => page.getByRole('button', { name: 'Undo', exact: true });
const redo = (page: Page) => page.getByRole('button', { name: 'Redo', exact: true });
const placed = (page: Page) => page.locator('.editor-count');
const arena = (page: Page) => page.getByRole('region', { name: 'Test arena' });

/** Opens `tank` of the library in the new editor, through the menu and My tanks. */
async function openLibraryEditor(page: Page, tank: TankDesign, progression: TankDesign[] = []) {
  await page.addInitScript(
    ({ tank, progression }) => {
      localStorage.setItem(
        'soaptank.profile.v1',
        JSON.stringify({
          version: 1,
          creatorHelpSeen: true,
          tanks: [tank],
          achievements: [],
          progression,
          nextTankId: 10000100,
          settings: {},
        }),
      );
    },
    { tank, progression },
  );
  await page.goto('/editor');
  await expect(page.getByRole('heading', { name: 'Build a tank out of bubbles.' })).toBeVisible();
  await page.getByRole('button', { name: 'Play' }).click();
  await expect(page.locator('.editor-screen')).toBeVisible();
  await page.getByRole('button', { name: 'Menu', exact: true }).click();
  await waitForMainMenu(page);
  await openMyTanks(page);
  await page
    .locator('.saved-tanks article')
    .filter({ has: page.getByText(tank.name, { exact: true }) })
    .getByRole('button', { name: 'Edit', exact: true })
    .click();
  await expect(page.locator('.editor-screen')).toBeVisible();
}

/** Enters `other`'s code and loads it, then undoes it: one step to undo and one to redo. */
async function loadThenUndo(page: Page) {
  await page.getByRole('button', { name: 'Enter tank code', exact: true }).click();
  const window = page.getByRole('dialog', { name: 'Enter tank code' });
  await window.getByRole('textbox', { name: 'Tank code' }).fill(other.sourceCode!);
  await window.getByRole('button', { name: 'LOAD IN EDITOR' }).click();
  await expect(placed(page)).toHaveText(String(other.parts.length));
  await undo(page).click();
  await expect(placed(page)).toHaveText(String(starter.parts.length));
  await expect(redo(page)).toBeEnabled();
}

const testInArena = async (page: Page) => {
  await page.getByRole('button', { name: 'Test in arena', exact: true }).click();
  await expect(arena(page)).toBeVisible({ timeout: 30000 });
};

/** After the arena: the editor again, with its work and the undo and redo it had. */
async function expectEditorBack(page: Page) {
  await expect(page.locator('.editor-screen')).toBeVisible();
  await expect(arena(page)).toHaveCount(0);
  await expect(placed(page)).toHaveText(String(starter.parts.length));
  await expect(undo(page)).toBeEnabled();
  await expect(redo(page)).toBeEnabled();
  await redo(page).click();
  await expect(placed(page)).toHaveText(String(other.parts.length));
  await undo(page).click();
  await undo(page).click();
  await expect(placed(page)).toHaveText('0');
  await expect(undo(page)).toBeDisabled();
}

test('a player tank is driven in the arena, and the browser Back returns to the editor', async ({
  page,
}) => {
  const errors = watchForPageErrors(page);
  await openLibraryEditor(page, player);
  await loadThenUndo(page);

  await testInArena(page);
  expect(await withWorld(page, (world) => world.player.design.id as string)).toBe(player.id);
  expect(await withWorld(page, (world) => world.field.enemies.length as number)).toBe(0);

  await page.goBack();
  await expectEditorBack(page);
  expect(errors).toEqual([]);
});

test('the arena pause menu returns to the editor, not the main menu', async ({ page }) => {
  const errors = watchForPageErrors(page);
  await openLibraryEditor(page, player);
  await loadThenUndo(page);

  await testInArena(page);
  await page.getByRole('button', { name: 'Pause game' }).click();
  await page
    .getByRole('dialog', { name: 'Paused', exact: true })
    .getByRole('button', { name: 'Main menu', exact: true })
    .click();
  await expectEditorBack(page);

  // The history holds one editor entry, so Back leaves the editor for My tanks, not the arena.
  await page.goBack();
  await expect(page.getByRole('heading', { name: 'MY TANKS' })).toBeVisible();
  await expect(page.locator('.editor-screen')).toHaveCount(0);

  // A visit to the arena from the menu afterwards is a plain one: it leaves for the menu.
  await backToMainMenu(page);
  await page.getByRole('button', { name: 'Test arena', exact: true }).click();
  await expect(arena(page)).toBeVisible({ timeout: 30000 });
  await page.getByRole('button', { name: 'Pause game' }).click();
  await page
    .getByRole('dialog', { name: 'Paused', exact: true })
    .getByRole('button', { name: 'Main menu', exact: true })
    .click();
  await waitForMainMenu(page);
  expect(errors).toEqual([]);
});

test('a device that refused the draft still says so after the arena', async ({ page }) => {
  await page.addInitScript(() => {
    const set = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key: string, value: string) {
      if (key.includes('editor-drafts')) throw new Error('quota');
      return set.call(this, key, value);
    };
  });
  await openLibraryEditor(page, player);
  await loadThenUndo(page);
  await expect(page.locator('.editor-draft')).toHaveText('Draft not saved on this device');
  await testInArena(page);
  await page.goBack();
  await expect(page.locator('.editor-screen')).toBeVisible();
  await expect(placed(page)).toHaveText(String(starter.parts.length));
  await expect(page.locator('.editor-draft')).toHaveText('Draft not saved on this device');
});

test('an enemy tank is the opponent of the last-used player tank', async ({ page }) => {
  const errors = watchForPageErrors(page);
  await openLibraryEditor(page, enemy, [other]);
  await testInArena(page);
  expect(await withWorld(page, (world) => world.player.design.name as string)).toBe(other.name);
  await expect
    .poll(() =>
      withWorld(page, (world) =>
        world.field.enemies.map((tank: { design: { id: string } }) => tank.design.id),
      ),
    )
    .toEqual([ARENA_EDITOR_TEST_ID]);
  // It is in the opponent list too, as the editor has it.
  await expect(arena(page).getByRole('combobox')).toContainText('Test opponent');
  expect(errors).toEqual([]);
});

test('an enemy tank is fought by the basic tank when no player tank was used', async ({ page }) => {
  await openLibraryEditor(page, enemy);
  await testInArena(page);
  expect(await withWorld(page, (world) => world.player.design.avatar as boolean)).toBe(true);
  expect(await withWorld(page, (world) => world.player.design.id as string)).not.toBe(
    ARENA_EDITOR_TEST_ID,
  );
  await expect
    .poll(() =>
      withWorld(page, (world) =>
        world.field.enemies.map((tank: { design: { id: string } }) => tank.design.id),
      ),
    )
    .toEqual([ARENA_EDITOR_TEST_ID]);
});

test('an enemy tank with a built-in tank’s id is still the build that is fought', async ({
  page,
}) => {
  await openLibraryEditor(page, { ...enemy, id: 'E10000047', name: 'Not Loki' });
  await testInArena(page);
  await expect
    .poll(() =>
      withWorld(page, (world) =>
        world.field.enemies.map((tank: { design: { name: string } }) => tank.design.name),
      ),
    )
    .toEqual(['Not Loki']);
});

test('an unfinished or invalid build says what is missing and stays in the editor', async ({
  page,
}) => {
  const errors = watchForPageErrors(page);
  await page.goto('/editor');
  await expect(page.getByRole('heading', { name: 'Build a tank out of bubbles.' })).toBeVisible();
  await page.getByRole('button', { name: 'Play' }).click();
  await expect(page.locator('.editor-screen')).toBeVisible();
  const notice = page.locator('.editor-notice');

  // Nothing on the tank.
  await page.getByRole('button', { name: 'Test in arena', exact: true }).click();
  // A new tank has both role boxes ticked (decision 169): it is the player's, so it asks for a
  // weapon first. With "by the player" unticked it is an enemy and asks for a bubble.
  await expect(notice).toHaveText('You must have at least 1 weapon to test an Avatar tank');
  await page.getByTestId('editor-roles').getByRole('checkbox', { name: 'by the player' }).uncheck();
  await page.getByRole('button', { name: 'Test in arena', exact: true }).click();
  await expect(notice).toHaveText('You must have at least 1 bubble to test a tank');
  await expect(arena(page)).toHaveCount(0);

  // A part past the edge: loaded as it is, listed invalid, and the test refuses it as Save would.
  const past: TankDesign = structuredClone(starter);
  delete past.sourceCode;
  past.parts[0].x = 1500;
  await page.getByRole('button', { name: 'Enter tank code', exact: true }).click();
  const window = page.getByRole('dialog', { name: 'Enter tank code' });
  await window.getByRole('textbox', { name: 'Tank code' }).fill(encodeFixtureTank(past));
  await window.getByRole('button', { name: 'LOAD IN EDITOR' }).click();
  await expect(placed(page)).toHaveText(String(past.parts.length));
  await page.getByRole('button', { name: 'Test in arena', exact: true }).click();
  await expect(notice).toHaveText('Past the edge: move it inside to save');
  await expect(arena(page)).toHaveCount(0);
  await expect(page.locator('.editor-screen')).toBeVisible();
  await expect(undo(page)).toBeEnabled();
  expect(errors).toEqual([]);
});
