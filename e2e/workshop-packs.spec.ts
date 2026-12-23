import { expect, test, type Page } from '@playwright/test';
import { fakeCards, fakePacks, fakeWorkshop, fridays } from './helpers/workshop-fake';

// The weekly packs page (step 9, row G12; mockup `mockups/v6/packs.png`; decisions 94, 111, 115,
// 116, 139): this week's pack directly under the header, a poster of one column per tier, a ribbon of
// every earlier week, "Back to this week" while an earlier week is open, and Share. The API is a
// stand-in (`helpers/workshop-fake.ts`). Each test is its own group, so CI's slices can cut here.
test.describe.configure({ mode: 'parallel' });

const LATEST = '2026-12-04';
const WEEKS = fridays(LATEST, 12);

const path = (page: Page) => new URL(page.url()).pathname + new URL(page.url()).search;
const rows = (page: Page) => page.getByTestId('pack-row');

/** Loads an address of the workshop and presses Play: the frame then shows that place. */
async function openWorkshop(page: Page, address: string) {
  await page.goto(address);
  await expect(page.getByRole('heading', { name: 'Build a tank out of bubbles.' })).toBeVisible();
  await page.getByRole('button', { name: 'Play' }).click();
  await expect(page.getByTestId('workshop-screen')).toBeVisible({ timeout: 60000 });
}

async function setUp(page: Page, thin: Record<string, number> = {}) {
  await fakeWorkshop(page, fakeCards(20));
  return fakePacks(page, WEEKS, 10, thin);
}

test('this week is directly under the header, with a column for every tier', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await setUp(page, { [`${LATEST}:2`]: 6 });
  await openWorkshop(page, '/workshop/packs');
  await expect(page.getByTestId('pack-title')).toHaveText('Week 49');
  await expect(page.getByText("This week's pack")).toBeVisible();
  await expect(page.getByText('Not the current pack')).toHaveCount(0);
  await expect(page.getByTestId('pack-facts')).toContainText('Fri 4 Dec 2026');
  await expect(page.getByTestId('pack-facts')).toContainText('built Fri 4 Dec 2026, 06:00 UTC');
  await expect(page.getByTestId('pack-facts')).toContainText('up to 10 per tier');
  // The panel is the first thing under the header, the poster is the next.
  const top = await page.locator('.wk-top').boundingBox();
  const panel = await page.locator('.wk-pack-panel').boundingBox();
  expect(panel!.y).toBeGreaterThan(top!.y + top!.height - 1);
  expect(panel!.y - (top!.y + top!.height)).toBeLessThan(30);
  // One column per tier; the first seven tanks of a full tier, then "+ n more".
  await expect(page.locator('.wk-col')).toHaveCount(8);
  const first = page.locator('.wk-col[data-tier="1"]');
  await expect(first.getByTestId('pack-row')).toHaveCount(7);
  await expect(first.getByTestId('col-count')).toHaveText('10 tanks');
  await expect(first.getByTestId('pack-row').first()).toContainText(/foamwright · v\d/);
  await expect(first.locator('.wk-rank').first()).toHaveText('1');
  await first.getByRole('button', { name: '+ 3 more' }).click();
  await expect(first.getByTestId('pack-row')).toHaveCount(10);
  await expect(first.getByRole('button', { name: /more$/ })).toHaveCount(0);
  // A tier with fewer tanks than the setting is named thin.
  await expect(page.locator('.wk-col[data-tier="2"]').getByTestId('col-count')).toHaveText(
    '6 tanks · thin tier',
  );
  // A picture of each tank is drawn.
  await expect(first.locator('.wk-row-art img, .wk-row-art canvas').first()).toBeVisible();
  expect(errors).toEqual([]);
});

test('the ribbon lists every earlier week and steps back; "Back to this week" returns', async ({
  page,
}) => {
  const fake = await setUp(page);
  await openWorkshop(page, '/workshop/packs');
  const chips = page.locator('.wk-week');
  // All twelve weeks, the oldest first and this week last (decisions 94 and 139).
  await expect(chips).toHaveCount(12);
  await expect(chips.last()).toContainText('this week');
  await expect(chips.last()).toHaveAttribute('aria-pressed', 'true');
  await expect(chips.first()).toHaveAttribute('data-week', WEEKS[11]);
  await expect(page.getByRole('button', { name: 'Back to this week' })).toHaveCount(0);
  // The ribbon scrolls: its track is wider than the panel, and the older arrow steps along it.
  const scrolls = await page
    .locator('.wk-ribbon-track')
    .evaluate((node) => node.scrollWidth > node.clientWidth);
  expect(scrolls).toBe(true);
  await expect(page.getByRole('button', { name: 'Newer weeks' })).toBeDisabled();
  // It opens at this week, its newest end. A step is most of the track's width, so here one step may
  // reach the oldest end (0): what counts is that it went back, and that newer weeks can be reached.
  const scrolled = () => page.locator('.wk-ribbon-track').evaluate((node) => node.scrollLeft);
  const newest = await scrolled();
  expect(newest).toBeGreaterThan(0);
  await page.getByRole('button', { name: 'Older weeks' }).click();
  await expect.poll(scrolled).toBeLessThan(newest);
  await expect(page.getByRole('button', { name: 'Newer weeks' })).toBeEnabled();

  // An earlier week: its own address, its own title, and the way back.
  await page.locator(`.wk-week[data-week="${WEEKS[2]}"]`).evaluate((node) => node.scrollIntoView());
  await page.locator(`.wk-week[data-week="${WEEKS[2]}"]`).click();
  await expect.poll(() => path(page)).toBe(`/workshop/packs/${WEEKS[2]}`);
  await expect(page.getByTestId('pack-title')).toHaveText('Week 47');
  await expect(page.getByText('An earlier week')).toBeVisible();
  await expect(page.getByText('Not the current pack')).toBeVisible();
  await expect(page.locator(`.wk-week[data-week="${WEEKS[2]}"]`)).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(rows(page).first()).toBeVisible();
  const back = page.getByRole('button', { name: 'Back to this week' });
  await expect(back).toBeVisible();
  await back.click();
  await expect.poll(() => path(page)).toBe('/workshop/packs');
  await expect(page.getByTestId('pack-title')).toHaveText('Week 49');
  await expect(back).toHaveCount(0);
  // The pack of a week is asked for once: stepping to a week seen before asks nothing more.
  const asked = fake.calls.filter((call) => call === `/packs/${WEEKS[2]}`).length;
  expect(asked).toBeLessThanOrEqual(1);
});

