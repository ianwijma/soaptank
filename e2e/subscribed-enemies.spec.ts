import { expect, test, type Page } from '@playwright/test';
import { builtInTanks } from './helpers/built-in-tanks';
import { encodeFixtureBothRoles, encodeFixtureBuild } from './helpers/tank-code';
import { openGame, watchForPageErrors } from './helpers/journey/app';

// Workstream G, G13 (decision 151): subscribed tanks are enemies only when their own source on the
// Enemy sources screen is switched on, off until the player ticks it. A run begun with it keeps the
// tanks it began with.
const BUILT_IN = builtInTanks.enemy_tanks.length;
const subscription = (id: string, name: string, code: string) => ({
  id,
  version: 1,
  code,
  name,
  handle: 'ann',
  latestVersion: 1,
  seenVersion: 1,
  uses: 1,
});
// Two for the enemy role, one that is the player's (never an enemy).
const FOLLOWED = [
  subscription('foe-one', 'Followed foe 1', encodeFixtureBuild(builtInTanks.enemy_tanks[0])),
  subscription('foe-two', 'Followed foe 2', encodeFixtureBuild(builtInTanks.enemy_tanks[1])),
  subscription('mine-one', 'Followed driver', encodeFixtureBuild(builtInTanks.avatar_defaults[0])),
];

const dialog = (page: Page) => page.getByRole('dialog', { name: 'Enemy sources' });
const total = (page: Page) => dialog(page).getByTestId('pool-total');
const tile = (page: Page) => dialog(page).getByRole('checkbox', { name: /Subscribed tanks/ });
const storedChoice = (page: Page) =>
  page.evaluate(() => JSON.parse(localStorage.getItem('soaptank.profile.v1')!).enemySources);

async function withSubscriptions(page: Page, subscriptions: unknown[]) {
  // The workshop is out of reach: the start-up check for removed tanks (G19) must not ask the
  // real one about these made-up ids and drop them.
  await page.route(/^https:\/\/api-soaptank\.wijma\.cloud\//, (route) =>
    route.abort('connectionrefused'),
  );
  await page.addInitScript(
    (record) => {
      if (!localStorage.getItem('soaptank.profile.v1'))
        localStorage.setItem('soaptank.profile.v1', JSON.stringify(record));
    },
    {
      version: 10,
      creatorHelpSeen: true,
      tanks: [],
      achievements: [],
      progression: [],
      nextTankId: 10000100,
      settings: {},
      subscriptions,
    },
  );
}

test('the Subscribed tanks source is off until ticked, then adds the enemy-role tanks to the pool', async ({
  page,
}) => {
  const errors = watchForPageErrors(page);
  await withSubscriptions(page, FOLLOWED);
  await openGame(page);
  await page.getByRole('button', { name: 'Enemy sources', exact: true }).click();
  await expect(dialog(page)).toBeVisible();
  // Off by default, with the pool the built-in tanks only; the player's tank is not counted.
  await expect(tile(page)).not.toBeChecked();
  await expect(tile(page)).toBeEnabled();
  await expect(dialog(page).getByText('2 enemy tanks you follow')).toBeVisible();
  await expect(total(page)).toHaveText(String(BUILT_IN));

  await tile(page).check();
  await expect(dialog(page).getByRole('radio', { name: 'Mixed' })).toBeChecked();
  await expect(total(page)).toHaveText(String(BUILT_IN + 2));
  await expect(dialog(page).locator('.sources-chips li[data-subscribed="true"]')).toHaveText([
    'Followed foe 1',
    'Followed foe 2',
  ]);
  await expect(dialog(page).getByText('Followed driver')).toHaveCount(0);

  // Community only: just the followed tanks. Unticking them goes back to built-in only.
  await dialog(page).getByRole('radio', { name: 'Community only' }).check();
  await expect(total(page)).toHaveText('2');
  await tile(page).uncheck();
  await expect(dialog(page).getByRole('radio', { name: 'Built-in only' })).toBeChecked();
  await expect(total(page)).toHaveText(String(BUILT_IN));

  // Picking a mix with community tanks, with no saved tank, switches the subscribed source on.
  await dialog(page).getByRole('radio', { name: 'Mixed' }).check();
  await expect(tile(page)).toBeChecked();
  await expect(total(page)).toHaveText(String(BUILT_IN + 2));
  expect(errors).toEqual([]);
});

test('the choice is kept when the run starts, and the run begins with the followed tanks', async ({
  page,
}) => {
  const errors = watchForPageErrors(page);
  await withSubscriptions(page, FOLLOWED);
  await openGame(page);
  await page.getByRole('button', { name: 'Enemy sources', exact: true }).click();
  await tile(page).check();
  await dialog(page).getByRole('radio', { name: 'Community only' }).check();
  await dialog(page).getByRole('button', { name: 'PLAY', exact: true }).click();
  await expect(page.locator('.game-canvas canvas')).toBeVisible({ timeout: 30000 });
  expect(await storedChoice(page)).toEqual({ mix: 'community', sources: ['subscribed'] });
  expect(errors).toEqual([]);
});

test('with no subscribed tank the source cannot be chosen', async ({ page }) => {
  await withSubscriptions(page, []);
  await openGame(page);
  await page.getByRole('button', { name: 'Enemy sources', exact: true }).click();
  await expect(tile(page)).toBeDisabled();
  await expect(dialog(page).getByText('0 enemy tanks you follow')).toBeVisible();
  await expect(dialog(page).getByRole('radio', { name: 'Mixed' })).toBeDisabled();
  await expect(total(page)).toHaveText(String(BUILT_IN));
});

test('a subscribed tank for the player alone is never an enemy, even with the source on', async ({
  page,
}) => {
  await withSubscriptions(page, [FOLLOWED[2]]);
  await openGame(page);
  await page.getByRole('button', { name: 'Enemy sources', exact: true }).click();
  // Only a tank for the player: nothing to follow as an enemy.
  await expect(tile(page)).toBeDisabled();
  await expect(dialog(page).getByText('0 enemy tanks you follow')).toBeVisible();
  await expect(total(page)).toHaveText(String(BUILT_IN));
});

test('a subscribed tank for both roles joins the enemies when the source is on (decision 160)', async ({
  page,
}) => {
  const errors = watchForPageErrors(page);
  await withSubscriptions(page, [
    subscription('both-one', 'Both ways', encodeFixtureBothRoles(builtInTanks.avatar_defaults[0])),
  ]);
  await openGame(page);
  await page.getByRole('button', { name: 'Enemy sources', exact: true }).click();
  await expect(dialog(page).getByText('1 enemy tanks you follow')).toBeVisible();
  await expect(total(page)).toHaveText(String(BUILT_IN));
  await tile(page).check();
  await expect(total(page)).toHaveText(String(BUILT_IN + 1));
  await expect(dialog(page).locator('.sources-chips li[data-subscribed="true"]')).toHaveText([
    'Both ways',
  ]);
  expect(errors).toEqual([]);
});
