import { expect, test, type Page } from '@playwright/test';
import { passStartScreen } from './helpers/start-screen';
import { builtInTanks } from './helpers/built-in-tanks';
import { encodeFixtureBuild } from './helpers/tank-code';
import { watchForPageErrors } from './helpers/journey/app';
import { waitForMainMenu } from './helpers/main-menu';
import { openMyTanks } from './helpers/journey/editor';

// My tanks shows the workshop's one tank card (decisions 119, 130, 140): own and subscribed tanks
// mixed, the one last changed or added first, with an action strip under each card.
const API_HOST = /^https:\/\/api-soaptank\.wijma\.cloud\//;
const own = (id: string, name: string, base: number) => ({
  ...builtInTanks.avatar_defaults[base],
  id,
  name,
  author: 'Me',
});
const sub = (id: string, name: string, base: number, over: Record<string, unknown> = {}) => ({
  id,
  version: 6,
  code: encodeFixtureBuild(builtInTanks.avatar_defaults[base]),
  name,
  handle: 'bubblesmith',
  latestVersion: 6,
  seenVersion: 6,
  uses: 12100,
  ...over,
});
const tanks = [own('L10000001', 'Pumice', 1), own('L10000002', 'Soap Dish', 2)];
const subscriptions = [
  sub('duck', 'Rubber Duck', 3),
  sub('hot', 'Hot Tub', 4, { version: 1, latestVersion: 3, seenVersion: 1 }),
];

async function openLibrary(page: Page, changed: Record<string, number>) {
  // The workshop is out of reach: nothing here asks it.
  await page.route(API_HOST, (route) => route.abort('connectionrefused'));
  await page.addInitScript(
    (record) => {
      if (!localStorage.getItem('soaptank.profile.v1'))
        localStorage.setItem('soaptank.profile.v1', JSON.stringify(record));
    },
    {
      version: 10,
      creatorHelpSeen: true,
      tanks,
      achievements: [],
      progression: [],
      nextTankId: 10000100,
      settings: {},
      subscriptions,
      published: [{ id: 'pumice', localId: 'L10000001', version: 3 }],
      libraryChanged: changed,
    },
  );
  await page.goto('/');
  await passStartScreen(page);
  await waitForMainMenu(page);
  await openMyTanks(page);
  await expect(page.getByTestId('workshop-card')).toHaveCount(4);
}
const cards = (page: Page) => page.getByTestId('workshop-card');
const titles = (page: Page) => page.locator('.saved-tanks .wk-card-title');

test('own and subscribed tanks are one gallery, the last changed or added first', async ({
  page,
}) => {
  const errors = watchForPageErrors(page);
  await openLibrary(page, {
    'own:L10000001': 1,
    'workshop:hot': 4,
    'own:L10000002': 2,
    'workshop:duck': 3,
  });
  await expect(titles(page)).toHaveText(['Hot Tub', 'Rubber Duck', 'Soap Dish', 'Pumice']);
  // Every card is the Browse card: the tier, the three weapon lines and the roles.
  for (let i = 0; i < 4; i++) {
    const card = cards(page).nth(i);
    await expect(card.getByTestId('card-tier')).toHaveText(/^Tier \d$/);
    await expect(card.locator('.wk-card-line')).toHaveCount(3);
    await expect(card.locator('.wk-card-roles .wk-pill').first()).toBeVisible();
  }
  expect(errors).toEqual([]);
});

test('an own tank has its links and "by you"; a published one has its version, an unpublished none', async ({
  page,
}) => {
  await openLibrary(page, {});
  const pumice = cards(page).filter({ hasText: 'Pumice' }),
    dish = cards(page).filter({ hasText: 'Soap Dish' });
  await expect(pumice).toContainText('by you');
  await expect(pumice.locator('.wk-pill-ver')).toHaveText('v3');
  await expect(dish.locator('.wk-pill-ver')).toHaveCount(0);
  // The workshop's figures are not held here: a dash, not a made-up number.
  await expect(dish.getByTestId('card-uses-total')).toHaveText('–');
  for (const name of ['Edit', 'JSON', 'Share', 'Delete'])
    await expect(dish.getByRole('button', { name, exact: true })).toBeVisible();
  await expect(dish.getByRole('button', { name: /version|upgrade/i })).toHaveCount(0);
});

test('a subscribed tank is read-only: the mark, the version, and the version button', async ({
  page,
}) => {
  await openLibrary(page, {});
  const duck = page.locator('.subscribed-tank').filter({ hasText: 'Rubber Duck' }),
    hot = page.locator('.subscribed-tank').filter({ hasText: 'Hot Tub' });
  await expect(duck).toContainText('Subscribed');
  await expect(duck).toContainText('by bubblesmith');
  await expect(duck.locator('.wk-pill-ver')).toHaveText('v6');
  await expect(duck.getByTestId('card-uses-total')).toHaveText('12.1k');
  await expect(duck.getByRole('button', { name: 'Pick a version' })).toBeVisible();
  // A newer version unseen: the same button reads Upgrade, lighter.
  await expect(hot.getByRole('button', { name: 'Upgrade' })).toHaveAttribute(
    'data-upgrade',
    'true',
  );
  await expect(duck.getByRole('button', { name: 'Unsubscribe' })).toBeVisible();
  // No Edit, JSON or Delete on a tank that is not the player's. Share is there now (plan, "Share
  // button": library entries; it was in this list before audit 5, row 6): it gives the link of the
  // version held (`e2e/share-everywhere.spec.ts`).
  for (const name of ['Edit', 'JSON', 'Delete'])
    await expect(duck.getByRole('button', { name, exact: true })).toHaveCount(0);
  await expect(duck.getByRole('button', { name: 'Share', exact: true })).toBeVisible();
});

