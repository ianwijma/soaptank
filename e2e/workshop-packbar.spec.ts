import { expect, test, type Page } from '@playwright/test';
import { fakeCards, fakePacks, fakeWorkshop, fridays } from './helpers/workshop-fake';

// The weekly pack's bar at the foot of Browse (step 9, row G5e; mockup `browse.png` variant A): it
// says which pack is this week's and opens the packs page. The API is a stand-in
// (`helpers/workshop-fake.ts`). Each test is its own group, so CI's slices can cut here.
test.describe.configure({ mode: 'parallel' });

const WEEKS = fridays('2026-12-04', 4);
const path = (page: Page) => new URL(page.url()).pathname + new URL(page.url()).search;

async function openWorkshop(page: Page, address: string) {
  await page.goto(address);
  await expect(page.getByRole('heading', { name: 'Build a tank out of bubbles.' })).toBeVisible();
  await page.getByRole('button', { name: 'Play' }).click();
  await expect(page.getByTestId('workshop-screen')).toBeVisible({ timeout: 60000 });
}

test('Browse has a bar for this week’s pack under the list, and it opens the pack', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await fakeWorkshop(page, fakeCards(20));
  const packs = await fakePacks(page, WEEKS);
  await openWorkshop(page, '/workshop');
  await expect(page.getByTestId('workshop-card').first()).toBeVisible();
  const bar = page.getByTestId('pack-bar');
  await expect(bar).toBeVisible();
  await expect(bar).toContainText("This week's pack");
  await expect(page.getByTestId('pack-bar-facts')).toContainText('Week 49 · ');
  await expect(page.getByTestId('pack-bar-facts')).toContainText('built Fri 4 Dec 2026, 06:00 UTC');
  // It sits under the list and does not scroll away with it.
  const list = await page.getByTestId('workshop-list').boundingBox();
  const box = await bar.boundingBox();
  expect(box!.y).toBeGreaterThanOrEqual(list!.y + list!.height - 1);
  // Only the list of packs is asked for: the bar never loads a whole pack.
  expect(packs.calls).toEqual(['/packs']);
  await bar.getByRole('button', { name: 'Open Week 49' }).click();
  await expect(page.getByTestId('pack-title')).toHaveText('Week 49');
  await expect.poll(() => path(page)).toBe('/workshop/packs');
  expect(errors).toEqual([]);
});

test('no packs yet, or an unreachable packs list: Browse has no bar and still works', async ({
  page,
}) => {
  await fakeWorkshop(page, fakeCards(20));
  const packs = await fakePacks(page, []);
  await openWorkshop(page, '/workshop');
  await expect(page.getByTestId('workshop-card').first()).toBeVisible();
  await expect.poll(() => packs.calls.length).toBeGreaterThan(0);
  await expect(page.getByTestId('pack-bar')).toHaveCount(0);

  packs.reachable(false);
  await page.getByRole('button', { name: 'Weekly pack' }).click();
  await page.getByRole('button', { name: 'Browse', exact: true }).click();
  await expect(page.getByTestId('workshop-card').first()).toBeVisible();
  await expect(page.getByTestId('pack-bar')).toHaveCount(0);
});

test('the publisher’s page has no pack bar', async ({ page }) => {
  await fakeWorkshop(page, fakeCards(20));
  await fakePacks(page, WEEKS);
  await openWorkshop(page, '/workshop/user/pub-foam');
  await expect(page.getByTestId('workshop-card').first()).toBeVisible();
  await expect(page.getByTestId('pack-bar')).toHaveCount(0);
});
