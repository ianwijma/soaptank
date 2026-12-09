import { expect, test, type Page } from '@playwright/test';
import { waitForMainMenu } from './helpers/main-menu';
import { API_HOST, fakeCards, fakePacks, fakeWorkshop, fridays } from './helpers/workshop-fake';

// Installing a weekly pack (step 9, row G12; decisions 113, 114): the pack is a group subscription
// at the versions it froze, a newer week is only a notice, switching lists the old pack's tanks with
// a "keep" tick each (none ticked at first), and the tanks are stored in the profile so the game
// plays with no server. The API is a stand-in (`helpers/workshop-fake.ts`).
test.describe.configure({ mode: 'parallel' });

const NEW_WEEK = '2026-12-04';
const OLD_WEEK = '2026-11-27';
const OLD_WEEKS = fridays(OLD_WEEK, 4);
const NEW_WEEKS = fridays(NEW_WEEK, 5);
const PROFILE = 'soaptank.profile.v1';

interface Held {
  id: string;
  name: string;
  version: number;
  pack?: string;
}

/** The subscriptions the game has stored for the player. */
async function stored(page: Page): Promise<Held[]> {
  return page.evaluate((key) => {
    const raw = localStorage.getItem(key);
    const find = (value: unknown): unknown => {
      if (!value || typeof value !== 'object') return undefined;
      const record = value as Record<string, unknown>;
      if (Array.isArray(record.subscriptions)) return record.subscriptions;
      for (const inner of Object.values(record)) {
        const found = find(inner);
        if (found) return found;
      }
      return undefined;
    };
    return ((raw && find(JSON.parse(raw))) || []) as Held[];
  }, PROFILE);
}

/** Takes one subscription out of the stored profile, as if the player had removed it. */
async function dropStored(page: Page, id: string) {
  await page.evaluate(
    ([key, drop]) => {
      const raw = localStorage.getItem(key!);
      if (!raw) return;
      const walk = (value: unknown) => {
        if (!value || typeof value !== 'object') return;
        const record = value as Record<string, unknown>;
        if (Array.isArray(record.subscriptions))
          record.subscriptions = (record.subscriptions as Held[]).filter((s) => s.id !== drop);
        Object.values(record).forEach(walk);
      };
      const parsed = JSON.parse(raw);
      walk(parsed);
      localStorage.setItem(key!, JSON.stringify(parsed));
    },
    [PROFILE, id],
  );
}

/** Loads an address of the workshop and presses Play: the frame then shows that place. */
async function openWorkshop(page: Page, address: string) {
  await page.goto(address);
  await expect(page.getByRole('heading', { name: 'Build a tank out of bubbles.' })).toBeVisible();
  await page.getByRole('button', { name: 'Play' }).click();
  await expect(page.getByTestId('workshop-screen')).toBeVisible({ timeout: 60000 });
}

async function setUp(page: Page, weeks: string[]) {
  await fakeWorkshop(page, fakeCards(20));
  return fakePacks(page, weeks, 4);
}

const subscribe = (page: Page) => page.getByRole('button', { name: 'Subscribe to pack' });

test('Subscribe to pack puts the pack’s tanks in the profile at the versions it froze', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await setUp(page, OLD_WEEKS);
  await openWorkshop(page, '/workshop/packs');
  await expect(page.getByTestId('pack-title')).toHaveText('Week 48');
  await expect(page.getByTestId('pack-subscribed')).toHaveCount(0);
  await subscribe(page).click();
  await expect(page.getByTestId('install-note')).toContainText(/^Subscribed to \d+ tanks\./);
  await expect(page.getByTestId('pack-subscribed')).toHaveText('Subscribed to this pack');
  await expect(page.getByRole('button', { name: 'Leave pack' })).toBeVisible();
  const held = await stored(page);
  const rows = await page.getByTestId('pack-row').count();
  expect(held.length).toBeGreaterThanOrEqual(rows);
  expect(held.every((tank) => tank.pack === OLD_WEEK && tank.version >= 1)).toBe(true);
  expect(errors).toEqual([]);
});

