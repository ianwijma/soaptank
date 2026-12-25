import { expect, test, type Page } from '@playwright/test';
import { passStartScreen } from './helpers/start-screen';
import { builtInTanks } from './helpers/built-in-tanks';
import { watchForPageErrors } from './helpers/journey/app';
import { openMyTanks } from './helpers/journey/editor';
import { waitForMainMenu } from './helpers/main-menu';
import { encodeFixtureBuild } from './helpers/tank-code';
import { fakeCards, fakeWorkshop } from './helpers/workshop-fake';

// A library card shows the Browse card's information, and its author's name opens the publisher's
// page (docs/v2-plan.md, workstream G, "Library cards", decision 119). A subscription keeps the
// publisher's id for it; one made before that, a tank of the player's own and a deleted user's tank
// have no page, so their name is plain text. Back from that page leads to My tanks.
test.describe.configure({ mode: 'parallel' });

const sub = (id: string, name: string, base: number, over: Record<string, unknown> = {}) => ({
  id,
  version: 6,
  code: encodeFixtureBuild(builtInTanks.avatar_defaults[base]),
  name,
  handle: 'bubbleneth',
  latestVersion: 6,
  seenVersion: 6,
  uses: 12100,
  ...over,
});
const subscriptions = [
  // The workshop fake's publisher "foamwright" has the id pub-foam.
  sub('duck', 'Rubber Duck', 3, { handle: 'foamwright', publisherId: 'pub-foam' }),
  // Subscribed before the id was kept.
  sub('hot', 'Hot Tub', 4),
  // A deleted user.
  sub('gone', 'Ghost Ship', 5, { handle: null }),
];
const mine = {
  ...builtInTanks.avatar_defaults[1],
  id: 'L10000001',
  name: 'Pumice',
  author: 'Me',
};

async function openLibrary(page: Page) {
  await fakeWorkshop(page, fakeCards(40));
  await page.addInitScript(
    (record) => {
      if (!localStorage.getItem('soaptank.profile.v1'))
        localStorage.setItem('soaptank.profile.v1', JSON.stringify(record));
    },
    {
      version: 10,
      creatorHelpSeen: true,
      tanks: [mine],
      achievements: [],
      progression: [],
      nextTankId: 10000100,
      settings: {},
      subscriptions,
      published: [],
    },
  );
  await page.goto('/');
  await passStartScreen(page);
  await waitForMainMenu(page);
  await openMyTanks(page);
  await expect(page.getByTestId('workshop-card')).toHaveCount(4);
}
const card = (page: Page, name: string) =>
  page.getByTestId('workshop-card').filter({ hasText: name });

async function opensTheirPage(page: Page, press: (name: string) => Promise<void>) {
  const errors = watchForPageErrors(page);
  await openLibrary(page);
  // Only the subscription that kept the publisher's id has a name to press.
  const link = card(page, 'Rubber Duck').getByRole('button', { name: 'foamwright', exact: true });
  await expect(link).toBeVisible();
  for (const name of ['Hot Tub', 'Ghost Ship', 'Pumice'])
    await expect(card(page, name).locator('.wk-card-publisher')).toBeVisible();
  for (const name of ['Hot Tub', 'Ghost Ship', 'Pumice'])
    await expect(card(page, name).locator('button.wk-card-publisher')).toHaveCount(0);
  await expect(card(page, 'Hot Tub')).toContainText('by bubbleneth');
  await expect(card(page, 'Ghost Ship')).toContainText('by deleted user');
  await expect(card(page, 'Pumice')).toContainText('by you');

  await press('foamwright');
  // The workshop opens on that publisher's page (the card's own click does not open the tank).
  await expect(page.getByTestId('workshop-screen')).toBeVisible();
  await expect(page.getByTestId('publisher-handle')).toHaveText('foamwright');
  expect(new URL(page.url()).pathname).toBe('/workshop/user/pub-foam');
  // Back leads to My tanks, where the player came from.
  await page.getByRole('button', { name: 'My tanks', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'MY TANKS' })).toBeVisible();
  await expect(page.getByTestId('workshop-card')).toHaveCount(4);
  expect(errors).toEqual([]);
}

test("a subscribed card's author name opens the publisher's page, and Back leads to My tanks", async ({
  page,
}) => {
  await opensTheirPage(page, (name) =>
    card(page, 'Rubber Duck').getByRole('button', { name, exact: true }).click(),
  );
});

test.describe('phone', () => {
  test.use({
    viewport: { width: 390, height: 844 },
    screen: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });

  test("the same on a phone: a tap on the author's name opens the publisher's page", async ({
    page,
  }) => {
    await opensTheirPage(page, (name) =>
      card(page, 'Rubber Duck').getByRole('button', { name, exact: true }).tap(),
    );
  });
});
