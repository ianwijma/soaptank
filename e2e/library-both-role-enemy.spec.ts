import { expect, test, type Page } from '@playwright/test';
import { builtInTanks } from './helpers/built-in-tanks';
import { openGame, watchForPageErrors } from './helpers/journey/app';
import { leaveEditor, openEditor, placePart, renameTank } from './helpers/journey/editor';
import { waitForMainMenu } from './helpers/main-menu';
import { marksOfCode } from './helpers/tank-code';
import { withWorld } from './helpers/wide-window';

// Decision 183 (maintainer, 2026-12-09): a library tank with both role boxes ticked, which is the
// default for every new tank (decision 169), is an upgrade choice and also fights as an enemy: in
// the arena's opponent list, in the run's enemy pool and in the Enemy sources count.
const BUILT_IN = builtInTanks.enemy_tanks.length;
const NAME = 'Both Ways';

const dialog = (page: Page) => page.getByRole('dialog', { name: 'Enemy sources' });
const total = (page: Page) => dialog(page).getByTestId('pool-total');
const stored = (page: Page) =>
  page.evaluate(
    (name) =>
      (
        JSON.parse(localStorage.getItem('soaptank.profile.v1')!).tanks as {
          name: string;
          avatar: boolean;
          sourceCode?: string;
        }[]
      ).filter((tank) => tank.name === name),
    NAME,
  );

/** A new tank saved with the defaults, role boxes untouched, from the menu's "Enemy tank creator". */
async function saveNewTankWithDefaults(page: Page) {
  await openEditor(page);
  await placePart(page, 'Small Bubble');
  // Both boxes are ticked, so the tank needs a weapon, as a tank the player uses always did.
  await page
    .getByRole('group', { name: 'Part categories' })
    .getByRole('button', { name: 'Primary', exact: true })
    .click();
  await placePart(page, 'Basic Cannon');
  await renameTank(page, NAME);
  const tools = page.getByLabel('Editor tools');
  await tools.getByRole('button', { name: /^Save/ }).click();
  await expect(tools.getByRole('button', { name: 'Saved', exact: true })).toBeVisible();
  await leaveEditor(page);
  await waitForMainMenu(page);
}

test('a new tank saved with the defaults is an arena opponent, counted as an enemy, and an upgrade choice', async ({
  page,
}) => {
  test.setTimeout(150000);
  const errors = watchForPageErrors(page);
  await openGame(page);
  await saveNewTankWithDefaults(page);
  const [saved] = await stored(page);
  expect(saved.avatar).toBe(true);
  expect(marksOfCode(saved.sourceCode!)).toEqual({ enemy: true, player: true });

  // The Enemy sources screen counts it: one tank from the library, and the pool grows by one.
  await page.getByRole('button', { name: 'Enemy sources', exact: true }).click();
  await expect(dialog(page).getByText('1 from your library')).toBeVisible();
  await expect(total(page)).toHaveText(String(BUILT_IN));
  const library = dialog(page).getByRole('checkbox', { name: /My enemy tanks/ });
  await expect(library).toBeEnabled();
  await library.check();
  await expect(dialog(page).getByRole('radio', { name: 'Mixed' })).toBeChecked();
  await expect(total(page)).toHaveText(String(BUILT_IN + 1));
  await dialog(page).getByRole('button', { name: 'Close' }).click();

  // The arena lists it among the opponents, under "My tanks", and spawns it as an enemy.
  await page.getByRole('button', { name: 'Test arena', exact: true }).click();
  const arena = page.getByRole('region', { name: 'Test arena' });
  await expect(arena).toBeVisible({ timeout: 30000 });
  await expect(page.locator('.game-canvas canvas')).toBeVisible({ timeout: 30000 });
  const select = arena.getByRole('combobox', { name: 'Enemy' });
  await expect(select.locator('optgroup[label="My tanks"] option')).toHaveText([NAME]);
  await select.selectOption({ label: NAME });
  await arena.getByRole('button', { name: 'Spawn enemy' }).click();
  await expect
    .poll(() =>
      withWorld(page, (world) =>
        world.field.enemies.map((tank: { design: { name: string; avatar: boolean } }) => [
          tank.design.name,
          tank.design.avatar,
        ]),
      ),
    )
    .toEqual([[NAME, false]]);
  await page.goBack();
  await waitForMainMenu(page);

  // A run takes it into its enemy pool, and it is also a tank the player can change into.
  await page.getByRole('button', { name: 'Enemy sources', exact: true }).click();
  // (Closing the screen kept nothing: the choice is stored when a run begins.)
  await library.check();
  await expect(total(page)).toHaveText(String(BUILT_IN + 1));
  await dialog(page).getByRole('button', { name: 'PLAY', exact: true }).click();
  await expect(page.locator('.game-canvas canvas')).toBeVisible({ timeout: 30000 });
  await expect
    .poll(() =>
      withWorld(page, (world) => [
        world.localTanks.map((tank: { name: string; avatar: boolean }) => [tank.name, tank.avatar]),
        world.avatarLibrary.map((tank: { name: string; avatar: boolean }) => [
          tank.name,
          tank.avatar,
        ]),
      ]),
    )
    .toEqual([[[NAME, false]], [[NAME, true]]]);
  await page.locator('.game-canvas').focus();
  await withWorld(page, (world) => {
    world.growth = world.growthLength;
  });
  const menu = page.getByRole('dialog', { name: 'Upgrade your tank', exact: true });
  await expect(menu).toBeVisible({ timeout: 30000 });
  await menu.getByRole('button', { name: /^Browse and search all \d+ tanks/ }).click();
  const list = menu.getByRole('region', { name: 'All tanks' });
  await expect(list).toBeVisible();
  await list
    .getByRole('group', { name: 'Show' })
    .getByRole('button', { name: 'My tanks', exact: true })
    .click();
  await expect(list.locator('.upgrade-row')).toHaveCount(1);
  await expect(list.locator('.upgrade-row').first()).toContainText(NAME);
  expect(errors).toEqual([]);
});
