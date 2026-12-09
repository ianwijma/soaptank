import { expect, test, type Page } from '@playwright/test';
import { builtInTanks } from './helpers/built-in-tanks';
import { encodeFixtureBuild } from './helpers/tank-code';
import { openGame, watchForPageErrors } from './helpers/journey/app';

// Decision 173: the Enemy sources screen has a "Weekly pack" tile of its own, switched on and off
// apart from "Subscribed tanks", off until ticked. Tanks that still carry the pack mark fight
// through it; a tank that became a normal subscription counts under "Subscribed tanks". It replaced
// the "Coming with the workshop" placeholder tile.
const BUILT_IN = builtInTanks.enemy_tanks.length;
const subscription = (id: string, name: string, code: string, pack?: string) => ({
  id,
  version: 1,
  code,
  name,
  handle: 'ann',
  latestVersion: 1,
  seenVersion: 1,
  uses: 1,
  ...(pack ? { pack } : {}),
});
const code = (index: number) => encodeFixtureBuild(builtInTanks.enemy_tanks[index]);
const WEEK = '2026-12-04';
// Two tanks that came with the pack, and one the player kept: a normal subscription.
const HELD = [
  subscription('pack-one', 'Pack foe 1', code(0), WEEK),
  subscription('pack-two', 'Pack foe 2', code(1), WEEK),
  subscription('kept-one', 'Kept foe', code(2)),
];

const dialog = (page: Page) => page.getByRole('dialog', { name: 'Enemy sources' });
const total = (page: Page) => dialog(page).getByTestId('pool-total');
const weeklyTile = (page: Page) => dialog(page).getByRole('checkbox', { name: /Weekly pack/ });
const subscribedTile = (page: Page) =>
  dialog(page).getByRole('checkbox', { name: /Subscribed tanks/ });
const storedChoice = (page: Page) =>
  page.evaluate(() => JSON.parse(localStorage.getItem('soaptank.profile.v1')!).enemySources);

async function withSubscriptions(page: Page, subscriptions: unknown[], enemySources?: unknown) {
  // The workshop is out of reach: the start-up check for removed tanks must not ask the real one
  // about these made-up ids and drop them.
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
      ...(enemySources ? { enemySources } : {}),
    },
  );
}

test('the Weekly pack tile replaces the "Coming with the workshop" placeholder', async ({
  page,
}) => {
  await withSubscriptions(page, HELD);
  await openGame(page);
  await page.getByRole('button', { name: 'Enemy sources', exact: true }).click();
  await expect(dialog(page)).toBeVisible();
  await expect(dialog(page).getByText('Coming with the workshop')).toHaveCount(0);
  await expect(dialog(page).getByText('Installed packs')).toHaveCount(0);
  await expect(weeklyTile(page)).toBeVisible();
});

test('the Weekly pack tile is off until ticked, shows the pack’s date and tank count, and adds the pack tanks', async ({
  page,
}) => {
  const errors = watchForPageErrors(page);
  await withSubscriptions(page, HELD);
  await openGame(page);
  await page.getByRole('button', { name: 'Enemy sources', exact: true }).click();
  await expect(weeklyTile(page)).not.toBeChecked();
  await expect(weeklyTile(page)).toBeEnabled();
  await expect(dialog(page).getByText('Week 49 · 4 Dec · 2 enemy tanks')).toBeVisible();
  await expect(total(page)).toHaveText(String(BUILT_IN));

  await weeklyTile(page).check();
  await expect(dialog(page).getByRole('radio', { name: 'Mixed' })).toBeChecked();
  await expect(total(page)).toHaveText(String(BUILT_IN + 2));
  await expect(dialog(page).locator('.sources-chips li[data-weekly="true"]')).toHaveText([
    'Pack foe 1',
    'Pack foe 2',
  ]);
  // Apart from the subscribed tanks: ticking the pack leaves them off.
  await expect(subscribedTile(page)).not.toBeChecked();

  // Community only: just the pack's tanks. Unticking them goes back to built-in only.
  await dialog(page).getByRole('radio', { name: 'Community only' }).check();
  await expect(total(page)).toHaveText('2');
  await weeklyTile(page).uncheck();
  await expect(dialog(page).getByRole('radio', { name: 'Built-in only' })).toBeChecked();
  await expect(total(page)).toHaveText(String(BUILT_IN));
  expect(errors).toEqual([]);
});

