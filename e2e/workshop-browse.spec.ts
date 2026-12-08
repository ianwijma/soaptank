import { expect, test, type Page } from '@playwright/test';
import { waitForMainMenu } from './helpers/main-menu';
import { fakeCards, fakeWorkshop } from './helpers/workshop-fake';

// The workshop's Browse page (step 9, row G5): a grid of tank cards under a filter band, filters in
// the address, endless scroll. The API is a stand-in (`helpers/workshop-fake.ts`: the same filters
// and pages as the server's `/tanks`). Each test is its own group, so CI's slices can cut here.
test.describe.configure({ mode: 'parallel' });

const path = (page: Page) => new URL(page.url()).pathname + new URL(page.url()).search;
const cards = (page: Page) => page.getByTestId('workshop-card');
/** The first page is there (the list may already have asked for the next while it is on screen). */
const firstPage = (page: Page) => expect.poll(() => cards(page).count()).toBeGreaterThanOrEqual(6);

/** Loads an address of the workshop and presses Play: the frame then shows that place. */
async function openWorkshop(page: Page, address = '/workshop') {
  await page.goto(address);
  await expect(page.getByRole('heading', { name: 'Build a tank out of bubbles.' })).toBeVisible();
  await page.getByRole('button', { name: 'Play' }).click();
  await expect(page.getByTestId('workshop-screen')).toBeVisible({ timeout: 60000 });
}

