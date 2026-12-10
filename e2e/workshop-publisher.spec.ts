import { expect, test, type Page } from '@playwright/test';
import { fakeCards, fakeWorkshop } from './helpers/workshop-fake';

// The workshop's publisher page (step 9, row G7): the handle, the totals, the filters of Browse
// without the search box, the same cards; on the visitor's own page an eye on each card that hides
// the tank, and the handle can be changed. The API is a stand-in (`helpers/workshop-fake.ts`). Each
// test is its own group, so CI's slices can cut here.
test.describe.configure({ mode: 'parallel' });

const CARDS = fakeCards(40);
const FOAM = CARDS.filter((c) => c.publisher.id === 'pub-foam');
const OWN = { id: 'pub-foam', handle: 'foamwright', banned: false };

async function openWorkshop(page: Page, address: string) {
  await page.goto(address);
  await expect(page.getByRole('heading', { name: 'Build a tank out of bubbles.' })).toBeVisible();
  await page.getByRole('button', { name: 'Play' }).click();
  await expect(page.getByTestId('workshop-screen')).toBeVisible({ timeout: 60000 });
}
const cards = (page: Page) => page.getByTestId('workshop-card');
const here = (page: Page) => new URL(page.url()).pathname + new URL(page.url()).search;

test('the page shows the handle, the totals and only that publisher’s tanks', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const fake = await fakeWorkshop(page, CARDS);
  await openWorkshop(page, '/workshop/user/pub-foam?name=foamwright');
  await expect(page.getByTestId('publisher-handle')).toHaveText('foamwright');
  const uses = FOAM.reduce((sum, c) => sum + c.uses.total, 0).toLocaleString('en-US');
  await expect(page.getByTestId('publisher-totals')).toHaveText(
    `${FOAM.length} tanks · ${uses} uses in total`,
  );
  await expect(cards(page).first()).toBeVisible();
  // The list is asked for this publisher only; every card on show is theirs.
  expect(fake.calls.some((c) => c.startsWith('/tanks?') && c.includes('publisher=pub-foam'))).toBe(
    true,
  );
  for (const publisher of await page.locator('.wk-card-publisher').allTextContents())
    expect(publisher).toBe('foamwright');
  // No search box here, no eye and no handle change on somebody else's page.
  await expect(page.getByRole('searchbox')).toHaveCount(0);
  await expect(page.getByTestId('hide-tank')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Change handle' })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('the filters narrow the list and are in the address; the name in it is never trusted', async ({
  page,
}) => {
  await fakeWorkshop(page, CARDS);
  // The name in the address is wrong: the page shows the publisher the server names.
  await openWorkshop(page, '/workshop/user/pub-foam?name=somebody-else');
  await expect(page.getByTestId('publisher-handle')).toHaveText('foamwright');
  const tier = FOAM[0].tier;
  await page.getByRole('button', { name: `Tier ${tier}`, exact: true }).click();
  await expect.poll(() => here(page)).toContain(`tier=${tier}`);
  await expect(page.getByTestId('workshop-count')).toContainText(`in Tier ${tier}`);
  const expected = FOAM.filter((c) => c.tier === tier).length;
  await expect(page.getByTestId('workshop-count')).toContainText(`${expected}`);
  await page.getByRole('button', { name: 'Both', exact: true }).click();
  await expect.poll(() => here(page)).toContain('type=both');
});

test('a publisher’s name on a card of Browse opens their page, and a card opens its tank', async ({
  page,
}) => {
  await fakeWorkshop(page, CARDS);
  await openWorkshop(page, '/workshop');
  await page.locator('.wk-card-publisher', { hasText: 'foamwright' }).first().click();
  await expect(page.getByTestId('publisher-handle')).toHaveText('foamwright');
  await expect.poll(() => here(page)).toContain('/workshop/user/pub-foam');
  await cards(page).first().click();
  await expect.poll(() => here(page)).toContain('/workshop/tank/');
  // Back returns to the publisher's page.
  await page.goBack();
  await expect(page.getByTestId('publisher-handle')).toHaveText('foamwright');
});

