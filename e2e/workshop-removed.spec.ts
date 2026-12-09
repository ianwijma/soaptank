import { expect, test, type Page } from '@playwright/test';
import { builtInTanks } from './helpers/built-in-tanks';
import { encodeFixtureBuild } from './helpers/tank-code';
import { waitForMainMenu } from './helpers/main-menu';

// Workstream G, G19 and decision 199: a subscription whose tank the workshop no longer has becomes
// the player's own tank the next time the game is online, with no message; with no answer nothing
// changes.
const API_HOST = /^https:\/\/api-soaptank\.wijma\.cloud\//;
const CODE = encodeFixtureBuild(builtInTanks.avatar_defaults[0]);
const sub = (id: string, name: string) => ({
  id,
  version: 1,
  code: CODE,
  name,
  handle: 'ann',
  latestVersion: 1,
  seenVersion: 1,
  uses: 1,
});

async function withSubscriptions(page: Page) {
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
      subscriptions: [sub('kept-1', 'Kept tank'), sub('gone-1', 'Gone tank')],
    },
  );
}
const stored = (page: Page) =>
  page.evaluate(() => JSON.parse(localStorage.getItem('soaptank.profile.v1')!));
async function play(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Play' }).click();
  await waitForMainMenu(page);
}

// Replaces "a subscribed tank the workshop no longer has is dropped, and the player is told"
// (decision 199, 2026-12-09: a removed tank stays in the library as the player's own tank, and
// nothing is said): same set-up, the other outcome.
test('a subscribed tank the workshop no longer has stays as the player’s own tank, and nothing is said', async ({
  page,
}) => {
  const seen: string[] = [];
  await page.route(API_HOST, (route) => {
    const url = new URL(route.request().url());
    seen.push(url.pathname + url.search);
    const cors = { 'access-control-allow-origin': '*', 'content-type': 'application/json' };
    // The tank's own page says "no such tank": that confirms the removal.
    if (url.pathname.startsWith('/tanks/'))
      return route.fulfill({ status: 404, headers: cors, body: '{}' });
    return route.fulfill({
      status: 200,
      headers: cors,
      body: JSON.stringify({ exist: ['kept-1'] }),
    });
  });
  await withSubscriptions(page);
  await play(page);
  await expect
    .poll(async () => (await stored(page)).subscriptions.map((s: { id: string }) => s.id))
    .toEqual(['kept-1']);
  // The removed tank is an ordinary own tank now: the build of the version held, under its name,
  // with no link to the workshop. The player is told nothing.
  const profile = await stored(page);
  expect(profile.tanks.map((tank: { name: string }) => tank.name)).toEqual(['Gone tank']);
  expect(profile.tanks[0].sourceCode).toBe(CODE);
  expect(profile.published ?? []).toEqual([]);
  await expect(page.locator('.address-notice')).toHaveText('');
  expect(seen).toEqual(['/exists?tanks=kept-1,gone-1', '/tanks/gone-1']);
});

test('with the workshop out of reach nothing is dropped and nothing is said', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route(API_HOST, (route) => route.abort('connectionrefused'));
  await withSubscriptions(page);
  await play(page);
  await page.waitForTimeout(1500);
  await expect(page.locator('.address-notice')).toHaveText('');
  expect((await stored(page)).subscriptions).toHaveLength(2);
  expect(errors).toEqual([]);
});

test('a server that does not know the call yet drops nothing', async ({ page }) => {
  await page.route(API_HOST, (route) =>
    route.fulfill({
      status: 404,
      headers: { 'access-control-allow-origin': '*' },
      body: '{}',
    }),
  );
  await withSubscriptions(page);
  await play(page);
  await page.waitForTimeout(1500);
  await expect(page.locator('.address-notice')).toHaveText('');
  expect((await stored(page)).subscriptions).toHaveLength(2);
});

test('a player with no subscribed tank asks the workshop nothing at start', async ({ page }) => {
  const seen: string[] = [];
  await page.route(API_HOST, (route) => {
    seen.push(route.request().url());
    return route.abort('connectionrefused');
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Play' }).click();
  await waitForMainMenu(page);
  await page.waitForTimeout(1000);
  expect(seen).toEqual([]);
});