test('a link to an earlier week opens it; a week with no pack says so and keeps the ribbon', async ({
  page,
}) => {
  await setUp(page);
  await openWorkshop(page, `/workshop/packs/${WEEKS[3]}`);
  await expect(page.getByTestId('pack-title')).toHaveText('Week 46');
  await expect(page.getByRole('button', { name: 'Back to this week' })).toBeVisible();
  await expect(page.locator('.wk-week')).toHaveCount(12);

  await page.goto('/workshop/packs/2020-01-03');
  await page.getByRole('button', { name: 'Play' }).click();
  await expect(page.getByTestId('packs-missing')).toBeVisible({ timeout: 60000 });
  await expect(page.locator('.wk-week')).toHaveCount(12);
  await page.getByRole('button', { name: 'Back to this week' }).click();
  await expect(page.getByTestId('pack-title')).toHaveText('Week 49');
});

test('without a pack yet there is a message, not an empty poster', async ({ page }) => {
  await fakeWorkshop(page, fakeCards(5));
  await fakePacks(page, []);
  await openWorkshop(page, '/workshop/packs');
  await expect(page.getByTestId('packs-empty')).toContainText('No weekly pack yet');
  await expect(page.locator('.wk-col')).toHaveCount(0);
});

test('an unreachable workshop says so and tries again on the button', async ({ page }) => {
  await fakeWorkshop(page, fakeCards(5));
  const fake = await fakePacks(page, WEEKS);
  fake.reachable(false);
  await openWorkshop(page, '/workshop/packs');
  await expect(page.getByTestId('packs-failed')).toContainText("The workshop can't be reached");
  fake.reachable(true);
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByTestId('pack-title')).toHaveText('Week 49');
});

// Replaces "Share copies the pack's link" (it copied at once, with no panel): on a desktop Share
// now shows the link in the one Share panel, and COPY LINK copies the same link.
test("Share shows the pack's link in the panel, and COPY LINK copies it", async ({
  page,
  context,
}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await setUp(page);
  await openWorkshop(page, `/workshop/packs/${WEEKS[1]}`);
  await page.getByRole('button', { name: 'Share' }).click();
  const dialog = page.getByRole('dialog', { name: 'Share this pack', exact: true });
  await expect(dialog.getByLabel('Pack link')).toHaveValue(
    `${new URL(page.url()).origin}/workshop/packs/${WEEKS[1]}`,
  );
  await dialog.getByRole('button', { name: 'COPY LINK' }).click();
  await expect(dialog.getByRole('status')).toHaveText('Pack link copied.');
  const link = await page.evaluate(() => navigator.clipboard.readText());
  expect(link).toBe(`${new URL(page.url()).origin}/workshop/packs/${WEEKS[1]}`);
});

test('the tabs of the header go between Browse and the weekly pack', async ({ page }) => {
  await setUp(page);
  await openWorkshop(page, '/workshop');
  const tabs = page.getByRole('navigation', { name: 'Workshop' });
  await expect(tabs.getByRole('button', { name: 'Browse' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await tabs.getByRole('button', { name: 'Weekly pack' }).click();
  await expect.poll(() => path(page)).toBe('/workshop/packs');
  await expect(page.getByTestId('pack-title')).toHaveText('Week 49');
  await expect(tabs.getByRole('button', { name: 'Weekly pack' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await tabs.getByRole('button', { name: 'Browse' }).click();
  await expect.poll(() => path(page)).toBe('/workshop');
});

test('a tank of the poster opens at the version the pack froze', async ({ page }) => {
  await setUp(page);
  await openWorkshop(page, '/workshop/packs');
  const row = rows(page).first();
  const id = await row.getAttribute('data-tank-id');
  await row.click();
  await expect.poll(() => path(page)).toMatch(new RegExp(`^/workshop/tank/${id}/version/\\d+$`));
});

test('a phone on its side shows one tier at a time, with the tier bubbles', async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 390 });
  await setUp(page);
  await openWorkshop(page, '/workshop/packs');
  await expect(page.getByTestId('pack-title')).toHaveText('Week 49');
  const bubbles = page.getByRole('group', { name: 'Tier' }).getByRole('button');
  await expect(bubbles).toHaveCount(8);
  await expect(page.locator('.wk-col:visible')).toHaveCount(1);
  await bubbles.nth(1).click();
  await expect(page.locator('.wk-col:visible')).toHaveAttribute('data-tier', '2');
  // The page never scrolls sideways.
  const wide = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  expect(wide).toBe(false);
  await expect(page.locator('.wk-pack-panel')).toBeVisible();
});
