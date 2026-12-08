import { expect, test, type Page } from '@playwright/test';
import { defaultAccount, fakeAccountApi, rememberLogin } from './helpers/account-fake';
import { fakeCards, fakeWorkshop } from './helpers/workshop-fake';

// The user pill in the header of every workshop page (mockups v5 and v6): the menu's own pill
// (`AccountPill`), at the header's end. Logged out it opens the account dialog, whose login comes
// back to the same page; logged in it shows the handle and leads to the player's own page. The APIs
// are the two stand-ins (`helpers/account-fake.ts`, `helpers/workshop-fake.ts`). Each test is its
// own group, so CI's slices can cut here.
test.describe.configure({ mode: 'parallel' });

const ME = 'acc_fake_1';
const CARDS = fakeCards(14).map((card, i) =>
  i < 3 ? { ...card, publisher: { id: ME, handle: 'ada' } } : card,
);
const OTHER = CARDS[5];
const PAGES = [
  { name: 'Browse', address: '/workshop' },
  { name: 'a tank', address: `/workshop/tank/${OTHER.id}` },
  { name: 'a publisher', address: '/workshop/user/pub-foam' },
  { name: 'the weekly pack', address: '/workshop/packs' },
];
const pill = (page: Page) => page.locator('.wk-top .account-pill');
const path = (page: Page) => new URL(page.url()).pathname;

async function openWorkshop(page: Page, address: string) {
  await page.goto(address);
  await page.getByRole('button', { name: 'Play' }).click();
  await expect(page.getByTestId('workshop-screen')).toBeVisible({ timeout: 60000 });
}

for (const { name, address } of PAGES)
  test(`${name}: logged out the header offers the login, logged in it shows the handle`, async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    const api = await fakeAccountApi(page);
    await fakeWorkshop(page, CARDS, 6, api);
    await openWorkshop(page, address);
    await expect(pill(page)).toHaveText('Log in');
    // It is the one pill: the menu's corner pill is not on this screen.
    await expect(page.locator('.account-pill')).toHaveCount(1);
    api.account = defaultAccount({ id: ME, handle: 'ada' });
    await rememberLogin(page);
    await page.reload();
    await page.getByRole('button', { name: 'Play' }).click();
    await expect(pill(page)).toHaveText('ada');
    expect(errors).toEqual([]);
  });

test('logged out, the login comes back to the same workshop page', async ({ page }) => {
  const api = await fakeAccountApi(page);
  await fakeWorkshop(page, CARDS, 6, api);
  await openWorkshop(page, `/workshop/tank/${OTHER.id}`);
  await pill(page).click();
  const dialog = page.getByRole('dialog', { name: 'Account', exact: true });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Log in with Discord' }).click();
  // The fake Discord sends the browser straight back, to the page it left.
  expect(api.returned).toBe(`/workshop/tank/${OTHER.id}`);
  await page.getByRole('button', { name: 'Play' }).click();
  await expect(page.getByRole('heading', { name: OTHER.name })).toBeVisible();
  expect(path(page)).toBe(`/workshop/tank/${OTHER.id}`);
  await expect(pill(page)).toHaveText('Logged in');
});

test('logged in, the pill leads to your own publisher page, and stays there when pressed again', async ({
  page,
}) => {
  const api = await fakeAccountApi(page, { account: defaultAccount({ id: ME, handle: 'ada' }) });
  await rememberLogin(page);
  await fakeWorkshop(page, CARDS, 6, api);
  await openWorkshop(page, `/workshop/tank/${OTHER.id}`);
  await expect(pill(page)).toHaveText('ada');
  await expect(pill(page)).toHaveAccessibleName('Account: ada, your page');
  await pill(page).click();
  await expect.poll(() => path(page)).toBe(`/workshop/user/${ME}`);
  await expect(page.getByTestId('publisher-note')).toContainText('This is your page');
  const entries = await page.evaluate(() => history.length);
  await pill(page).click();
  expect(await page.evaluate(() => history.length)).toBe(entries);
  expect(path(page)).toBe(`/workshop/user/${ME}`);
  // Back returns to the tank it came from.
  await page.goBack();
  await expect.poll(() => path(page)).toBe(`/workshop/tank/${OTHER.id}`);
});

test('logged in with no handle yet (nothing published) the pill opens the account dialog', async ({
  page,
}) => {
  const api = await fakeAccountApi(page, { account: defaultAccount({ id: ME, handle: null }) });
  await rememberLogin(page);
  await fakeWorkshop(page, CARDS, 6, api);
  await openWorkshop(page, '/workshop');
  await expect(pill(page)).toHaveText('Logged in');
  await pill(page).click();
  const dialog = page.getByRole('dialog', { name: 'Account', exact: true });
  await expect(dialog).toContainText('You pick your public name the first time you publish');
  expect(path(page)).toBe('/workshop');
  await dialog.getByRole('button', { name: 'Done' }).click();
  await expect(dialog).toHaveCount(0);
  // The pill is back and still the one pill.
  await expect(pill(page)).toBeVisible();
});

for (const size of [
  { label: 'a phone held upright', width: 390, height: 844 },
  { label: 'a phone held sideways', width: 844, height: 390 },
]) {
  test(`${size.label}: the pill and the tabs are on screen, none over another`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: size.width, height: size.height });
    const api = await fakeAccountApi(page, {
      account: defaultAccount({ id: ME, handle: 'a-long-handle-of-thirty-two-chars!' }),
    });
    await rememberLogin(page);
    await fakeWorkshop(page, CARDS, 6, api);
    await openWorkshop(page, '/workshop');
    await expect(pill(page)).toBeVisible();
    const boxes = await page.evaluate(() => {
      const rect = (selector: string) => {
        const box = document.querySelector(selector)!.getBoundingClientRect();
        return { left: box.left, right: box.right, top: box.top, bottom: box.bottom };
      };
      return {
        pill: rect('.wk-top .account-pill'),
        tabs: rect('.wk-top .wk-tabs'),
        title: rect('.wk-top .wk-title'),
        back: rect('.wk-top > .editor-pill'),
        scroll: document.documentElement.scrollWidth,
      };
    });
    expect(boxes.pill.left).toBeGreaterThanOrEqual(0);
    expect(boxes.pill.right).toBeLessThanOrEqual(size.width);
    expect(boxes.scroll).toBeLessThanOrEqual(size.width);
    const apart = (a: typeof boxes.pill, b: typeof boxes.pill) =>
      a.right <= b.left + 1 ||
      b.right <= a.left + 1 ||
      a.bottom <= b.top + 1 ||
      b.bottom <= a.top + 1;
    expect(apart(boxes.pill, boxes.tabs)).toBe(true);
    expect(apart(boxes.pill, boxes.title)).toBe(true);
    expect(apart(boxes.pill, boxes.back)).toBe(true);
  });
}
