import { expect, test, type Page } from '@playwright/test';
import { waitForMainMenu, openRunSetup } from './helpers/main-menu';
import { fakeCards, fakeWorkshop } from './helpers/workshop-fake';

// "Play now" on a workshop tank's page (step 9, row G13): the tank is subscribed to and a run starts
// with the enemy sources used last; with a saved run the page asks first. The API is a stand-in
// (`helpers/workshop-fake.ts`). Each test is its own group, so CI's slices can cut here.
test.describe.configure({ mode: 'parallel' });

const CARDS = fakeCards(40);
const playerOnly = CARDS.find((c) => c.usableByPlayer && !c.usableAsEnemy)!;
const versioned = CARDS.find((c) => c.usableByPlayer && c.version > 1)!;
const enemyOnly = CARDS.find((c) => !c.usableByPlayer && c.usableAsEnemy)!;
const PROFILE = 'soaptank.profile.v1';

async function openTank(page: Page, address: string) {
  await page.goto(address);
  await expect(page.getByRole('heading', { name: 'Build a tank out of bubbles.' })).toBeVisible();
  await page.getByRole('button', { name: 'Play' }).click();
  await expect(page.getByTestId('workshop-screen')).toBeVisible({ timeout: 60000 });
}
const play = (page: Page) => page.locator('.wk-action[data-action="play"]');
const canvas = (page: Page) => page.locator('.game-canvas canvas');

/** The subscriptions the game has stored for the player: each tank and the version held. */
async function subscriptions(page: Page): Promise<{ id: string; version: number }[]> {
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
    const held = ((raw && find(JSON.parse(raw))) || []) as { id: string; version: number }[];
    return held.map(({ id, version }) => ({ id, version }));
  }, PROFILE);
}
const subscribedIds = async (page: Page) => (await subscriptions(page)).map((s) => s.id);

/** A run, left to the menu: it is saved, and the menu offers Continue. */
async function saveARun(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Play' }).click();
  await waitForMainMenu(page);
  await openRunSetup(page);
  await page
    .getByRole('dialog', { name: 'Enemy sources' })
    .getByRole('button', { name: 'PLAY', exact: true })
    .click();
  await expect(canvas(page)).toBeVisible({ timeout: 30000 });
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Main menu', exact: true }).dispatchEvent('click');
  await waitForMainMenu(page);
  await expect(page.getByRole('button', { name: 'Continue', exact: true })).toBeVisible();
}

test('Play now subscribes to the tank and starts a run at once', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await fakeWorkshop(page, CARDS);
  await openTank(page, `/workshop/tank/${playerOnly.id}`);
  await expect(play(page)).toBeVisible();
  expect(await subscribedIds(page)).toEqual([]);
  await play(page).click();
  // No question: there is no saved run to replace.
  await expect(canvas(page)).toBeVisible({ timeout: 30000 });
  await expect(page.getByRole('dialog', { name: 'Start a new game?' })).toHaveCount(0);
  await expect.poll(() => subscribedIds(page)).toContain(playerOnly.id);
  expect(errors).toEqual([]);
});

test('a tank only an enemy may be has no Play now', async ({ page }) => {
  await fakeWorkshop(page, CARDS);
  await openTank(page, `/workshop/tank/${enemyOnly.id}`);
  await expect(page.locator('.wk-action[data-action="fight"]')).toBeVisible();
  await expect(play(page)).toHaveCount(0);
});

test('the version on the page is the version held, and a tank already held is not added twice', async ({
  page,
}) => {
  await fakeWorkshop(page, CARDS);
  // An older version of a tank with several: that is the one Play now subscribes to.
  await openTank(page, `/workshop/tank/${versioned.id}/version/1`);
  await play(page).click();
  await expect(canvas(page)).toBeVisible({ timeout: 30000 });
  await expect.poll(() => subscriptions(page)).toEqual([{ id: versioned.id, version: 1 }]);
  // Already subscribed: Play now starts the run and adds nothing.
  await page.goto(`/workshop/tank/${versioned.id}`);
  await page.getByRole('button', { name: 'Play' }).click();
  await expect(page.getByTestId('workshop-screen')).toBeVisible({ timeout: 60000 });
  await expect(page.locator('.wk-action[data-action="subscribe"]')).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await play(page).click();
  // The first run may already be saved: then the question comes first.
  const question = page.getByRole('dialog', { name: 'Start a new game?' });
  await expect(canvas(page).or(question)).toBeVisible({ timeout: 30000 });
  if (await question.count()) await question.getByRole('button', { name: 'Play now' }).click();
  await expect(canvas(page)).toBeVisible({ timeout: 30000 });
  expect(await subscriptions(page)).toEqual([{ id: versioned.id, version: 1 }]);
});

test('with a saved run Play now asks first; Cancel leaves the run and the library as they were', async ({
  page,
}) => {
  await fakeWorkshop(page, CARDS);
  await saveARun(page);
  await openTank(page, `/workshop/tank/${playerOnly.id}`);
  await play(page).click();
  const question = page.getByRole('dialog', { name: 'Start a new game?' });
  await expect(question).toContainText('Your saved run will be replaced');
  await question.getByRole('button', { name: 'Cancel' }).click();
  await expect(question).toHaveCount(0);
  expect(await subscribedIds(page)).toEqual([]);
  await expect(canvas(page)).toHaveCount(0);
  // The saved run is still there.
  await page.getByRole('button', { name: 'Menu', exact: true }).click();
  await waitForMainMenu(page);
  await expect(page.getByRole('button', { name: 'Continue', exact: true })).toBeVisible();
});

test('with a saved run, confirming starts the new run with the tank (the dim covers the window)', async ({
  page,
}) => {
  await fakeWorkshop(page, CARDS);
  await saveARun(page);
  await openTank(page, `/workshop/tank/${playerOnly.id}`);
  await play(page).click();
  const question = page.getByRole('dialog', { name: 'Start a new game?' });
  await expect(question).toContainText('Your saved run will be replaced');
  // The dialog dims the whole window, not a box of it.
  const scrim = await page.locator('.workshop-screen .modal-scrim').boundingBox();
  const window = page.viewportSize()!;
  expect(scrim!.width).toBeGreaterThanOrEqual(window.width - 2);
  expect(scrim!.height).toBeGreaterThanOrEqual(window.height - 2);
  // Nothing happened yet: not subscribed, no run.
  expect(await subscribedIds(page)).toEqual([]);
  await expect(canvas(page)).toHaveCount(0);
  await question.getByRole('button', { name: 'Play now' }).click();
  await expect(canvas(page)).toBeVisible({ timeout: 30000 });
  await expect.poll(() => subscribedIds(page)).toContain(playerOnly.id);
  // The new run is the saved one now: leaving it to the menu offers Continue.
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Main menu', exact: true }).dispatchEvent('click');
  await waitForMainMenu(page);
  await expect(page.getByRole('button', { name: 'Continue', exact: true })).toBeVisible();
});