test('Delete asks to confirm, and Unsubscribe too', async ({ page }) => {
  await openLibrary(page, {});
  const dish = cards(page).filter({ hasText: 'Soap Dish' });
  await dish.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(cards(page)).toHaveCount(4);
  await dish.getByRole('button', { name: 'Confirm delete' }).click();
  await expect(cards(page)).toHaveCount(3);
  const duck = page.locator('.subscribed-tank').filter({ hasText: 'Rubber Duck' });
  await duck.getByRole('button', { name: 'Unsubscribe' }).click();
  await expect(cards(page)).toHaveCount(3);
  await duck.getByRole('button', { name: 'Confirm unsubscribe' }).click();
  await expect(cards(page)).toHaveCount(2);
});

test('a tier row, "All" first and pressed, filters the cards by tier (decision 130)', async ({
  page,
}) => {
  await openLibrary(page, {});
  const row = page.getByRole('group', { name: 'Tier' });
  // "All" comes before 1, and is the choice at the start.
  await expect(row.getByRole('button')).toHaveText(['All', '1', '2', '3', '4', '5', '6', '7', '8']);
  await expect(row.getByRole('button', { name: 'All tiers' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  const tierOf = async (i: number) =>
    Number(((await cards(page).nth(i).getByTestId('card-tier').textContent()) ?? '').slice(5));
  const tier = await tierOf(0);
  const same: number[] = [];
  for (let i = 0; i < 4; i++) if ((await tierOf(i)) === tier) same.push(i);
  await row.getByRole('button', { name: `Tier ${tier}`, exact: true }).click();
  await expect(row.getByRole('button', { name: `Tier ${tier}`, exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(cards(page)).toHaveCount(same.length);
  for (let i = 0; i < same.length; i++)
    await expect(cards(page).nth(i).getByTestId('card-tier')).toHaveText(`Tier ${tier}`);
  // A tier no tank has: a line says so, and "All" brings the cards back.
  await row.getByRole('button', { name: 'All tiers' }).click();
  const held = new Set<number>();
  for (let i = 0; i < 4; i++) held.add(await tierOf(i));
  const empty = [1, 2, 3, 4, 5, 6, 7, 8].find((n) => !held.has(n))!;
  await row.getByRole('button', { name: `Tier ${empty}`, exact: true }).click();
  await expect(cards(page)).toHaveCount(0);
  await expect(page.getByRole('status').and(page.locator('.library-none'))).toHaveText(
    `No tank of tier ${empty} in your library.`,
  );
  await row.getByRole('button', { name: 'All tiers' }).click();
  await expect(cards(page)).toHaveCount(4);
});

test('no card of the library shows "last 30 days", with a dash or without (decision 203)', async ({
  page,
}) => {
  const calls: string[] = [];
  page.on('request', (request) => calls.push(request.url()));
  await openLibrary(page, {});
  await expect(cards(page).first()).toBeVisible();
  await expect(page.getByTestId('card-uses-recent')).toHaveCount(0);
  await expect(page.getByText('last 30 days')).toHaveCount(0);
  // The overall figure is still on every card.
  await expect(page.getByTestId('card-uses-total')).toHaveCount(await cards(page).count());
  // And the library asks the workshop for nothing to fill a figure: the only calls are the
  // start-up check of the held tanks (`/exists`), which is not for a figure.
  const asked = calls.filter((url) => API_HOST.test(url));
  expect(asked.filter((url) => !/\/exists\?/.test(url))).toEqual([]);
});

test('the cards of a row are as tall as each other and their parts are level', async ({ page }) => {
  await openLibrary(page, {});
  const rows = await cards(page).evaluateAll((all) =>
    all.map((card) => {
      const box = card.getBoundingClientRect();
      return {
        top: Math.round(box.top),
        height: Math.round(box.height),
        art: Math.round(card.querySelector('.wk-card-art')!.getBoundingClientRect().top),
        uses: Math.round(card.querySelector('.wk-card-uses')!.getBoundingClientRect().top),
      };
    }),
  );
  // Own and subscribed cards stand in one row at this width.
  expect(new Set(rows.map((r) => r.top)).size).toBe(1);
  expect(new Set(rows.map((r) => r.height)).size).toBe(1);
  expect(new Set(rows.map((r) => r.art)).size).toBe(1);
  expect(new Set(rows.map((r) => r.uses)).size).toBe(1);
});

test.describe('on a phone held sideways', () => {
  test.use({ viewport: { width: 844, height: 390 } });
  test('the cards are four across, as in Browse', async ({ page }) => {
    await openLibrary(page, {});
    const tops = await cards(page).evaluateAll((all) =>
      all.map((card) => Math.round(card.getBoundingClientRect().top)),
    );
    expect(new Set(tops).size).toBe(1);
  });
});

test.describe('on a narrow window, where the cards take two rows', () => {
  test.use({ viewport: { width: 520, height: 520 } });
  test('the list scrolls to the end and the last row is whole', async ({ page }) => {
    await openLibrary(page, {});
    const list = page.locator('.saved-tanks');
    const scrolled = await list.evaluate((el) => {
      const before = el.scrollHeight > el.clientHeight;
      el.scrollTop = el.scrollHeight;
      return before;
    });
    expect(scrolled).toBe(true);
    const [card, box] = await Promise.all([cards(page).last().boundingBox(), list.boundingBox()]);
    expect(card!.y + card!.height).toBeLessThanOrEqual(box!.y + box!.height + 1);
  });
});
