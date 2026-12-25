import { expect, test, type Page } from '@playwright/test';
import { passStartScreen } from './helpers/start-screen';
import { builtInTanks } from './helpers/built-in-tanks';
import { openMyTanks } from './helpers/journey/editor';
import { waitForMainMenu } from './helpers/main-menu';
import { encodeFixtureBuild } from './helpers/tank-code';

// Workstream G, "Library": the version picker (decisions 102, 103, 118, 127 to 129) and the button
// that opens it, "Pick a version" or, while a newer version is unseen, "Upgrade". The picker is the
// one place the game asks the workshop for the versions; it never moves the tank by itself, and a
// click on a version's picture switches to that version at once.
const API_HOST = /^https:\/\/api-soaptank\.wijma\.cloud\//;
const data = builtInTanks;
/** The code of each version: v1 to v4 are four different player tanks. */
const CODES = [1, 2, 3, 4].map((v) => encodeFixtureBuild(data.avatar_defaults[(v - 1) % 3]));
const subscription = {
  id: 'duck',
  version: 2,
  code: CODES[1],
  name: 'Rubber Duck',
  handle: 'bubblesmith',
  latestVersion: 4,
  seenVersion: 2,
  uses: 10,
};

async function withSubscription(page: Page, over: Record<string, unknown> = {}) {
  await page.addInitScript(
    (record) => localStorage.setItem('soaptank.profile.v1', JSON.stringify(record)),
    {
      version: 10,
      creatorHelpSeen: true,
      tanks: [],
      achievements: [],
      progression: [],
      nextTankId: 10000100,
      settings: {},
      subscriptions: [{ ...subscription, ...over }],
    },
  );
}
/** Answers the tank routes as the API does, and lists every address it was asked. */
async function fakeWorkshop(page: Page, latest = 4) {
  const seen: string[] = [];
  await page.route(API_HOST, (route) => {
    const url = new URL(route.request().url());
    // The start-up check for removed tanks (G19, `/exists`) is its own spec's business: these
    // tests are about what the picker asks.
    if (url.pathname !== '/exists') seen.push(url.pathname);
    const [, , id, , version] = url.pathname.split('/');
    const shown = version ? Number(version) : latest;
    const summary = (v: number) => ({
      version: v,
      changeNote: v === 3 ? 'A bigger gun' : null,
      publishedAt: Date.UTC(2026, 11, v),
      tier: 1,
      usableAsEnemy: true,
      usableByPlayer: true,
    });
    return route.fulfill({
      status: 200,
      headers: { 'access-control-allow-origin': '*', 'content-type': 'application/json' },
      body: JSON.stringify({
        id,
        name: 'Rubber Duck',
        publisher: { id: 'bub-id', handle: 'bubblesmith' },
        latestVersion: latest,
        uses: { total: 12, recent: 3 },
        createdAt: 1,
        updatedAt: 2,
        version: {
          ...summary(shown),
          code: CODES[shown - 1],
          fromLevel: null,
          stats: null,
          statsVersion: 1,
        },
        versions: Array.from({ length: latest }, (_, i) => summary(i + 1)),
      }),
    });
  });
  return seen;
}
async function openLibrary(page: Page) {
  await page.goto('/');
  await passStartScreen(page);
  await waitForMainMenu(page);
  await openMyTanks(page);
}
const stored = (page: Page) =>
  page.evaluate(() => JSON.parse(localStorage.getItem('soaptank.profile.v1')!));
const card = (page: Page) => page.locator('.subscribed-tank');
const picker = (page: Page) => page.getByRole('dialog', { name: 'Rubber Duck' });

test('a newer version unseen turns the button to Upgrade, and nothing asks the workshop before it is pressed', async ({
  page,
}) => {
  const seen = await fakeWorkshop(page);
  await withSubscription(page);
  await openLibrary(page);
  await expect(card(page).getByRole('button', { name: 'Upgrade' })).toBeVisible();
  await expect(card(page)).toContainText('v2');
  expect(seen).toEqual([]);
});

/**
 * The workshop's start-up look at what is held (`/exists`) as the API answers it: the tanks that
 * are there and the newest version of each. `state.latest` is what the publisher has put out now.
 */
