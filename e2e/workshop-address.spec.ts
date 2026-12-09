import { builtInTanks } from './helpers/built-in-tanks';
import { expect, test, type Page } from '@playwright/test';
import type { TankDesign } from '../src/game/core/types';
import { watchForPageErrors } from './helpers/journey/app';
import { encodeFixtureBuild } from './helpers/tank-code';

// A workshop tank in the address (decision 3, plan G8): the editor and the arena take the tank from
// `?tank=<id>[&version=<n>]`. What the profile holds (a subscription, an own published tank) opens
// with no call to the workshop; another tank or version asks it, once; a tank the workshop does not
// have, or cannot be reached for, says so and opens what a missing tank does.
test.describe.configure({ mode: 'parallel' });

const API_HOST = /^https:\/\/api-soaptank\.wijma\.cloud\//;
const data = builtInTanks;
const own: TankDesign = { ...data.avatar_defaults[0], id: 'L10000001', name: 'Own published' };
delete own.sourceCode;
const PLAYER_CODE = encodeFixtureBuild(data.avatar_defaults[1]);
const ENEMY_CODE = encodeFixtureBuild(data.enemy_tanks[0]);

const subscription = {
  id: 'held',
  version: 2,
  code: PLAYER_CODE,
  name: 'Held tank',
  handle: 'ann',
  latestVersion: 2,
  seenVersion: 2,
  uses: 3,
};

async function withProfile(page: Page, extra: Record<string, unknown> = {}) {
  await page.addInitScript(
    // Only the first load seeds it: a reload keeps what the player did (a save).
    (record) => {
      if (localStorage.getItem('soaptank.profile.v1') === null)
        localStorage.setItem('soaptank.profile.v1', JSON.stringify(record));
    },
    {
      version: 10,
      creatorHelpSeen: true,
      tanks: [own],
      achievements: [],
      progression: [],
      nextTankId: 10000100,
      settings: {},
      subscriptions: [subscription],
      published: [{ id: 'mine', localId: own.id, version: 3 }],
      ...extra,
    },
  );
}
/** Answers the workshop's tank routes as the API does, and lists every request it saw. */
async function fakeWorkshop(
  page: Page,
  tanks: Record<string, { code: string; latest: number }>,
  delayMs = 0,
) {
  const seen: string[] = [];
  await page.route(API_HOST, async (route) => {
    const url = new URL(route.request().url());
    // The start-up check for removed tanks (G19, `/exists`) is its own spec's business: these tests
    // are about the calls an address makes for a tank.
    if (url.pathname !== '/exists') seen.push(url.pathname);
    if (delayMs > 0) await new Promise((resolve) => setTimeout(resolve, delayMs));
    const [, , id, , version] = url.pathname.split('/');
    const tank = tanks[id];
    const cors = { 'access-control-allow-origin': '*' };
    if (!tank) return route.fulfill({ status: 404, headers: cors, body: '{}' });
    const shown = version ? Number(version) : tank.latest;
    const summary = (v: number) => ({
      version: v,
      changeNote: null,
      publishedAt: 1,
      tier: 1,
      usableAsEnemy: true,
      usableByPlayer: true,
    });
    return route.fulfill({
      status: 200,
      headers: { ...cors, 'content-type': 'application/json' },
      body: JSON.stringify({
        id,
        name: `Remote ${id}`,
        publisher: { id: 'bob-id', handle: 'bob' },
        latestVersion: tank.latest,
        uses: { total: 5, recent: 1 },
        createdAt: 1,
        updatedAt: 2,
        version: {
          ...summary(shown),
          code: tank.code,
          fromLevel: null,
          stats: null,
          statsVersion: 1,
        },
        // The versions the tank has: the one shown and the latest are always among them.
        versions: [...new Set([1, shown, tank.latest])].map(summary),
      }),
    });
  });
  return seen;
}
async function pressPlay(page: Page) {
  await expect(page.getByRole('heading', { name: 'Build a tank out of bubbles.' })).toBeVisible();
  await page.getByRole('button', { name: 'Play' }).click();
}
const where = (page: Page) => {
  const url = new URL(page.url());
  return {
    path: url.pathname,
    tank: url.searchParams.get('tank'),
    version: url.searchParams.get('version'),
  };
};
const notice = (page: Page) => page.locator('.address-notice').filter({ hasText: /tank/ });
const shownName = (page: Page) => page.getByLabel('Editor tools').locator('.editor-rename');