test('a newer week is a notice, not a change: the tab says New and the pack stays as it was', async ({
  page,
}) => {
  await setUp(page, OLD_WEEKS);
  await openWorkshop(page, '/workshop/packs');
  await subscribe(page).click();
  await expect(page.getByTestId('pack-subscribed')).toBeVisible();
  const before = await stored(page);
  // A week later the workshop has a newer pack.
  await fakePacks(page, NEW_WEEKS, 4);
  await openWorkshop(page, '/workshop');
  await expect(page.getByRole('button', { name: /Weekly pack/ })).toContainText('New');
  await page.getByRole('button', { name: /Weekly pack/ }).click();
  await expect(page.getByTestId('new-week')).toContainText('Week 49 is out');
  await expect(page.getByTestId('new-week')).toContainText('subscribed to Week 48');
  await expect(page.getByTestId('pack-title')).toHaveText('Week 49');
  // The new pack is the one shown, so the notice needs no button; nothing in the profile moved.
  await expect(page.getByRole('button', { name: 'See the new pack' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Switch to this pack' })).toBeVisible();
  expect(await stored(page)).toEqual(before);
});

test('switching lists the old pack with nothing ticked; a ticked tank stays as the player’s own', async ({
  page,
}) => {
  await setUp(page, OLD_WEEKS);
  await openWorkshop(page, '/workshop/packs');
  await subscribe(page).click();
  await expect(page.getByTestId('pack-subscribed')).toBeVisible();
  const old = await stored(page);
  await fakePacks(page, NEW_WEEKS, 4);
  await openWorkshop(page, '/workshop/packs');
  await page.getByRole('button', { name: 'Switch to this pack' }).click();
  const dialog = page.getByRole('dialog', { name: 'Switch to Week 49?' });
  await expect(dialog).toBeVisible();
  const ticks = dialog.getByRole('checkbox');
  await expect(ticks).toHaveCount(old.length);
  for (let i = 0; i < old.length; i++)
    await expect(ticks.nth(i)).toHaveAttribute('aria-checked', 'false');
  const kept = old[0]!;
  await dialog.locator(`[data-tank-id="${kept.id}"]`).click();
  await expect(dialog.locator(`[data-tank-id="${kept.id}"]`)).toHaveAttribute(
    'aria-checked',
    'true',
  );
  await dialog.getByRole('button', { name: 'Switch pack' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByTestId('pack-subscribed')).toBeVisible();
  const now = await stored(page);
  // The ticked tank stays at the version it had, as the player's own; the rest of the old pack left.
  const stayed = now.find((tank) => tank.id === kept.id)!;
  expect(stayed.version).toBe(kept.version);
  expect(stayed.pack).toBeUndefined();
  expect(now.filter((tank) => tank.pack === OLD_WEEK)).toEqual([]);
  expect(now.filter((tank) => tank.pack === NEW_WEEK).length).toBeGreaterThan(0);
  // The stand-in repeats a tank's id from week to week, so one of the old pack that is in the new one
  // too is there again as the new pack's; none of the rest is left as the old pack's.
  for (const gone of old.slice(1)) {
    const again = now.find((tank) => tank.id === gone.id);
    if (again) expect(again.pack).toBe(NEW_WEEK);
  }
});

test('leaving a pack asks the same, and cancel changes nothing', async ({ page }) => {
  await setUp(page, OLD_WEEKS);
  await openWorkshop(page, '/workshop/packs');
  await subscribe(page).click();
  await expect(page.getByTestId('pack-subscribed')).toBeVisible();
  const held = await stored(page);
  await page.getByRole('button', { name: 'Leave pack' }).click();
  const dialog = page.getByRole('dialog', { name: 'Leave Week 48?' });
  await expect(dialog.getByRole('checkbox')).toHaveCount(held.length);
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  expect(await stored(page)).toEqual(held);
  await page.getByRole('button', { name: 'Leave pack' }).click();
  await page
    .getByRole('dialog', { name: 'Leave Week 48?' })
    .getByRole('button', { name: 'Leave pack' })
    .click();
  await expect(page.getByTestId('install-note')).toContainText('left your library');
  await expect(subscribe(page)).toBeVisible();
  expect(await stored(page)).toEqual([]);
});

test('a tank of the pack that is not in the library can be added with one press', async ({
  page,
}) => {
  await setUp(page, OLD_WEEKS);
  await openWorkshop(page, '/workshop/packs');
  await subscribe(page).click();
  await expect(page.getByTestId('pack-subscribed')).toBeVisible();
  const held = await stored(page);
  await expect(page.getByRole('button', { name: /missing/ })).toHaveCount(0);
  await dropStored(page, held[0]!.id);
  await openWorkshop(page, '/workshop/packs');
  await page.getByRole('button', { name: 'Add the 1 missing' }).click();
  await expect(page.getByTestId('install-note')).toContainText('Subscribed to 1 tank.');
  await expect(page.getByRole('button', { name: /missing/ })).toHaveCount(0);
  expect((await stored(page)).map((s) => s.id).sort()).toEqual(held.map((s) => s.id).sort());
});

test('a player with no pack asks only for the list of packs on Browse (its pack bar), no pack', async ({
  page,
}) => {
  const fake = await setUp(page, OLD_WEEKS);
  await openWorkshop(page, '/workshop');
  await expect(page.getByTestId('pack-bar')).toBeVisible();
  await expect(page.getByRole('button', { name: /Weekly pack/ })).not.toContainText('New');
  expect(fake.calls).toEqual(['/packs']);
});

test('a player with no pack makes no call for packs on a publisher’s page', async ({ page }) => {
  const fake = await setUp(page, OLD_WEEKS);
  await openWorkshop(page, '/workshop/user/pub-foam');
  await expect(page.getByTestId('workshop-card').first()).toBeVisible();
  await page.waitForTimeout(500);
  await expect(page.getByRole('button', { name: /Weekly pack/ })).not.toContainText('New');
  expect(fake.calls).toEqual([]);
});

test('the pack plays with the workshop unreachable, after a reload', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await setUp(page, OLD_WEEKS);
  await openWorkshop(page, '/workshop/packs');
  await subscribe(page).click();
  await expect(page.getByTestId('pack-subscribed')).toBeVisible();
  const held = await stored(page);
  expect(held.length).toBeGreaterThan(0);
  // From here every call to the workshop fails, as with a dead network.
  await page.route(API_HOST, (route) => route.abort('connectionrefused'));
  await page.goto('/');
  await page.getByRole('button', { name: 'Play' }).click();
  await waitForMainMenu(page);
  expect(await stored(page)).toEqual(held);
  await page.getByRole('button', { name: 'Enemy sources', exact: true }).click();
  await page
    .getByRole('dialog', { name: 'Enemy sources' })
    .getByRole('button', { name: 'PLAY', exact: true })
    .click();
  await expect(page.locator('.game-canvas canvas')).toBeVisible({ timeout: 20000 });
  await page.locator('.game-canvas').focus();
  await page.keyboard.down('KeyD');
  await page.waitForTimeout(1000);
  await page.keyboard.up('KeyD');
  await page.getByRole('button', { name: 'Pause game' }).click();
  await expect(page.getByRole('dialog', { name: 'Paused', exact: true })).toBeVisible();
  expect(errors).toEqual([]);
});
