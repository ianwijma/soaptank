import { expect, test, type Page } from '@playwright/test';
import { builtInTanks } from './helpers/built-in-tanks';
import { waitForMainMenu } from './helpers/main-menu';
import { encodeFixtureBuild } from './helpers/tank-code';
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

/**
 * Waits until the answer to the packs list has been drawn: it was asked for `calls` times, and two
 * frames have passed since (as `workshop-packbar.spec.ts` does), so a "no tag" is not read before
 * the list has come back.
 */
async function answered(page: Page, packs: { calls: string[] }, calls: number) {
  await expect.poll(() => packs.calls.length).toBeGreaterThanOrEqual(calls);
  await page.evaluate(
    () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
  );
  await page.waitForTimeout(300);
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
  const askedBeforeReload = packs.calls.length;
  await page.reload();
  await page.getByRole('button', { name: 'Play' }).click();
  await waitForMainMenu(page);
  // The menu asks again after the reload (the player has opened the packs page); the answer has
  // come back before the tag is read.
  await answered(page, packs, askedBeforeReload + 1);
  await expect(tag(page)).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('a player who holds a pack is asked about the packs, and sees the tag for a newer one', async ({
  page,
}) => {
  const held = {
    id: 'held-pack-tank',
    version: 1,
    code: encodeFixtureBuild(builtInTanks.enemy_tanks[0]),
    name: 'Held pack tank',
    handle: 'ann',
    latestVersion: 1,
    seenVersion: 1,
    uses: 1,
    pack: OLDER,
  };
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
      subscriptions: [held],
    },
  );
  await fakeWorkshop(page, fakeCards(20));
  const packs = await fakePacks(page, WEEKS);
  await toMenu(page);
  // No look at the packs page was ever made, yet the pack the player holds is a reason to ask.
  await expect(tag(page)).toBeVisible();
  expect(packs.calls).toContain('/packs');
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
  await answered(page, packs, 1);
  await expect(workshop(page)).toBeVisible();
  await expect(tag(page)).toHaveCount(0);
});

test('the newest pack with no tank in it is not advertised', async ({ page }) => {
  await seen(page, OLDER);
  await fakeWorkshop(page, fakeCards(20));
  const packs = await fakePacks(page, WEEKS, 0);
  await toMenu(page);
  await answered(page, packs, 1);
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
  await answered(page, packs, 1);
  await expect(tag(page)).toHaveCount(0);
  // No notice of any kind (the page's alert regions are there, empty).
  await expect(page.locator('[role="alert"]').filter({ hasText: /./ })).toHaveCount(0);
  await expect(workshop(page)).toBeVisible();
  expect(errors).toEqual([]);
});