test('a subscribed tank opens in the editor from the profile, and a reload returns to it', async ({
  page,
}) => {
  const errors = watchForPageErrors(page);
  const seen = await fakeWorkshop(page, {});
  await withProfile(page);
  await page.goto('/editor?tank=held');
  await pressPlay(page);
  await expect(page.locator('.editor-screen')).toBeVisible();
  await expect(shownName(page)).toHaveText('Held tank');
  expect(where(page)).toEqual({ path: '/editor', tank: 'held', version: null });
  await expect(notice(page)).toHaveCount(0);
  await page.reload();
  await pressPlay(page);
  await expect(shownName(page)).toHaveText('Held tank');
  expect(where(page).tank).toBe('held');
  expect(seen).toEqual([]);
  expect(errors).toEqual([]);
});

test('after Save the address names the new library tank, and a reload opens it', async ({
  page,
}) => {
  const errors = watchForPageErrors(page);
  await fakeWorkshop(page, {});
  await withProfile(page);
  await page.goto('/editor?tank=held');
  await pressPlay(page);
  await expect(shownName(page)).toHaveText('Held tank');
  await shownName(page).click();
  await page.getByLabel('Editor tools').getByRole('textbox', { name: 'Tank name' }).fill('My copy');
  await page.keyboard.press('Enter');
  await page.getByLabel('Editor tools').getByRole('button', { name: /^Save/ }).click();
  await expect(page.getByLabel('Editor tools').getByText('Saved to library')).toBeVisible();
  // Not the workshop's tank any more, but the library tank the save made.
  await expect.poll(() => where(page).tank).toMatch(/^local:L\d+$/);
  expect(where(page).path).toBe('/editor');
  expect(where(page).version).toBeNull();
  await page.reload();
  await pressPlay(page);
  await expect(shownName(page)).toHaveText('My copy');
  expect(errors).toEqual([]);
});

test('an own published tank opens as the library tank, with no call to the workshop', async ({
  page,
}) => {
  const seen = await fakeWorkshop(page, {});
  await withProfile(page);
  await page.goto('/editor?tank=mine');
  await pressPlay(page);
  await expect(page.locator('.editor-screen')).toBeVisible();
  await expect(shownName(page)).toHaveText('Own published');
  expect(where(page)).toEqual({ path: '/editor', tank: 'mine', version: null });
  expect(seen).toEqual([]);
});

test('an own published tank opened with a version is linked, so a Save keeps the link to the tank', async ({
  page,
}) => {
  const errors = watchForPageErrors(page);
  // The player's own tank `mine` is at version 3; the address asks for the older version 2.
  const seen = await fakeWorkshop(page, { mine: { code: PLAYER_CODE, latest: 3 } });
  await withProfile(page);
  await page.goto('/editor?tank=mine&version=2');
  await pressPlay(page);
  await expect(page.locator('.editor-screen')).toBeVisible();
  await expect(shownName(page)).toHaveText('Remote mine');
  // Linked to the published tank (the next version is 4), not an unlinked copy.
  await expect(page.getByLabel('Editor tools').locator('.editor-version')).toHaveText('v3');
  expect(where(page)).toEqual({ path: '/editor', tank: 'mine', version: '2' });
  expect(seen).toEqual(['/tanks/mine/versions/2']);
  await page.getByLabel('Editor tools').getByRole('button', { name: /^Save/ }).click();
  await expect(page.getByLabel('Editor tools').getByText('Saved to library')).toBeVisible();
  // The link followed the save: one link for `mine`, on the tank the save made.
  const links = await page.evaluate(
    () => JSON.parse(localStorage.getItem('soaptank.profile.v1')!).published,
  );
  expect(links).toHaveLength(1);
  expect(links[0]).toMatchObject({ id: 'mine', version: 3 });
  expect(links[0].localId).not.toBe(own.id);
  await expect(page.getByLabel('Editor tools').locator('.editor-version')).toHaveText('v3');
  expect(errors).toEqual([]);
});

