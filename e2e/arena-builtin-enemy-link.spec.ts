import { expect, test, type Page } from '@playwright/test';
import { passStartScreen } from './helpers/start-screen';
import { builtInTanks } from './helpers/built-in-tanks';
import { watchForPageErrors } from './helpers/journey/app';
import { withWorld } from './helpers/wide-window';

// Decisions 187 and 196 (maintainer, 2026-12-09): a built-in enemy tank picked as the arena's
// opponent is named in the address and the Share link as `enemy=builtin:<id>` (the pattern of
// `local:` for a library tank; a workshop tank stays a bare id). A tank only the player's library
// holds is not named. A reload keeps the built-in opponent. The role rule of decision 188 applies.
test.describe.configure({ mode: 'parallel' });

const API_HOST = /^https:\/\/api-soaptank\.wijma\.cloud\//;
const FOE = builtInTanks.enemy_tanks[0];
const OTHER_FOE = builtInTanks.enemy_tanks[1];
const PLAYER = builtInTanks.avatar_defaults[1];
/** A tank of the player's own library, for the enemy role alone: it stands in the arena's list. */
const MINE = { ...FOE, id: 'L10000001', name: 'Only Mine', avatar: false };

async function open(page: Page, address: string, tanks: unknown[] = []) {
  // The workshop is never asked for a built-in tank: any answer would be a failure of the test.
  await page.route(API_HOST, (route) =>
    route.fulfill({
      status: 404,
      headers: { 'access-control-allow-origin': '*' },
      body: '{}',
    }),
  );
  await page.addInitScript((seed) => {
    // Only the first load seeds it: a reload keeps what the player did.
    if (localStorage.getItem('soaptank.profile.v1') === null)
      localStorage.setItem('soaptank.profile.v1', JSON.stringify(seed));
  }, profile(tanks));
  await page.goto(address);
  await expect(page.getByRole('heading', { name: 'Build a tank out of bubbles.' })).toBeVisible();
  await play(page);
}
const profile = (tanks: unknown[]) => ({
  version: 10,
  creatorHelpSeen: true,
  tanks,
  achievements: [],
  progression: [],
  nextTankId: 10000100,
  settings: {},
  subscriptions: [],
});
async function play(page: Page) {
  await passStartScreen(page);
  await expect(arena(page)).toBeVisible({ timeout: 30000 });
  await expect(page.locator('.game-canvas canvas')).toBeVisible({ timeout: 30000 });
}
const arena = (page: Page) => page.getByRole('region', { name: 'Test arena' });
const notice = (page: Page) => page.locator('.address-notice').filter({ hasText: /tank/ });
const enemyOf = (page: Page) => new URL(page.url()).searchParams.get('enemy');
/** The enemies standing in the field now, by design id. */
const standing = (page: Page) =>
  withWorld(page, (world) =>
    world.field.enemies.map((tank: { design: { id: string } }) => tank.design.id),
  );
const spawn = async (page: Page, id: string) => {
  await arena(page).getByRole('combobox', { name: 'Enemy' }).selectOption(id);
  await arena(page).getByRole('button', { name: 'Spawn enemy' }).click();
};

test('a link names a built-in opponent, it stands in the field, and a reload keeps it', async ({
  page,
}) => {
  const errors = watchForPageErrors(page);
  await open(page, `/arena?enemy=builtin:${FOE.id}`);
  await expect(notice(page)).toHaveCount(0);
  await expect.poll(() => standing(page)).toEqual([FOE.id]);
  expect(enemyOf(page)).toBe(`builtin:${FOE.id}`);
  expect(new URL(page.url()).pathname).toBe('/arena');
  await page.reload();
  await play(page);
  await expect.poll(() => standing(page)).toEqual([FOE.id]);
  expect(enemyOf(page)).toBe(`builtin:${FOE.id}`);
  expect(errors).toEqual([]);
});