test('a kept tank counts under Subscribed tanks, the pack tanks under Weekly pack, and each switches apart', async ({
  page,
}) => {
  await withSubscriptions(page, HELD);
  await openGame(page);
  await page.getByRole('button', { name: 'Enemy sources', exact: true }).click();
  await expect(dialog(page).getByText('1 enemy tanks you follow')).toBeVisible();
  await subscribedTile(page).check();
  await expect(total(page)).toHaveText(String(BUILT_IN + 1));
  await expect(dialog(page).locator('.sources-chips li[data-subscribed="true"]')).toHaveText([
    'Kept foe',
  ]);
  await expect(weeklyTile(page)).not.toBeChecked();

  await weeklyTile(page).check();
  await expect(total(page)).toHaveText(String(BUILT_IN + 3));
  await subscribedTile(page).uncheck();
  await expect(weeklyTile(page)).toBeChecked();
  await expect(total(page)).toHaveText(String(BUILT_IN + 2));
});

test('with no pack subscribed the tile is disabled and says so', async ({ page }) => {
  await withSubscriptions(page, [HELD[2]]);
  await openGame(page);
  await page.getByRole('button', { name: 'Enemy sources', exact: true }).click();
  await expect(weeklyTile(page)).toBeDisabled();
  await expect(
    dialog(page).getByText('No weekly pack subscribed. Install one in the workshop.'),
  ).toBeVisible();
  await expect(total(page)).toHaveText(String(BUILT_IN));
});

test('a pack with no tank for the enemy role is shown, disabled, and not called "no pack"', async ({
  page,
}) => {
  const playerOnly = subscription(
    'pack-driver',
    'Pack driver',
    encodeFixtureBuild(builtInTanks.avatar_defaults[0]),
    WEEK,
  );
  await withSubscriptions(page, [playerOnly]);
  await openGame(page);
  await page.getByRole('button', { name: 'Enemy sources', exact: true }).click();
  await expect(weeklyTile(page)).toBeDisabled();
  await expect(dialog(page).getByText('Week 49 · 4 Dec · no enemy tanks')).toBeVisible();
  await expect(dialog(page).getByText('No weekly pack subscribed')).toHaveCount(0);
});

test('the choice is kept when the run starts, and the run begins with the pack tanks', async ({
  page,
}) => {
  const errors = watchForPageErrors(page);
  await withSubscriptions(page, HELD);
  await openGame(page);
  await page.getByRole('button', { name: 'Enemy sources', exact: true }).click();
  await weeklyTile(page).check();
  await dialog(page).getByRole('radio', { name: 'Community only' }).check();
  await dialog(page).getByRole('button', { name: 'PLAY', exact: true }).click();
  await expect(page.locator('.game-canvas canvas')).toBeVisible({ timeout: 30000 });
  expect(await storedChoice(page)).toEqual({ mix: 'community', sources: ['weekly-pack'] });
  expect(errors).toEqual([]);
});

test('a profile stored with the Weekly pack on shows it on again after a restart (decision 161)', async ({
  page,
}) => {
  await withSubscriptions(page, HELD, { mix: 'community', sources: ['weekly-pack'] });
  await openGame(page);
  await page.getByRole('button', { name: 'Enemy sources', exact: true }).click();
  await expect(dialog(page).getByRole('radio', { name: 'Community only' })).toBeChecked();
  await expect(weeklyTile(page)).toBeChecked();
  await expect(subscribedTile(page)).not.toBeChecked();
  await expect(total(page)).toHaveText('2');
});
