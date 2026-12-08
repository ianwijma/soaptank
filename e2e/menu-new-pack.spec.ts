import { expect, test, type Page } from '@playwright/test';
import { waitForMainMenu } from './helpers/main-menu';
import { fakeCards, fakePacks, fakeWorkshop, fridays } from './helpers/workshop-fake';

// A new weekly pack is advertised in the game (workstream G, "Packs", "Advertised", row G12): the
// main menu's Workshop button wears a "NEW" tag while the newest pack is one the player has not
// opened; opening the packs page clears it for good (on this device); it says nothing when the
// workshop cannot be reached. UNCONFIRMED: the menu asks only a player who opened the packs page
// before or holds a pack, so a game that never touched packs calls nothing on its own (the account,
// publish and offline specs pin that). The API is a stand-in (`helpers/workshop-fake.ts`).
test.describe.configure({ mode: 'parallel' });

const NEWEST = '2026-12-04';
const WEEKS = fridays(NEWEST, 4);
const OLDER = '2026-11-27';
const SEEN = 'soaptank.packs-seen';
const tag = (page: Page) => page.getByTestId('menu-new-tag');
const workshop = (page: Page) => page.getByRole('button', { name: 'Workshop', exact: true });

async function toMenu(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Play' }).click();
  await waitForMainMenu(page);
}

/** Starts the page with `week` as the newest week the player has seen, once (a reload keeps what the game wrote). */
const seen = (page: Page, week: string) =>
  page.addInitScript(
    ([key, value]) => {
      if (localStorage.getItem(key!) === null) localStorage.setItem(key!, value!);
    },
    [SEEN, week],
  );

test('a pack newer than the one the player opened is advertised, and opening the packs page clears it', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await seen(page, OLDER);
  await fakeWorkshop(page, fakeCards(20));
  const packs = await fakePacks(page, WEEKS);
  await toMenu(page);
  await expect(tag(page)).toBeVisible();
  await expect(tag(page)).toHaveText('NEW');
  // It names the pack to a screen reader, without changing the button's own name.
  await expect(workshop(page)).toHaveAccessibleDescription('A new weekly pack is out');
  // One call asked for it: the list of weeks, the workshop's own.
  expect(packs.calls).toEqual(['/packs']);

  // Opening the Workshop is not opening the packs page: the tag stays on the way there and back.
  await workshop(page).click();
  await expect(page.getByTestId('workshop-screen')).toBeVisible();
  await page.getByRole('button', { name: 'Menu', exact: true }).click();
  await waitForMainMenu(page);
  await expect(tag(page)).toBeVisible();

  await workshop(page).click();
  await page.getByRole('button', { name: /Weekly pack/ }).click();
  await expect(page.getByTestId('packs-page')).toBeVisible();
  await expect.poll(() => page.evaluate((key) => localStorage.getItem(key), SEEN)).toBe(NEWEST);
  await page.getByRole('button', { name: 'Menu', exact: true }).click();
  await waitForMainMenu(page);
  await expect(workshop(page)).toBeVisible();
  await expect(tag(page)).toHaveCount(0);

  // It stays cleared after a reload.
  await page.reload();
  await page.getByRole('button', { name: 'Play' }).click();
  await waitForMainMenu(page);
  await page.waitForTimeout(500);
  await expect(tag(page)).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('a game that never opened the packs and holds none calls nothing and shows no tag', async ({
  page,
}) => {
  await fakeWorkshop(page, fakeCards(20));
  const packs = await fakePacks(page, WEEKS);
  await toMenu(page);
  await page.waitForTimeout(800);
  await expect(workshop(page)).toBeVisible();
  await expect(tag(page)).toHaveCount(0);
  expect(packs.calls).toEqual([]);
});

test('a player who opened the newest pack sees no tag', async ({ page }) => {
  await seen(page, NEWEST);
  await fakeWorkshop(page, fakeCards(20));
  const packs = await fakePacks(page, WEEKS);
  await toMenu(page);
  await expect.poll(() => packs.calls).toEqual(['/packs']);
  await expect(workshop(page)).toBeVisible();
  await expect(tag(page)).toHaveCount(0);
});

test('the newest pack with no tank in it is not advertised', async ({ page }) => {
  await seen(page, OLDER);
  await fakeWorkshop(page, fakeCards(20));
  const packs = await fakePacks(page, WEEKS, 0);
  await toMenu(page);
  await expect.poll(() => packs.calls).toEqual(['/packs']);
  await expect(tag(page)).toHaveCount(0);
});

test('with the workshop unreachable the menu says nothing and works as it did', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await seen(page, OLDER);
  await fakeWorkshop(page, fakeCards(20));
  const packs = await fakePacks(page, WEEKS);
  packs.reachable(false);
  await toMenu(page);
  await expect.poll(() => packs.calls).toEqual(['/packs']);
  await page.waitForTimeout(500);
  await expect(tag(page)).toHaveCount(0);
  // No notice of any kind (the page's alert regions are there, empty).
  await expect(page.locator('[role="alert"]').filter({ hasText: /./ })).toHaveCount(0);
  await expect(workshop(page)).toBeVisible();
  expect(errors).toEqual([]);
});