test('an opponent spawned from the list is named, and the Share link names it too', async ({
  page,
}) => {
  const errors = watchForPageErrors(page);
  await open(page, '/arena');
  // Choosing one in the list names nothing: the list always has one chosen.
  await arena(page).getByRole('combobox', { name: 'Enemy' }).selectOption(FOE.id);
  expect(enemyOf(page)).toBeNull();
  const entries = await page.evaluate(() => history.length);
  await arena(page).getByRole('button', { name: 'Spawn enemy' }).click();
  await expect.poll(() => enemyOf(page)).toBe(`builtin:${FOE.id}`);
  // Another built-in opponent takes the name: the address names one opponent.
  await spawn(page, OTHER_FOE.id);
  await expect.poll(() => enemyOf(page)).toBe(`builtin:${OTHER_FOE.id}`);
  // The address changes in place: no step is added for Back to stop on.
  expect(await page.evaluate(() => history.length)).toBe(entries);
  // The link is the arena's address with the same opponent (no tank was chosen to drive).
  await arena(page).getByRole('button', { name: 'Share tank' }).click();
  await expect(
    page.getByRole('dialog', { name: 'Share tank', exact: true }).getByRole('textbox', {
      name: 'Tank link',
    }),
  ).toHaveValue(`${new URL(page.url()).origin}/arena?enemy=builtin:${OTHER_FOE.id}`);
  expect(errors).toEqual([]);
});

test('a tank only the library holds is not named, and it takes the place of a built-in one', async ({
  page,
}) => {
  const errors = watchForPageErrors(page);
  await open(page, `/arena?enemy=builtin:${FOE.id}`, [MINE]);
  await expect.poll(() => enemyOf(page)).toBe(`builtin:${FOE.id}`);
  await spawn(page, MINE.id);
  await expect.poll(() => standing(page)).toContain(MINE.id);
  await expect.poll(() => enemyOf(page)).toBeNull();
  // And one that was never a built-in opponent is not named from the start.
  await page.goto('/arena');
  await play(page);
  await spawn(page, MINE.id);
  await expect.poll(() => standing(page)).toEqual([MINE.id]);
  expect(enemyOf(page)).toBeNull();
  expect(errors).toEqual([]);
});

test('Restart starts the field over, and the address stops naming the built-in opponent', async ({
  page,
}) => {
  const errors = watchForPageErrors(page);
  await open(page, `/arena?enemy=builtin:${FOE.id}`);
  await expect.poll(() => standing(page)).toEqual([FOE.id]);
  await arena(page).getByRole('button', { name: 'Restart' }).click();
  await expect.poll(() => enemyOf(page)).toBeNull();
  await expect.poll(() => standing(page)).toEqual([]);
  expect(errors).toEqual([]);
});

test('a built-in tank for the player alone is refused as the opponent, with the same message', async ({
  page,
}) => {
  const errors = watchForPageErrors(page);
  await open(page, `/arena?enemy=builtin:${PLAYER.id}`);
  await expect(notice(page)).toContainText('This tank is a player tank and cannot be fought.');
  await expect(notice(page)).toContainText('The arena opens without it.');
  expect(await standing(page)).toEqual([]);
  await expect.poll(() => enemyOf(page)).toBeNull();
  expect(errors).toEqual([]);
});

test('an unknown built-in id gives the message a missing tank gives, and names nothing', async ({
  page,
}) => {
  const errors = watchForPageErrors(page);
  await open(page, '/arena?enemy=builtin:nothing-here');
  await expect(notice(page)).toContainText('This tank is not in the workshop');
  expect(await standing(page)).toEqual([]);
  await expect.poll(() => enemyOf(page)).toBeNull();
  expect(errors).toEqual([]);
});

test('a spelling that is no id is no opponent, and says nothing', async ({ page }) => {
  const errors = watchForPageErrors(page);
  await open(page, `/arena?enemy=builtin:${FOE.id}&enemy=builtin:${OTHER_FOE.id}`);
  await expect(notice(page)).toHaveCount(0);
  expect(await standing(page)).toEqual([]);
  expect(errors).toEqual([]);
});
