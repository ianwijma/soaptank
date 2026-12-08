import { expect, test, type Page } from '@playwright/test';
import { defaultAccount, fakeAccountApi, rememberLogin } from './helpers/account-fake';
import { waitForMainMenu } from './helpers/main-menu';
import { fakeCards, fakeWorkshop } from './helpers/workshop-fake';

// The workshop with the game's own login (step 9, rows G5 to G7 with G18): Report, hide and the
// handle change with a session, end to end. The account's API is `helpers/account-fake.ts` (login,
// who is logged in); the workshop's is `helpers/workshop-fake.ts`, given that login to follow. The
// same calls against the real server are `server/test/workshop-session.test.ts`. Each test is its
// own group, so CI's slices can cut here.
test.describe.configure({ mode: 'parallel' });

const ME = 'acc_fake_1';
// The first three tanks are the logged-in account's (their publisher is its id).
const CARDS = fakeCards(14).map((card, i) =>
  i < 3 ? { ...card, publisher: { id: ME, handle: 'ada' } } : card,
);
const MINE = CARDS.filter((card) => card.publisher.id === ME);
const THEIRS = CARDS.filter((card) => card.publisher.id !== ME);
const cards = (page: Page) => page.getByTestId('workshop-card');
/** The cards of one publisher (the handle under the picture, not any text with it inside). */
const cardsOf = (page: Page, handle: string) =>
  cards(page).filter({
    has: page.locator('.wk-card-publisher', { hasText: new RegExp(`^${handle}$`) }),
  });
const pill = (page: Page) => page.locator('.account-pill');