test('the arena asks the workshop for a version the player does not hold, once, and keeps it in the address', async ({
  page,
}) => {
  const errors = watchForPageErrors(page);
  const seen = await fakeWorkshop(page, { remote: { code: PLAYER_CODE, latest: 4 } });
  await withProfile(page);
  await page.goto('/arena?tank=remote&version=2');
  await pressPlay(page);
  await expect(page.getByRole('region', { name: 'Test arena' })).toBeVisible();
  expect(where(page)).toEqual({ path: '/arena', tank: 'remote', version: '2' });
  await expect(notice(page)).toHaveCount(0);
  expect(seen).toEqual(['/tanks/remote/versions/2']);
  expect(errors).toEqual([]);
});

// Replaces "an enemy tank from the workshop is fought in the arena", which pinned that a `tank=`
// that names an enemy-role tank stands it in the field with no message. Decision 188 (maintainer,
// 2026-12-09): a link that names a tank in the wrong role is refused with a message and the arena
// opens without that tank. The new cases are in `e2e/arena-link-roles.spec.ts`.
test('an enemy tank named as `tank=` is refused with a message, and the arena opens without it (decision 188)', async ({
  page,
}) => {
  const errors = watchForPageErrors(page);
  await fakeWorkshop(page, { foe: { code: ENEMY_CODE, latest: 1 } });
  await withProfile(page);
  await page.goto('/arena?tank=foe');
  await pressPlay(page);
  await expect(page.getByRole('region', { name: 'Test arena' })).toBeVisible();
  await expect(notice(page)).toContainText('enemy tank and cannot be driven');
  expect(where(page)).toEqual({ path: '/arena', tank: null, version: null });
  expect(errors).toEqual([]);
});

/** The arena's address as it stands: the tank driven and the opponent, each with its version. */
const arenaAt = (page: Page) => {
  const url = new URL(page.url());
  return {
    path: url.pathname,
    tank: url.searchParams.get('tank'),
    version: url.searchParams.get('version'),
    enemy: url.searchParams.get('enemy'),
    enemyVersion: url.searchParams.get('enemy-version'),
  };
};
const arenaRegion = (page: Page) => page.getByRole('region', { name: 'Test arena' });

test('`enemy=<id>` in the arena address stands that tank in the field, and a reload keeps it', async ({
  page,
}) => {
  const errors = watchForPageErrors(page);
  const seen = await fakeWorkshop(page, { foe: { code: ENEMY_CODE, latest: 3 } });
  await withProfile(page);
  await page.goto('/arena?enemy=foe&enemy-version=2');
  await pressPlay(page);
  await expect(arenaRegion(page)).toBeVisible();
  await expect(arenaRegion(page).getByRole('combobox')).toContainText('Remote foe');
  expect(arenaAt(page)).toEqual({
    path: '/arena',
    tank: null,
    version: null,
    enemy: 'foe',
    enemyVersion: '2',
  });
  await expect(notice(page)).toHaveCount(0);
  expect(seen).toEqual(['/tanks/foe/versions/2']);
  await page.reload();
  await pressPlay(page);
  await expect(arenaRegion(page).getByRole('combobox')).toContainText('Remote foe');
  expect(arenaAt(page).enemy).toBe('foe');
  expect(errors).toEqual([]);
});