async function fakeExists(page: Page, state: { latest: number; publisher?: string }) {
  const asked: string[] = [];
  await page.route(API_HOST, (route) => {
    const url = new URL(route.request().url());
    if (url.pathname !== '/exists') return route.fallback();
    const ids = (url.searchParams.get('tanks') ?? '').split(',');
    asked.push(url.search);
    return route.fulfill({
      status: 200,
      headers: { 'access-control-allow-origin': '*', 'content-type': 'application/json' },
      body: JSON.stringify({
        exist: ids.filter((id) => id === 'duck'),
        latest: ids.includes('duck') ? { duck: state.latest } : {},
        ...(state.publisher && ids.includes('duck')
          ? { publisher: { duck: state.publisher } }
          : {}),
      }),
    });
  });
  return asked;
}
/** The profile is put in on the first load only: a later start keeps what the game wrote. */
async function withSubscriptionOnce(page: Page, over: Record<string, unknown> = {}) {
  await page.addInitScript(
    (record) => {
      if (localStorage.getItem('soaptank.profile.v1') === null)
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
      subscriptions: [{ ...subscription, ...over }],
    },
  );
}

test('a version published after the player last looked reads "Upgrade" at the next start, with the storage not faked and no picker opened', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const seen = await fakeWorkshop(page, 2);
  // The player holds v2 and has seen v2: nothing newer is known.
  const state = { latest: 2 };
  const asked = await fakeExists(page, state);
  await withSubscriptionOnce(page, { latestVersion: 2, seenVersion: 2 });
  await openLibrary(page);
  await expect(card(page).getByRole('button', { name: 'Pick a version' })).toBeVisible();
  expect(asked).toEqual(['?tanks=duck']);

  // The publisher puts out v3 (nothing is written to the device). The next start learns of it.
  state.latest = 3;
  await openLibrary(page);
  await expect(card(page).getByRole('button', { name: 'Upgrade' })).toBeVisible();
  // Noted, not seen: the tank is still v2, and the newest is v3 until the picker is opened.
  await expect
    .poll(async () => (await stored(page)).subscriptions[0])
    .toMatchObject({ version: 2, latestVersion: 3, seenVersion: 2 });
  // The tank's own pages were not asked: the same start-up request gave the number.
  expect(seen).toEqual([]);
  expect(errors).toEqual([]);
});

test('a subscription made before the game kept the publisher gets it at the next start, from the same request, and the author name links', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const seen = await fakeWorkshop(page, 2);
  const asked = await fakeExists(page, { latest: 2, publisher: 'pub-bubble' });
  // No `publisherId` in the stored subscription, as one made before the game kept it.
  await withSubscriptionOnce(page, { latestVersion: 2, seenVersion: 2 });
  await openLibrary(page);
  await expect
    .poll(async () => (await stored(page)).subscriptions[0])
    .toMatchObject({ publisherId: 'pub-bubble', version: 2, latestVersion: 2, seenVersion: 2 });
  // The author's name on the card is now a link to the publisher's page.
  await expect(card(page).getByRole('button', { name: 'bubblesmith' })).toBeVisible();
  // One request, the start-up check: the tank's own pages and the publisher's were not asked.
  expect(asked).toEqual(['?tanks=duck']);
  expect(seen).toEqual([]);
  expect(errors).toEqual([]);
});

test('a publisher the subscription already has is kept, whatever the answer says', async ({
  page,
}) => {
  await fakeWorkshop(page, 2);
  const asked = await fakeExists(page, { latest: 2, publisher: 'pub-other' });
  await withSubscriptionOnce(page, { latestVersion: 2, seenVersion: 2, publisherId: 'pub-bubble' });
  await openLibrary(page);
  await expect(card(page).getByRole('button', { name: 'Pick a version' })).toBeVisible();
  // The start-up check ran and answered another publisher; the held one stays.
  await expect.poll(() => asked).toEqual(['?tanks=duck']);
  await page.waitForTimeout(500);
  expect((await stored(page)).subscriptions[0].publisherId).toBe('pub-bubble');
});