test('it opens on All with the newest tanks and has no Edit button', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const fake = await fakeWorkshop(page, fakeCards(14));
  await openWorkshop(page);
  await firstPage(page);
  await expect(page.getByRole('button', { name: 'All tiers' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(page.getByTestId('workshop-count')).toHaveText('14 tanks in all tiers');
  // No tier, no type, no search, the default sort: the plain list, the newest first.
  expect(fake.calls[0]).toBe('/tanks');
  await expect(cards(page).first()).toHaveAttribute('data-tank-id', 'tank-014');
  await expect(page.getByRole('button', { name: /^Edit/ })).toHaveCount(0);
  // The three weapon lines are named in full and the tier is called "Tier" (decisions 24, 27).
  await expect(cards(page).first().getByText('Primary:')).toBeVisible();
  await expect(cards(page).first().getByTestId('card-tier')).toHaveText(/^Tier \d$/);
  expect(path(page)).toBe('/workshop');
  expect(errors).toEqual([]);
});

test('a tier is in the address, shows only that tier, and is the one the next visit opens on', async ({
  page,
}) => {
  await fakeWorkshop(page, fakeCards(40), 40);
  await openWorkshop(page);
  await page.getByRole('button', { name: 'Tier 1', exact: true }).click();
  await expect.poll(() => path(page)).toBe('/workshop?tier=1');
  await expect(page.getByRole('button', { name: 'Tier 1', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(page.getByTestId('workshop-list')).toHaveAttribute('data-status', 'ready');
  const tiers = await cards(page).getByTestId('card-tier').allTextContents();
  expect(tiers.length).toBeGreaterThan(0);
  expect(new Set(tiers)).toEqual(new Set(['Tier 1']));
  // A visit with no tier in the address opens on the tier looked at last (decision 97).
  await page.goto('/workshop');
  await page.getByRole('button', { name: 'Play' }).click();
  await expect(page.getByRole('button', { name: 'Tier 1', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  // All is a choice of its own, and the address says so.
  await page.getByRole('button', { name: 'All tiers' }).click();
  await expect.poll(() => path(page)).toBe('/workshop?tier=all');
});

test('the type filter is Any, Player, Enemy or Both, and Back undoes it', async ({ page }) => {
  await fakeWorkshop(page, fakeCards(40), 40);
  await openWorkshop(page);
  await page.getByRole('button', { name: 'Enemy', exact: true }).click();
  await expect.poll(() => path(page)).toContain('type=enemy');
  await expect(page.getByTestId('workshop-list')).toHaveAttribute('data-status', 'ready');
  const marks = await cards(page).locator('.wk-pill').allTextContents();
  expect(marks).toContain('Enemy');
  await page.getByRole('button', { name: 'Both', exact: true }).click();
  await expect.poll(() => path(page)).toContain('type=both');
  await page.goBack();
  await expect.poll(() => path(page)).toContain('type=enemy');
  await expect(page.getByRole('button', { name: 'Enemy', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
});

test('one search box finds tank names and publisher handles, and puts the search in the address', async ({
  page,
}) => {
  await fakeWorkshop(page, fakeCards(40), 40);
  await openWorkshop(page);
  const box = page.getByRole('searchbox', { name: 'Search tanks and publishers' });
  await box.fill('TubCaptain');
  // The address keeps the search as it was typed; the list is asked with its normal spelling.
  await expect.poll(() => path(page)).toContain('q=TubCaptain');
  await expect(page.getByTestId('workshop-list')).toHaveAttribute('data-status', 'ready');
  const publishers = await cards(page).locator('.wk-card-publisher').allTextContents();
  expect(publishers.length).toBeGreaterThan(0);
  expect(new Set(publishers)).toEqual(new Set(['tubcaptain']));
  await box.fill('zzz nothing');
  await expect(page.getByTestId('workshop-empty')).toBeVisible();
  // A link with the search in it shows the box filled.
  await openWorkshop(page, '/workshop?tier=all&q=foamwright');
  await expect(page.getByRole('searchbox', { name: 'Search tanks and publishers' })).toHaveValue(
    'foamwright',
  );
});

test('the list grows as it is scrolled, a page at a time', async ({ page }) => {
  // A short window, so that the first page does not fill the list for good.
  await page.setViewportSize({ width: 1200, height: 520 });
  const fake = await fakeWorkshop(page, fakeCards(60), 6);
  await openWorkshop(page);
  await expect(cards(page).first()).toBeVisible();
  const list = page.getByTestId('workshop-list');
  const before = await cards(page).count();
  expect(before).toBeLessThan(60);
  // Scrolling to the end brings page after page, until all sixty are there.
  await expect
    .poll(
      async () => {
        await list.evaluate((node) => node.scrollTo(0, node.scrollHeight));
        return cards(page).count();
      },
      // Ten pages, one call each, on a slow machine: more than the default five seconds.
      { timeout: 20000 },
    )
    .toBe(60);
  // Pages came one at a time, in order, and the end of the list asks for nothing more.
  const pages = fake.calls.map((call) =>
    Number(new URL(call, 'https://x.test').searchParams.get('page') ?? '1'),
  );
  expect(pages).toEqual(Array.from({ length: 10 }, (_, i) => i + 1));
  await page.waitForTimeout(400);
  expect(fake.calls.length).toBe(10);
});

test('an unreachable workshop is said in words, the game stays usable, and Try again works', async ({
  page,
}) => {
  const fake = await fakeWorkshop(page, fakeCards(8));
  fake.reachable(false);
  await openWorkshop(page);
  await expect(page.getByTestId('workshop-failed')).toContainText("can't be reached");
  await expect(page.getByTestId('workshop-failed')).toContainText('work without it');
  fake.reachable(true);
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect.poll(() => cards(page).count()).toBe(8);
  await page.getByRole('button', { name: 'Menu' }).click();
  await waitForMainMenu(page);
  expect(path(page)).toBe('/');
});

test('a card opens its tank with an address of its own, and Back returns to the list', async ({
  page,
}) => {
  await fakeWorkshop(page, fakeCards(14));
  await openWorkshop(page);
  await cards(page).first().click();
  await expect.poll(() => path(page)).toBe('/workshop/tank/tank-014');
  await page.goBack();
  await expect.poll(() => path(page)).toBe('/workshop');
  await firstPage(page);
});

test('on a phone held upright nothing runs off the side and the cards sit two across', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await fakeWorkshop(page, fakeCards(14));
  await openWorkshop(page);
  await firstPage(page);
  const fit = await page.evaluate(() => ({
    page: document.documentElement.scrollWidth <= window.innerWidth,
    screen: (() => {
      const node = document.querySelector('.workshop-screen')!;
      return node.scrollWidth <= node.clientWidth;
    })(),
  }));
  expect(fit).toEqual({ page: true, screen: true });
  const boxes = await cards(page).evaluateAll((nodes) =>
    nodes.slice(0, 2).map((node) => node.getBoundingClientRect().top),
  );
  expect(Math.abs(boxes[0] - boxes[1])).toBeLessThan(2);
});
