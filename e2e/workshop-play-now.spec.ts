import { expect, test, type Page } from '@playwright/test';
import { waitForMainMenu, openRunSetup } from './helpers/main-menu';
import { fakeCards, fakeWorkshop } from './helpers/workshop-fake';

// "Play now" on a workshop tank's page (step 9, row G13): the tank is subscribed to and a run starts
// with the enemy sources used last; with a saved run the page asks first. The API is a stand-in
// (`helpers/workshop-fake.ts`). Each test is its own group, so CI's slices can cut here.
test.describe.configure({ mode: 'parallel' });

const CARDS = fakeCards(40);
const playerOnly = CARDS.find((c) => c.usableByPlayer && !c.usableAsEnemy)!;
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

/** The ids of the subscriptions the game has stored for the player. */
async function subscribedIds(page: Page): Promise<string[]> {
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
    const held = ((raw && find(JSON.parse(raw))) || []) as { id: string }[];
    return held.map((s) => s.id);
  }, PROFILE);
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

test('a tank only an enemy may be has no Play now, and one the player holds keeps its version', async ({
  page,
}) => {
  await fakeWorkshop(page, CARDS);
  await openTank(page, `/workshop/tank/${enemyOnly.id}`);
  await expect(page.locator('.wk-action[data-action="fight"]')).toBeVisible();
  await expect(play(page)).toHaveCount(0);
  // Already subscribed: Play now starts the run, and the subscription is not added a second time.
  await openTank(page, `/workshop/tank/${playerOnly.id}`);
  await page.locator('.wk-action[data-action="subscribe"]').click();
  await expect(page.getByTestId('workshop-said')).toContainText('Subscribed.');
  await play(page).click();
  await expect(canvas(page)).toBeVisible({ timeout: 30000 });
  expect((await subscribedIds(page)).filter((id) => id === playerOnly.id)).toHaveLength(1);
});

test('with a saved run Play now asks first; Cancel changes nothing, Play now replaces the run', async ({
  page,
}) => {
  await fakeWorkshop(page, CARDS);
  // A run, left to the menu: it is saved.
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
  await question.getByRole('button', { name: 'Cancel' }).click();
  await expect(question).toHaveCount(0);
  expect(await subscribedIds(page)).toEqual([]);
  await expect(page.getByTestId('workshop-tank')).toBeVisible();

  await play(page).click();
  await question.getByRole('button', { name: 'Play now' }).click();
  await expect(canvas(page)).toBeVisible({ timeout: 30000 });
  await expect.poll(() => subscribedIds(page)).toContain(playerOnly.id);
});