test('Share gives a link to the page', async ({ page }) => {
  await fakeWorkshop(page, CARDS);
  await openWorkshop(page, '/workshop/user/pub-foam');
  await page.getByRole('button', { name: 'Share', exact: true }).click();
  await expect(page.getByLabel('Page link')).toHaveValue(/\/workshop\/user\/pub-foam$/);
  // The shared panel's own button closes it (it was "Close" in the page's old dialog).
  await page
    .getByRole('dialog', { name: 'Share this page' })
    .getByRole('button', { name: 'Back' })
    .click();
  await expect(page.getByLabel('Page link')).toHaveCount(0);
});

test('a publisher with no page says so and leads back to the workshop', async ({ page }) => {
  await fakeWorkshop(page, CARDS);
  await openWorkshop(page, '/workshop/user/nobody-here');
  await expect(page.getByTestId('publisher-gone')).toContainText('No such publisher');
  await page.getByRole('button', { name: 'Back to the workshop' }).click();
  await expect(page.getByTestId('workshop-list')).toBeVisible();
  await expect.poll(() => here(page)).toBe('/workshop');
});

test('an unreachable workshop is a notice with Try again, and the page loads once it is back', async ({
  page,
}) => {
  const fake = await fakeWorkshop(page, CARDS);
  fake.reachable(false);
  await openWorkshop(page, '/workshop/user/pub-foam');
  await expect(page.getByTestId('workshop-failed')).toContainText("can't be reached");
  fake.reachable(true);
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByTestId('publisher-handle')).toHaveText('foamwright');
  await expect(cards(page).first()).toBeVisible();
});

test('on your own page the eye hides a tank and shows it again; a hidden tank is dashed', async ({
  page,
}) => {
  const fake = await fakeWorkshop(page, CARDS);
  fake.me = OWN;
  const wasHidden = FOAM[FOAM.length - 1];
  fake.hidden.add(wasHidden.id);
  await openWorkshop(page, '/workshop/user/pub-foam');
  await expect(page.getByTestId('publisher-note')).toContainText('This is your page');
  // The tank hidden before is shown dashed, though no list has it.
  const old = page.locator(`[data-tank-id="${wasHidden.id}"]`);
  await expect(old).toHaveAttribute('data-hidden', 'true');
  // The totals do not count it.
  await expect(page.getByTestId('publisher-totals')).toContainText(`${FOAM.length - 1} tanks`);
  const first = page.locator('.wk-card:not([data-hidden])').first();
  const id = (await first.getAttribute('data-tank-id'))!;
  await first.getByTestId('hide-tank').click();
  await expect(page.locator(`[data-tank-id="${id}"]`)).toHaveAttribute('data-hidden', 'true');
  await expect(page.getByTestId('publisher-note')).toContainText('The tank is hidden.');
  expect(fake.patches).toEqual([{ id, hidden: true }]);
  await expect(page.getByTestId('publisher-totals')).toContainText(`${FOAM.length - 2} tanks`);
  // Show it again.
  await page.locator(`[data-tank-id="${id}"]`).getByTestId('hide-tank').click();
  await expect(page.locator(`[data-tank-id="${id}"]`)).not.toHaveAttribute('data-hidden', 'true');
  await expect(page.getByTestId('publisher-note')).toContainText('shown again');
  expect(fake.patches[1]).toEqual({ id, hidden: false });
  // Pressing the eye does not open the tank.
  expect(here(page)).toContain('/workshop/user/pub-foam');
});

