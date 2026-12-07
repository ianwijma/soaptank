import { expect, test, type Page } from '@playwright/test';
import { builtInTanks } from './helpers/built-in-tanks';
import { encodeFixtureBuild } from './helpers/tank-code';
import { openMyTanks } from './helpers/journey/editor';
import { waitForMainMenu } from './helpers/main-menu';

// Workstream G, "Subscriptions and copies" (decisions 101, 102): a subscribed workshop tank is a
// read-only entry of My tanks at one fixed version, kept on the device so it shows and plays with
// no server. "Copy to library" makes an editable tank of the player's own; "Unsubscribe" asks first.
const API_HOST = /^https:\/\/api-soaptank\.wijma\.cloud\//;
/** The code of a built-in player tank, as the game writes it. */
const CODE = encodeFixtureBuild(builtInTanks.avatar_defaults[0]);
const subscription = {
  id: 'pops-1',
  version: 2,
  code: CODE,
  name: 'Subscribed Pops',
  handle: 'ann',
  latestVersion: 4,
  seenVersion: 2,
  uses: 10,
};

async function withSubscription(page: Page) {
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
      subscriptions: [subscription],
    },
  );
}
const stored = (page: Page) =>
  page.evaluate(() => JSON.parse(localStorage.getItem('soaptank.profile.v1')!));
const card = (page: Page) => page.locator('.subscribed-tank');

test('a subscribed tank shows in My tanks at its version with no request to the workshop', async ({
  page,
}) => {
  const tried: string[] = [],
    errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route(API_HOST, (route) => {
    tried.push(route.request().url());
    return route.abort('connectionrefused');
  });
  await withSubscription(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Play' }).click();
  await waitForMainMenu(page);
  await openMyTanks(page);
  await expect(card(page)).toHaveCount(1);
  await expect(card(page)).toContainText('Subscribed Pops');
  await expect(card(page)).toContainText('by ann');
  await expect(card(page)).toContainText('v2');
  // Read-only: nothing here edits it.
  await expect(card(page).getByRole('button', { name: 'Edit', exact: true })).toHaveCount(0);
  expect(tried).toEqual([]);
  expect(errors).toEqual([]);
});

test('copy to library makes an own editable tank and keeps the subscription', async ({ page }) => {
  await withSubscription(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Play' }).click();
  await waitForMainMenu(page);
  await openMyTanks(page);
  await card(page).getByRole('button', { name: 'Copy to library' }).click();
  await expect(page.getByRole('status')).toContainText('one of your own tanks');
  // The copy is a tank of its own with an Edit button; the subscription is still there.
  const own = page.locator('.saved-tanks article:not(.subscribed-tank)');
  await expect(own).toHaveCount(1);
  await expect(own.getByRole('button', { name: 'Edit', exact: true })).toBeVisible();
  await expect(card(page)).toHaveCount(1);
  await expect.poll(async () => (await stored(page)).tanks.length).toBe(1);
  const record = await stored(page);
  expect(record.tanks[0]).toMatchObject({ name: 'Subscribed Pops', id: 'L10000100' });
  expect(record.subscriptions).toHaveLength(1);
  expect(record.subscriptions[0].version).toBe(2);
});

test('unsubscribing asks first and then leaves the library', async ({ page }) => {
  await withSubscription(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Play' }).click();
  await waitForMainMenu(page);
  await openMyTanks(page);
  await card(page).getByRole('button', { name: 'Unsubscribe' }).click();
  await expect(card(page)).toHaveCount(1);
  await card(page).getByRole('button', { name: 'Confirm unsubscribe' }).click();
  await expect(card(page)).toHaveCount(0);
  await expect.poll(async () => (await stored(page)).subscriptions).toEqual([]);
});
