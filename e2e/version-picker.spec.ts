import { expect, test, type Page } from '@playwright/test';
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
  await page.getByRole('button', { name: 'Play' }).click();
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
