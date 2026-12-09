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
  // Only when the device holds no profile yet, so a reload in a test keeps what the game made.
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

// Replaces "a subscribed tank the workshop no longer has stays as the player's own tank, and
// nothing is said" (decision 199 as built in #370), which pinned the missing message: decision 209
// (2026-12-10) says the player is told once, in the game's notice style. Same set-up; the notice is
// now what is checked, and the reload checks it is not said a second time.
test('a subscribed tank the workshop no longer has stays as the player’s own tank, and the player is told once', async ({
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
  // with no link to the workshop; its maker stays its author and it carries the kept mark.
  const profile = await stored(page);
  expect(profile.tanks.map((tank: { name: string }) => tank.name)).toEqual(['Gone tank']);
  expect(profile.tanks[0].sourceCode).toBe(CODE);
  expect(profile.tanks[0].author).toBe('ann');
  expect(profile.tanks[0].keptFrom).toEqual({
    maker: 'ann',
    build: expect.stringMatching(/^[0-9a-f]{32}$/),
  });
  expect(profile.published ?? []).toEqual([]);
  // The player is told once (decision 209), in the game's notice.
  await expect(page.locator('.address-notice')).toContainText(
    'Gone tank was removed from the workshop. It stays in your library as your own tank.',
  );
  expect(seen).toEqual(['/exists?tanks=kept-1,gone-1', '/tanks/gone-1']);
  // Not again: the next start finds the tank already the player's own, and the other subscription
  // still there, so it asks again and says nothing.
  await page.goto('/');
  await page.getByRole('button', { name: 'Play' }).click();
  await waitForMainMenu(page);
  await expect.poll(() => seen.length).toBeGreaterThan(2);
  await page.waitForTimeout(500);
  await expect(page.locator('.address-notice')).toHaveText('');
  expect((await stored(page)).tanks.map((tank: { name: string }) => tank.name)).toEqual([
    'Gone tank',
  ]);
});

test('several removed tanks are one note that counts them (decision 209)', async ({ page }) => {
  await page.route(API_HOST, (route) => {
    const url = new URL(route.request().url());
    const cors = { 'access-control-allow-origin': '*', 'content-type': 'application/json' };
    if (url.pathname.startsWith('/tanks/'))
      return route.fulfill({ status: 404, headers: cors, body: '{}' });
    return route.fulfill({ status: 200, headers: cors, body: JSON.stringify({ exist: [] }) });
  });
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
      subscriptions: ['A', 'B', 'C', 'D'].map((name, at) => sub(`gone-${at}`, `Tank ${name}`)),
    },
  );
  await play(page);
  await expect(page.locator('.address-notice')).toContainText(
    '4 tanks were removed from the workshop. They stay in your library as your own tanks: Tank A, Tank B, Tank C and 1 more.',
  );
  expect((await stored(page)).tanks).toHaveLength(4);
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