test('`tank=` and `enemy=` together: one is driven and the other is fought, and both stay in the address', async ({
  page,
}) => {
  const errors = watchForPageErrors(page);
  const seen = await fakeWorkshop(page, {
    remote: { code: PLAYER_CODE, latest: 4 },
    foe: { code: ENEMY_CODE, latest: 1 },
  });
  await withProfile(page);
  await page.goto('/arena?tank=remote&version=4&enemy=foe');
  await pressPlay(page);
  await expect(arenaRegion(page)).toBeVisible();
  await expect(arenaRegion(page)).toContainText('Remote foe');
  expect(arenaAt(page)).toEqual({
    path: '/arena',
    tank: 'remote',
    version: '4',
    enemy: 'foe',
    enemyVersion: null,
  });
  await expect(notice(page)).toHaveCount(0);
  // Each tank is asked for once.
  expect([...seen].sort()).toEqual(['/tanks/foe', '/tanks/remote/versions/4']);
  expect(errors).toEqual([]);
});

test('an enemy the workshop does not have says so, and the arena opens on the tank named', async ({
  page,
}) => {
  const errors = watchForPageErrors(page);
  await fakeWorkshop(page, { remote: { code: PLAYER_CODE, latest: 1 } });
  await withProfile(page);
  await page.goto('/arena?tank=remote&enemy=gone');
  await pressPlay(page);
  await expect(arenaRegion(page)).toBeVisible();
  await expect(notice(page)).toContainText('This tank is not in the workshop');
  // What could not be had is no longer named; the rest is.
  await expect.poll(() => arenaAt(page).enemy).toBeNull();
  expect(arenaAt(page).tank).toBe('remote');
  expect(errors).toEqual([]);
  // A tank gone from the workshop offers the workshop, in the arena too (plan, "Removed or
  // missing tanks"); the arena's field is dropped as it opens.
  await notice(page).getByRole('button', { name: 'WORKSHOP' }).click();
  await expect(page.getByTestId('workshop-screen')).toBeVisible();
  await expect(page.locator('.address-notice')).toBeEmpty();
});

test('Restart in the arena starts the field over and the address stops naming the opponent', async ({
  page,
}) => {
  const errors = watchForPageErrors(page);
  await fakeWorkshop(page, { foe: { code: ENEMY_CODE, latest: 1 } });
  await withProfile(page);
  await page.goto('/arena?enemy=foe');
  await pressPlay(page);
  await expect(arenaRegion(page)).toBeVisible();
  expect(arenaAt(page).enemy).toBe('foe');
  await arenaRegion(page).getByRole('button', { name: 'Restart' }).click();
  await expect.poll(() => arenaAt(page).enemy).toBeNull();
  await expect(arenaRegion(page)).toBeVisible();
  expect(errors).toEqual([]);
});

test('trying a pasted tank in the arena keeps the opponent in the field and in the address', async ({
  page,
}) => {
  const errors = watchForPageErrors(page);
  await fakeWorkshop(page, { foe: { code: ENEMY_CODE, latest: 1 } });
  await withProfile(page);
  await page.goto('/arena?enemy=foe');
  await pressPlay(page);
  await expect(arenaRegion(page)).toBeVisible();
  await arenaRegion(page).getByRole('button', { name: 'Enter tank code' }).click();
  const window = page.getByRole('dialog', { name: 'Enter tank code', exact: true });
  await window.getByRole('textbox', { name: 'Tank code' }).fill(PLAYER_CODE);
  await window.getByRole('button', { name: 'TRY IT' }).click();
  // The field started over with the pasted tank, and the opponent is still named (and still there).
  await expect(arenaRegion(page)).toBeVisible();
  await expect(arenaRegion(page).getByRole('combobox')).toContainText('Remote foe');
  expect(arenaAt(page).enemy).toBe('foe');
  expect(errors).toEqual([]);
});

test('an `enemy=` that is not a workshop id is read as none', async ({ page }) => {
  const errors = watchForPageErrors(page);
  const seen = await fakeWorkshop(page, {});
  await withProfile(page);
  await page.goto('/arena?enemy=not%20an%20id&enemy=again');
  await pressPlay(page);
  await expect(arenaRegion(page)).toBeVisible();
  // It names no tank: the workshop is not asked and nothing says a tank is missing.
  await expect(notice(page)).toHaveCount(0);
  expect(seen).toEqual([]);
  expect(errors).toEqual([]);
});