test('a tank hidden during the visit stays on your page when a filter changes, to be shown again', async ({
  page,
}) => {
  const fake = await fakeWorkshop(page, CARDS);
  fake.me = OWN;
  await openWorkshop(page, '/workshop/user/pub-foam');
  // A tier with more than one tank, so the list of that tier is not empty once one is hidden.
  const shared = FOAM.find((c) => FOAM.filter((o) => o.tier === c.tier).length > 1)!;
  const id = shared.id;
  const tier = shared.tier;
  const first = page.locator(`[data-tank-id="${id}"]`);
  await first.getByTestId('hide-tank').click();
  await expect(page.locator(`[data-tank-id="${id}"]`)).toHaveAttribute('data-hidden', 'true');
  // The server leaves a hidden tank out of every list: a new list must not lose it from the page.
  await page.getByRole('button', { name: `Tier ${tier}`, exact: true }).click();
  await expect.poll(() => here(page)).toContain(`tier=${tier}`);
  await expect(page.getByTestId('workshop-count')).toBeVisible();
  const card = page.locator(`[data-tank-id="${id}"]`);
  await expect(card).toHaveAttribute('data-hidden', 'true');
  await card.getByTestId('hide-tank').click();
  await expect(card).not.toHaveAttribute('data-hidden', 'true');
  expect(fake.patches.map((p) => p.hidden)).toEqual([true, false]);
});

test('the list grows as it is scrolled even when the publisher answers after the first page', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1200, height: 520 });
  const many = fakeCards(80);
  const theirs = many.filter((c) => c.publisher.id === 'pub-foam');
  await fakeWorkshop(page, many);
  // The page's data comes last: the list is on its way, and shown, only after it.
  await page.route(/\/publishers\//, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1200));
    await route.fallback();
  });
  await openWorkshop(page, '/workshop/user/pub-foam');
  await expect(cards(page).first()).toBeVisible();
  const list = page.getByTestId('workshop-list');
  await expect
    .poll(
      async () => {
        await list.evaluate((node) => node.scrollTo(0, node.scrollHeight));
        return cards(page).count();
      },
      { timeout: 20000 },
    )
    .toBe(theirs.length);
});

test('the handle is changed from your own page: a taken one is refused, a free one shows at once', async ({
  page,
}) => {
  const fake = await fakeWorkshop(page, CARDS);
  fake.me = OWN;
  fake.takenHandles.add('tubcaptain');
  await openWorkshop(page, '/workshop/user/pub-foam');
  await page.getByRole('button', { name: 'Change handle' }).click();
  const field = page.getByRole('textbox', { name: 'Handle' });
  await field.fill('tubcaptain');
  await page.getByRole('button', { name: 'Save handle' }).click();
  await expect(page.getByTestId('handle-outcome')).toContainText('Someone else has this handle');
  await field.fill('Foam the Brave');
  await page.getByRole('button', { name: 'Save handle' }).click();
  await expect(page.getByTestId('handle-outcome')).toHaveText('Your handle is changed.');
  expect(fake.handleCalls).toEqual(['tubcaptain', 'Foam the Brave']);
  await page.locator('.wk-dialog-actions').getByRole('button', { name: 'Close' }).click();
  await expect(page.getByTestId('publisher-handle')).toHaveText('Foam the Brave');
  // A handle of more than 32 characters is not even sent.
  await page.getByRole('button', { name: 'Change handle' }).click();
  await page.getByRole('textbox', { name: 'Handle' }).fill('x'.repeat(33));
  await expect(page.getByRole('button', { name: 'Save handle' })).toBeDisabled();
  expect(fake.handleCalls).toHaveLength(2);
});

test('a banned account sees its page without the eye or the handle change', async ({ page }) => {
  const fake = await fakeWorkshop(page, CARDS);
  fake.me = { ...OWN, banned: true };
  await openWorkshop(page, '/workshop/user/pub-foam');
  await expect(page.getByTestId('publisher-note')).toContainText('banned');
  await expect(cards(page).first()).toBeVisible();
  await expect(page.getByTestId('hide-tank')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Change handle' })).toHaveCount(0);
});

test('somebody else’s page is public even when logged in', async ({ page }) => {
  const fake = await fakeWorkshop(page, CARDS);
  fake.me = OWN;
  await openWorkshop(page, '/workshop/user/pub-tub');
  await expect(page.getByTestId('publisher-handle')).toHaveText('tubcaptain');
  await expect(cards(page).first()).toBeVisible();
  await expect(page.getByTestId('publisher-note')).toHaveCount(0);
  await expect(page.getByTestId('hide-tank')).toHaveCount(0);
});
