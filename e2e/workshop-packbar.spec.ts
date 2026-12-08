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
  // For the keyboard it comes before the cards, though it is drawn under them.
  const before = await bar.evaluate(
    (node) =>
      !!(
        node.compareDocumentPosition(document.querySelector('[data-testid="workshop-card"]')!) &
        Node.DOCUMENT_POSITION_FOLLOWING
      ),
  );
  expect(before).toBe(true);
  await bar.getByRole('button', { name: 'See the pack' }).click();
  await expect(page.getByTestId('pack-title')).toHaveText('Week 49');
  await expect.poll(() => path(page)).toBe('/workshop/packs');
  // The packs page uses the list the bar showed: it is not asked for a second time.
  expect(packs.calls.filter((call) => call === '/packs')).toHaveLength(1);
  expect(errors).toEqual([]);
});

/**
 * An absence is only worth asserting once the answer that could have made the bar has come and
 * been drawn: the packs list was asked `calls` times, and two frames have passed since.
 */
async function answered(page: Page, packs: { calls: string[] }, calls: number) {
  await expect.poll(() => packs.calls.length).toBeGreaterThanOrEqual(calls);
  await page.evaluate(
    () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
  );
  await page.waitForTimeout(300);
}

test('no packs yet: Browse has no bar and still works', async ({ page }) => {
  await fakeWorkshop(page, fakeCards(20));
  const packs = await fakePacks(page, []);
  await openWorkshop(page, '/workshop');
  await expect(page.getByTestId('workshop-card').first()).toBeVisible();
  await answered(page, packs, 1);
  await expect(page.getByTestId('pack-bar')).toHaveCount(0);
});

test('an unreachable packs list: Browse has no bar and still works', async ({ page }) => {
  await fakeWorkshop(page, fakeCards(20));
  const packs = await fakePacks(page, WEEKS);
  packs.reachable(false);
  await openWorkshop(page, '/workshop');
  await expect(page.getByTestId('workshop-card').first()).toBeVisible();
  await answered(page, packs, 1);
  await expect(page.getByTestId('pack-bar')).toHaveCount(0);
});

test('a newest pack with no tank in it is not advertised', async ({ page }) => {
  await fakeWorkshop(page, fakeCards(20));
  // Packs with no tanks per tier: the list says "0 tanks" for every week.
  const packs = await fakePacks(page, WEEKS, 0);
  await openWorkshop(page, '/workshop');
  await expect(page.getByTestId('workshop-card').first()).toBeVisible();
  await answered(page, packs, 1);
  await expect(page.getByTestId('pack-bar')).toHaveCount(0);
});

test('the publisher’s page has no pack bar', async ({ page }) => {
  await fakeWorkshop(page, fakeCards(20));
  const packs = await fakePacks(page, WEEKS);
  await openWorkshop(page, '/workshop/user/pub-foam');
  await expect(page.getByTestId('workshop-card').first()).toBeVisible();
  await page.waitForTimeout(500);
  expect(packs.calls).toEqual([]);
  await expect(page.getByTestId('pack-bar')).toHaveCount(0);
});