test('a tank the workshop does not have says so and opens a new tank', async ({ page }) => {
  await fakeWorkshop(page, {});
  await withProfile(page);
  await page.goto('/editor?tank=removed');
  await pressPlay(page);
  await expect(page.locator('.editor-screen')).toBeVisible();
  await expect.poll(() => where(page).tank).toBeNull();
  await expect(notice(page)).toContainText('This tank is not in the workshop');
  // A removed tank offers the workshop (plan, "Removed or missing tanks").
  await notice(page).getByRole('button', { name: 'WORKSHOP' }).click();
  await expect(page.getByTestId('workshop-screen')).toBeVisible();
});

test('a workshop that cannot be reached says so, offers no way to it, and the game still opens', async ({
  page,
}) => {
  const errors = watchForPageErrors(page);
  await page.route(API_HOST, (route) => route.abort('connectionrefused'));
  await withProfile(page);
  await page.goto('/editor?tank=elsewhere');
  await pressPlay(page);
  await expect(page.locator('.editor-screen')).toBeVisible();
  await expect.poll(() => where(page).tank).toBeNull();
  await expect(notice(page)).toContainText('the workshop cannot be reached');
  await expect(notice(page).getByRole('button', { name: 'WORKSHOP' })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('with the workshop unreachable, held tanks still open', async ({ page }) => {
  await page.route(API_HOST, (route) => route.abort('connectionrefused'));
  await withProfile(page);
  await page.goto('/arena?tank=held');
  await pressPlay(page);
  await expect(page.getByRole('region', { name: 'Test arena' })).toBeVisible();
  expect(where(page).tank).toBe('held');
  await expect(notice(page)).toHaveCount(0);
});

const historyLength = (page: Page) => page.evaluate(() => history.length);

test('while a tank is fetched the address keeps the link, and the open adds no history entry', async ({
  page,
}) => {
  await fakeWorkshop(page, { remote: { code: PLAYER_CODE, latest: 1 } }, 1200);
  await withProfile(page);
  await page.goto('/editor?tank=remote');
  const before = await historyLength(page);
  await pressPlay(page);
  // The answer is still on its way: the address is the link, not the menu's.
  await page.waitForTimeout(400);
  expect(where(page)).toEqual({ path: '/editor', tank: 'remote', version: null });
  await expect(page.locator('.editor-screen')).toBeVisible();
  expect(where(page)).toEqual({ path: '/editor', tank: 'remote', version: null });
  expect(await historyLength(page)).toBe(before);
});

test('Back while a tank is fetched leaves the open, and the answer does not open it', async ({
  page,
}) => {
  await fakeWorkshop(page, { remote: { code: PLAYER_CODE, latest: 1 } }, 1200);
  await withProfile(page);
  await page.goto('/');
  await pressPlay(page);
  await expect(page.getByRole('button', { name: 'My tanks' })).toBeVisible();
  // An entry for the link ahead of the menu, which Forward then goes to.
  await page.evaluate(() => {
    history.pushState(null, '', '/editor?tank=remote');
    history.back();
  });
  await expect.poll(() => where(page).path).toBe('/');
  await page.goForward();
  await page.waitForTimeout(300);
  await page.goBack();
  await page.waitForTimeout(2000);
  expect(where(page).path).toBe('/');
  await expect(page.locator('.editor-screen')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'My tanks' })).toBeVisible();
});

test('a link that forges a workshop key is not read as one', async ({ page }) => {
  const seen = await fakeWorkshop(page, {});
  await withProfile(page);
  await page.goto('/editor?tank=local:%00workshop:abc@x');
  await pressPlay(page);
  await expect(page.locator('.editor-screen')).toBeVisible();
  // It names no tank: a new one opens, and the workshop is not asked.
  await expect(notice(page)).toHaveCount(0);
  expect(seen).toEqual([]);
});
