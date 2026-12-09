import { expect, test, type Page } from '@playwright/test';
import { builtInTanks } from './helpers/built-in-tanks';
import { watchForPageErrors } from './helpers/journey/app';
import { encodeFixtureBothRoles, encodeFixtureBuild } from './helpers/tank-code';
import { withWorld } from './helpers/wide-window';

// Decision 188 (maintainer, 2026-12-09): a link that names a tank in the wrong role is refused with
// a short message, and the arena opens without that tank, like the message for a removed tank.
// `tank=` is the tank to drive, `enemy=` the opponent; a tank marked for both passes in either.
test.describe.configure({ mode: 'parallel' });

const API_HOST = /^https:\/\/api-soaptank\.wijma\.cloud\//;
const PLAYER_CODE = encodeFixtureBuild(builtInTanks.avatar_defaults[1]);
const ENEMY_CODE = encodeFixtureBuild(builtInTanks.enemy_tanks[0]);
const BOTH_CODE = encodeFixtureBothRoles(builtInTanks.avatar_defaults[0]);
const TANKS: Record<string, string> = {
  driver: PLAYER_CODE,
  foe: ENEMY_CODE,
  either: BOTH_CODE,
};

/** Answers the workshop's tank routes with these tanks. The role is the one the code marks. */
async function fakeWorkshop(page: Page) {
  await page.route(API_HOST, async (route) => {
    const url = new URL(route.request().url());
    const cors = { 'access-control-allow-origin': '*' };
    const id = url.pathname.split('/')[2];
    const code = TANKS[id];
    if (url.pathname === '/exists' || !code)
      return route.fulfill({ status: 404, headers: cors, body: '{}' });
    const summary = {
      version: 1,
      changeNote: null,
      publishedAt: 1,
      tier: 1,
      usableAsEnemy: true,
      usableByPlayer: true,
    };
    return route.fulfill({
      status: 200,
      headers: { ...cors, 'content-type': 'application/json' },
      body: JSON.stringify({
        id,
        name: `Remote ${id}`,
        publisher: { id: 'bob-id', handle: 'bob' },
        latestVersion: 1,
        uses: { total: 5, recent: 1 },
        createdAt: 1,
        updatedAt: 2,
        version: { ...summary, code, fromLevel: null, stats: null, statsVersion: 1 },
        versions: [summary],
      }),
    });
  });
}
const PROFILE = {
  version: 10,
  creatorHelpSeen: true,
  tanks: [],
  achievements: [],
  progression: [],
  nextTankId: 10000100,
  settings: {},
  subscriptions: [],
};
async function open(page: Page, address: string) {
  await fakeWorkshop(page);
  await page.addInitScript((record) => {
    // Only the first load seeds it: a reload keeps what the player did.
    if (localStorage.getItem('soaptank.profile.v1') === null)
      localStorage.setItem('soaptank.profile.v1', JSON.stringify(record));
  }, PROFILE);
  await page.goto(address);
  await expect(page.getByRole('heading', { name: 'Build a tank out of bubbles.' })).toBeVisible();
  await page.getByRole('button', { name: 'Play' }).click();
  await expect(arena(page)).toBeVisible({ timeout: 30000 });
  await expect(page.locator('.game-canvas canvas')).toBeVisible({ timeout: 30000 });
}
const arena = (page: Page) => page.getByRole('region', { name: 'Test arena' });
const notice = (page: Page) => page.locator('.address-notice').filter({ hasText: /tank/ });
const arenaAt = (page: Page) => {
  const url = new URL(page.url());
  return {
    path: url.pathname,
    tank: url.searchParams.get('tank'),
    enemy: url.searchParams.get('enemy'),
  };
};
/** The enemies standing in the field now, by name. */
const standing = (page: Page) =>
  withWorld(page, (world) =>
    world.field.enemies.map((tank: { design: { name: string } }) => tank.design.name),
  );