async function toMenu(page: Page, address = '/') {
  await page.goto(address);
  await page.getByRole('button', { name: 'Play' }).click();
  await waitForMainMenu(page);
}
async function toWorkshop(page: Page, address: string) {
  await page.goto(address);
  await page.getByRole('button', { name: 'Play' }).click();
  await expect(page.getByTestId('workshop-screen')).toBeVisible({ timeout: 60000 });
}
async function report(page: Page) {
  await page.getByRole('button', { name: 'Report', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Report this tank' });
  await dialog.getByRole('radio', { name: 'Broken or unfair tank' }).click();
  await dialog.getByRole('button', { name: 'Send report' }).click();
  return dialog.getByTestId('report-outcome');
}

test('logged in at the menu, a player reports a tank in the workshop with the session', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const api = await fakeAccountApi(page);
  const fake = await fakeWorkshop(page, CARDS, 6, api);
  await toMenu(page);
  await pill(page).click();
  await page
    .getByRole('dialog', { name: 'Account', exact: true })
    .getByRole('button', { name: 'Log in with Discord' })
    .click();
  // The fake Discord sends the browser back to the game, which asks who is logged in.
  await page.getByRole('button', { name: 'Play' }).click();
  await waitForMainMenu(page);
  await expect(pill(page)).toHaveText('Logged in');
  await page.getByRole('button', { name: 'Workshop', exact: true }).click();
  await expect(cards(page).first()).toBeVisible();
  await cardsOf(page, 'foamwright').first().click();
  await expect(page.getByRole('button', { name: 'Report', exact: true })).toBeVisible();
  await expect(await report(page)).toHaveAttribute('data-outcome', 'sent');
  expect(fake.reports).toHaveLength(1);
  expect(errors).toEqual([]);
});

test('logged out, Report says where to log in and the page of a publisher is the public one', async ({
  page,
}) => {
  const api = await fakeAccountApi(page);
  const fake = await fakeWorkshop(page, CARDS, 6, api);
  await toWorkshop(page, `/workshop/tank/${THEIRS[0].id}`);
  const outcome = await report(page);
  await expect(outcome).toHaveAttribute('data-outcome', 'login');
  await expect(outcome).toHaveText('Log in from the main menu to report a tank.');
  expect(fake.reports).toEqual([]);
  // Nobody logged in is nobody's page: the public one, no eye, no handle change.
  await page.goto(`/workshop/user/${ME}`);
  await page.getByRole('button', { name: 'Play' }).click();
  await expect(page.getByTestId('publisher-handle')).toHaveText('ada');
  await expect(page.getByTestId('hide-tank')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Change handle' })).toHaveCount(0);
  // Nothing but the question who is logged in was asked of the account side.
  expect([...new Set(api.requests)]).toEqual(['GET /me/account']);
});

test('your own page after a login: hide and show a tank, a new handle shows at the menu', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const api = await fakeAccountApi(page, { account: defaultAccount({ id: ME, handle: 'ada' }) });
  await rememberLogin(page);
  const fake = await fakeWorkshop(page, CARDS, 6, api);
  await toMenu(page);
  await expect(pill(page)).toHaveText('ada');
  await page.getByRole('button', { name: 'Workshop', exact: true }).click();
  await cardsOf(page, 'ada').first().click();
  await page.locator('.wk-tank-head .wk-card-publisher').click();
  await expect(page.getByTestId('publisher-note')).toContainText('This is your page');
  await expect(cards(page)).toHaveCount(MINE.length);
  const first = cards(page).first();
  const id = (await first.getAttribute('data-tank-id'))!;
  await first.getByTestId('hide-tank').click();
  await expect(page.locator(`[data-tank-id="${id}"]`)).toHaveAttribute('data-hidden', 'true');
  expect(fake.patches).toEqual([{ id, hidden: true }]);
  await page.locator(`[data-tank-id="${id}"]`).getByTestId('hide-tank').click();
  await expect(page.locator(`[data-tank-id="${id}"]`)).not.toHaveAttribute('data-hidden', 'true');
  await page.getByRole('button', { name: 'Change handle' }).click();
  await page.getByRole('textbox', { name: 'Handle' }).fill('Ada L');
  await page.getByRole('button', { name: 'Save handle' }).click();
  await expect(page.getByTestId('handle-outcome')).toHaveText('Your handle is changed.');
  expect(fake.handleCalls).toEqual(['Ada L']);
  await expect(page.getByTestId('publisher-handle')).toHaveText('Ada L');
  // The game's own login follows: the menu's pill and the account dialog say the new handle.
  await page.locator('.wk-dialog-actions').getByRole('button', { name: 'Close' }).click();
  await page.getByRole('button', { name: 'Menu', exact: true }).click();
  await waitForMainMenu(page);
  await expect(pill(page)).toHaveText('Ada L');
  expect(errors).toEqual([]);
});

test('a session that ended while a tank is open: Report says so and the menu offers "Log in"', async ({
  page,
}) => {
  const api = await fakeAccountApi(page, { account: defaultAccount({ id: ME, handle: 'ada' }) });
  await rememberLogin(page);
  const fake = await fakeWorkshop(page, CARDS, 6, api);
  await toWorkshop(page, `/workshop/tank/${THEIRS[0].id}`);
  // The login ends on the server (a log out in another tab, an expired session).
  api.account = null;
  const outcome = await report(page);
  await expect(outcome).toHaveAttribute('data-outcome', 'login');
  expect(fake.reports).toEqual([]);
  await page.getByRole('button', { name: 'Cancel' }).click();
  await page.getByRole('button', { name: 'Menu', exact: true }).click();
  await waitForMainMenu(page);
  // The game asked again who is logged in: nobody, so the pill is the way to log in.
  await expect(pill(page)).toHaveText('Log in');
});

test('a banned account sees its page without the eye or the handle, and cannot report', async ({
  page,
}) => {
  const api = await fakeAccountApi(page, {
    account: defaultAccount({ id: ME, handle: 'ada', banned: true }),
  });
  await rememberLogin(page);
  const fake = await fakeWorkshop(page, CARDS, 6, api);
  await toWorkshop(page, `/workshop/user/${ME}`);
  await expect(page.getByTestId('publisher-handle')).toHaveText('ada');
  await expect(cards(page).first()).toBeVisible();
  await expect(page.getByTestId('hide-tank')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Change handle' })).toHaveCount(0);
  await page.goto(`/workshop/tank/${THEIRS[0].id}`);
  await page.getByRole('button', { name: 'Play' }).click();
  await expect(page.getByRole('heading', { name: THEIRS[0].name })).toBeVisible();
  await expect(await report(page)).toHaveAttribute('data-outcome', 'refused');
  expect(fake.reports).toEqual([]);
});

test('after logging out at the menu the workshop is the public one again', async ({ page }) => {
  const api = await fakeAccountApi(page, { account: defaultAccount({ id: ME, handle: 'ada' }) });
  await rememberLogin(page);
  await fakeWorkshop(page, CARDS, 6, api);
  await toMenu(page);
  await pill(page).click();
  const dialog = page.getByRole('dialog', { name: 'Account', exact: true });
  await dialog.getByRole('button', { name: 'Log out' }).click();
  await dialog.getByRole('button', { name: 'Not now' }).click();
  await expect(pill(page)).toHaveText('Log in');
  await page.getByRole('button', { name: 'Workshop', exact: true }).click();
  await cardsOf(page, 'ada').first().click();
  await page.locator('.wk-tank-head .wk-card-publisher').click();
  await expect(page.getByTestId('publisher-handle')).toHaveText('ada');
  await expect(page.getByTestId('publisher-note')).toHaveCount(0);
  await expect(page.getByTestId('hide-tank')).toHaveCount(0);
});