test('opening the picker after that counts the new version as seen, and the button goes back', async ({
  page,
}) => {
  await fakeWorkshop(page, 3);
  const state = { latest: 3 };
  await fakeExists(page, state);
  await withSubscriptionOnce(page, { latestVersion: 2, seenVersion: 2 });
  await openLibrary(page);
  await expect(card(page).getByRole('button', { name: 'Upgrade' })).toBeVisible();
  await card(page).getByRole('button', { name: 'Upgrade' }).click();
  await expect(picker(page)).toBeVisible();
  await expect
    .poll(async () => (await stored(page)).subscriptions[0])
    .toMatchObject({ latestVersion: 3, seenVersion: 3 });
});

test('a tank the workshop gives no newer version for stays "Pick a version", and an old server changes nothing', async ({
  page,
}) => {
  await fakeWorkshop(page, 2);
  // An older server answers with the list of tanks only.
  const asked: string[] = [];
  await page.route(API_HOST, (route) => {
    const url = new URL(route.request().url());
    if (url.pathname !== '/exists') return route.fallback();
    asked.push(url.search);
    return route.fulfill({
      status: 200,
      headers: { 'access-control-allow-origin': '*', 'content-type': 'application/json' },
      body: JSON.stringify({ exist: ['duck'] }),
    });
  });
  await withSubscriptionOnce(page, { latestVersion: 2, seenVersion: 2 });
  await openLibrary(page);
  await expect(card(page).getByRole('button', { name: 'Pick a version' })).toBeVisible();
  // The start-up check did run, and what it answered (no newest versions) changed nothing.
  await expect.poll(() => asked).toEqual(['?tanks=duck']);
  expect((await stored(page)).subscriptions[0]).toMatchObject({ latestVersion: 2, seenVersion: 2 });
  // And no publisher was given, so none is made up.
  expect((await stored(page)).subscriptions[0].publisherId).toBeUndefined();
});

test('a tank held through the weekly pack never reads "Upgrade"; once its version is picked it is a normal subscription and does (decision 206)', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await fakeWorkshop(page, 3);
  const state = { latest: 3 };
  await fakeExists(page, state);
  await withSubscriptionOnce(page, { latestVersion: 2, seenVersion: 2, pack: '2026-12-04' });
  await openLibrary(page);
  // v3 is out and the game has heard of it, but the pack stays frozen: no "Upgrade".
  await expect.poll(async () => (await stored(page)).subscriptions[0].latestVersion).toBe(3);
  await expect(card(page).getByRole('button', { name: 'Pick a version' })).toBeVisible();
  await expect(card(page).getByRole('button', { name: 'Upgrade' })).toHaveCount(0);
  expect((await stored(page)).subscriptions[0]).toMatchObject({
    seenVersion: 2,
    pack: '2026-12-04',
  });

  // The picker stays open to the player; a version picked there takes the pack mark off.
  await card(page).getByRole('button', { name: 'Pick a version' }).click();
  await picker(page).getByRole('button', { name: 'Switch to v3' }).click();
  await expect
    .poll(async () => (await stored(page)).subscriptions[0])
    .toMatchObject({ version: 3, latestVersion: 3, seenVersion: 3 });
  expect((await stored(page)).subscriptions[0].pack).toBeUndefined();
  await picker(page).getByRole('button', { name: 'Close', exact: true }).last().click();

  // From then on it follows the normal rule: a version out later reads "Upgrade".
  state.latest = 4;
  await openLibrary(page);
  await expect(card(page).getByRole('button', { name: 'Upgrade' })).toBeVisible();
  expect(errors).toEqual([]);
});