test('`enemy=` that names a tank for the player alone is refused, and the arena opens without it', async ({
  page,
}) => {
  const errors = watchForPageErrors(page);
  await open(page, '/arena?enemy=driver');
  await expect(notice(page)).toContainText('This tank is a player tank and cannot be fought.');
  await expect(notice(page)).toContainText('The arena opens without it.');
  // Nothing stands in the field, the list does not offer it, and the address stops naming it.
  expect(await standing(page)).toEqual([]);
  await expect(arena(page).getByRole('combobox', { name: 'Enemy' })).not.toContainText('Remote');
  await expect.poll(() => arenaAt(page).enemy).toBeNull();
  expect(arenaAt(page)).toEqual({ path: '/arena', tank: null, enemy: null });
  expect(errors).toEqual([]);
});

test('`tank=` that names a tank for the enemy role alone is refused, and is not fought either', async ({
  page,
}) => {
  const errors = watchForPageErrors(page);
  await open(page, '/arena?tank=foe');
  await expect(notice(page)).toContainText('This tank is an enemy tank and cannot be driven.');
  await expect(notice(page)).toContainText('The arena opens with the tank you used last.');
  expect(await standing(page)).toEqual([]);
  await expect(arena(page).getByRole('combobox', { name: 'Enemy' })).not.toContainText('Remote');
  expect(arenaAt(page)).toEqual({ path: '/arena', tank: null, enemy: null });
  expect(errors).toEqual([]);
});

test('a tank for the right role beside the refused one still opens', async ({ page }) => {
  const errors = watchForPageErrors(page);
  // The driven tank is fine, the opponent is a player tank: only the opponent is refused.
  await open(page, '/arena?tank=driver&enemy=driver');
  await expect(notice(page)).toContainText('cannot be fought');
  await expect(notice(page)).not.toContainText('cannot be driven');
  expect(await standing(page)).toEqual([]);
  expect(arenaAt(page)).toEqual({ path: '/arena', tank: 'driver', enemy: null });
  expect(errors).toEqual([]);
});

test('both wrong at once: one message says both, and the address names neither', async ({
  page,
}) => {
  const errors = watchForPageErrors(page);
  await open(page, '/arena?tank=foe&enemy=driver');
  await expect(notice(page)).toContainText('cannot be driven');
  await expect(notice(page)).toContainText('cannot be fought');
  expect(await standing(page)).toEqual([]);
  expect(arenaAt(page)).toEqual({ path: '/arena', tank: null, enemy: null });
  expect(errors).toEqual([]);
});

test('a tank marked for both is driven by `tank=`, with no message', async ({ page }) => {
  const errors = watchForPageErrors(page);
  await open(page, '/arena?tank=either');
  await expect(notice(page)).toHaveCount(0);
  expect(arenaAt(page)).toEqual({ path: '/arena', tank: 'either', enemy: null });
  // The tank is the one the player drives, and nothing stands against it.
  expect(await withWorld(page, (world) => world.player.design.name as string)).toBe(
    'Remote either',
  );
  expect(await standing(page)).toEqual([]);
  expect(errors).toEqual([]);
});

test('a tank marked for both stands as the opponent of `enemy=`, with no message', async ({
  page,
}) => {
  const errors = watchForPageErrors(page);
  await open(page, '/arena?enemy=either');
  await expect(notice(page)).toHaveCount(0);
  await expect(arena(page).getByRole('combobox', { name: 'Enemy' })).toContainText('Remote either');
  // It stands in the field as an enemy, and the player drives the tank used last.
  await expect.poll(() => standing(page)).toEqual(['Remote either']);
  expect(await withWorld(page, (world) => world.player.design.name as string)).not.toBe(
    'Remote either',
  );
  expect(arenaAt(page)).toEqual({ path: '/arena', tank: null, enemy: 'either' });
  expect(errors).toEqual([]);
});

test('the message is dismissed, and a reload does not bring the refused tank back', async ({
  page,
}) => {
  const errors = watchForPageErrors(page);
  await open(page, '/arena?enemy=driver');
  await expect(notice(page)).toBeVisible();
  await notice(page).getByRole('button', { name: 'DISMISS' }).click();
  await expect(notice(page)).toHaveCount(0);
  await page.reload();
  await page.getByRole('button', { name: 'Play' }).click();
  await expect(arena(page)).toBeVisible({ timeout: 30000 });
  await expect(notice(page)).toHaveCount(0);
  expect(arenaAt(page)).toEqual({ path: '/arena', tank: null, enemy: null });
  expect(errors).toEqual([]);
});