test('the picker of a tank held through the weekly pack keeps its "new versions" banner and NEW marks, though its card shows no "Upgrade" (decision 211)', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await fakeWorkshop(page);
  await withSubscription(page, { pack: '2026-12-04' });
  await openLibrary(page);
  // v4 is out and the game has it noted (v2 held, v2 seen), but the pack tank never reads "Upgrade".
  await expect(card(page).getByRole('button', { name: 'Pick a version' })).toBeVisible();
  await expect(card(page).getByRole('button', { name: 'Upgrade' })).toHaveCount(0);

  await card(page).getByRole('button', { name: 'Pick a version' }).click();
  await expect(picker(page)).toBeVisible();
  // The picker is the player's own look at the versions: the banner and the NEW marks stay.
  await expect(picker(page).getByRole('status').first()).toContainText(
    'v4 is new (4 Dec 2026). Your tank stays on v2 until you pick another.',
  );
  const columns = picker(page).locator('th.vp-col');
  await expect(columns.locator('.vp-version b')).toHaveText(['v4', 'v3', 'v2', 'v1']);
  await expect(columns.nth(0)).toContainText('NEW');
  await expect(columns.nth(1)).toContainText('NEW');
  await expect(columns.nth(2)).toContainText('YOURS');
  // Looking at them counts as seen, and the tank stays a pack tank at the version it was.
  await expect.poll(async () => (await stored(page)).subscriptions[0].seenVersion).toBe(4);
  expect((await stored(page)).subscriptions[0]).toMatchObject({
    version: 2,
    code: CODES[1],
    pack: '2026-12-04',
  });
  await picker(page).getByRole('button', { name: 'Close', exact: true }).last().click();
  await expect(card(page).getByRole('button', { name: 'Pick a version' })).toBeVisible();
  await expect(card(page).getByRole('button', { name: 'Upgrade' })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('a version the picker’s list does not show yet stays unseen: Upgrade stays after the picker is closed', async ({
  page,
}) => {
  // The tank's page is a cached, older one (it ends at v2) while the start-up check already knows v3.
  await fakeWorkshop(page, 2);
  await fakeExists(page, { latest: 3 });
  await withSubscriptionOnce(page, { latestVersion: 2, seenVersion: 2 });
  await openLibrary(page);
  await expect(card(page).getByRole('button', { name: 'Upgrade' })).toBeVisible();
  await card(page).getByRole('button', { name: 'Upgrade' }).click();
  await expect(picker(page).locator('th.vp-col')).toHaveCount(2);
  await expect(picker(page).locator('th[data-version="3"]')).toHaveCount(0);
  await picker(page).getByRole('button', { name: 'Close', exact: true }).last().click();
  // v3 was never listed, so it is still new to the player.
  await expect(card(page).getByRole('button', { name: 'Upgrade' })).toBeVisible();
  expect((await stored(page)).subscriptions[0]).toMatchObject({ latestVersion: 3, seenVersion: 2 });
});

test('with the workshop out of reach opening the picker marks nothing as seen', async ({
  page,
}) => {
  await page.route(API_HOST, (route) => route.abort('connectionrefused'));
  await withSubscription(page, { latestVersion: 4, seenVersion: 2 });
  await openLibrary(page);
  await card(page).getByRole('button', { name: 'Upgrade' }).click();
  await expect(picker(page)).toContainText('The workshop cannot be reached now');
  await picker(page).getByRole('button', { name: 'Close', exact: true }).last().click();
  await expect(card(page).getByRole('button', { name: 'Upgrade' })).toBeVisible();
  expect((await stored(page)).subscriptions[0]).toMatchObject({ latestVersion: 4, seenVersion: 2 });
});

test('the picker lists the versions newest on the left, marks yours and the new ones, and counts as seen', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await fakeWorkshop(page);
  await withSubscription(page);
  await openLibrary(page);
  await card(page).getByRole('button', { name: 'Upgrade' }).click();
  await expect(picker(page)).toBeVisible();
  await expect(picker(page).getByRole('status').first()).toContainText(
    'v4 is new (4 Dec 2026). Your tank stays on v2 until you pick another.',
  );
  const columns = picker(page).locator('th.vp-col');
  await expect(columns).toHaveCount(4);
  await expect(columns.locator('.vp-version b')).toHaveText(['v4', 'v3', 'v2', 'v1']);
  await expect(columns.nth(0)).toContainText('NEW');
  await expect(columns.nth(1)).toContainText('NEW');
  await expect(columns.nth(2)).toContainText('YOURS');
  await expect(columns.nth(1)).toContainText('A bigger gun');
  // The rows line up: one cell per version in each.
  for (const row of ['primary', 'secondary', 'passive', 'tier', 'health', 'bp'])
    await expect(picker(page).locator(`td[data-row="${row}"]`)).toHaveCount(4);
  // Opening counted as seen; the tank did not move.
  await expect.poll(async () => (await stored(page)).subscriptions[0].seenVersion).toBe(4);
  expect((await stored(page)).subscriptions[0]).toMatchObject({ version: 2, code: CODES[1] });
  await picker(page).getByRole('button', { name: 'Close', exact: true }).last().click();
  await expect(picker(page)).toHaveCount(0);
  await expect(card(page).getByRole('button', { name: 'Pick a version' })).toBeVisible();
  expect(errors).toEqual([]);
});

test('a version the game had not heard of is announced by the first open, and counts as seen then', async ({
  page,
}) => {
  await fakeWorkshop(page, 4);
  // The game last heard of v2, so the button reads "Pick a version"; the workshop has v4.
  await withSubscription(page, { latestVersion: 2, seenVersion: 2 });
  await openLibrary(page);
  await card(page).getByRole('button', { name: 'Pick a version' }).click();
  await expect(picker(page).getByRole('status').first()).toContainText('v4 is new');
  await expect(picker(page).locator('th[data-version="4"]')).toContainText('NEW');
  await picker(page).getByRole('button', { name: 'Close', exact: true }).last().click();
  // Opening counted v4 as seen, so there is nothing left to upgrade.
  await expect(card(page).getByRole('button', { name: 'Pick a version' })).toBeVisible();
  expect((await stored(page)).subscriptions[0]).toMatchObject({ latestVersion: 4, seenVersion: 4 });
});

test('a click on a version switches the tank to it at once, and back again', async ({ page }) => {
  await fakeWorkshop(page);
  await withSubscription(page);
  await openLibrary(page);
  await card(page).getByRole('button', { name: 'Upgrade' }).click();
  await picker(page).getByRole('button', { name: 'Switch to v4' }).click();
  await expect.poll(async () => (await stored(page)).subscriptions[0].version).toBe(4);
  expect((await stored(page)).subscriptions[0].code).toBe(CODES[3]);
  await expect(
    picker(page).getByRole('button', { name: /v4, the version you have/ }),
  ).toBeVisible();
  await expect(picker(page).locator('th[data-version="4"]')).toContainText('YOURS');
  // Back to the one held before: it was loaded, so it can be picked again.
  await picker(page).getByRole('button', { name: 'Switch to v2' }).click();
  await expect.poll(async () => (await stored(page)).subscriptions[0].version).toBe(2);
  expect((await stored(page)).subscriptions[0].code).toBe(CODES[1]);
  await picker(page).getByRole('button', { name: 'Close', exact: true }).last().click();
  await expect(card(page)).toContainText('v2');
});

test('with the workshop out of reach the picker shows the version held and says so', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route(API_HOST, (route) => route.abort('connectionrefused'));
  await withSubscription(page);
  await openLibrary(page);
  await card(page).getByRole('button', { name: 'Upgrade' }).click();
  await expect(picker(page)).toBeVisible();
  await expect(picker(page)).toContainText('The workshop cannot be reached now');
  await expect(picker(page).locator('th.vp-col')).toHaveCount(1);
  await expect(picker(page).locator('th.vp-col')).toContainText('YOURS');
  expect((await stored(page)).subscriptions[0]).toMatchObject({ version: 2, code: CODES[1] });
  expect(errors).toEqual([]);
});

test('on a phone held sideways the picker fits the window and its table scrolls', async ({
  page,
}) => {
  await page.setViewportSize({ width: 844, height: 390 });
  await fakeWorkshop(page, 4);
  await withSubscription(page);
  await openLibrary(page);
  await card(page).getByRole('button', { name: 'Upgrade' }).click();
  await expect(picker(page).locator('th.vp-col')).toHaveCount(4);
  const box = await picker(page).boundingBox();
  const view = page.viewportSize()!;
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.y).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(view.width);
  expect(box!.y + box!.height).toBeLessThanOrEqual(view.height);
  // Every picture is a tap target of at least 44px, however narrow the column.
  const picture = await picker(page).locator('.vp-picture').first().boundingBox();
  expect(picture!.width).toBeGreaterThanOrEqual(44);
  expect(picture!.height).toBeGreaterThanOrEqual(44);
});
