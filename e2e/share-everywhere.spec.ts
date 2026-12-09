import { expect, test, type Page } from '@playwright/test';
import { builtInTanks } from './helpers/built-in-tanks';
import { watchForPageErrors } from './helpers/journey/app';
import { openMyTanks } from './helpers/journey/editor';
import { waitForMainMenu } from './helpers/main-menu';
import { encodeFixtureBuild } from './helpers/tank-code';
import { fakeCards, fakePacks, fakeWorkshop, fridays } from './helpers/workshop-fake';

// One Share panel everywhere (docs/v2-plan.md, section 4, "Share button": "On a phone it opens the
// phone's own share window. On a desktop it shows the link with a copy button"): the workshop's
// tank, publisher and pack pages and a subscribed tank in My tanks give the panel the editor, the
// arena and My tanks already gave. The editor's, arena's and own tanks' panels are in `share.spec.ts`
// and `share-link.spec.ts`.
test.describe.configure({ mode: 'parallel' });

const CARDS = fakeCards(40);
const card = CARDS.find((c) => c.usableByPlayer && !c.usableAsEnemy && c.version > 1)!;
const WEEKS = fridays('2026-12-04', 12);

type Shared = { title?: string; url?: string; text?: string }[];
async function stubShareWindow(page: Page) {
  await page.addInitScript(() => {
    const shared: Shared = [];
    Object.assign(window, { shared });
    Object.defineProperty(navigator, 'share', {
      configurable: true,
      value: async (data: Shared[number]) => void shared.push(data),
    });
  });
}
const shared = (page: Page) =>
  page.evaluate(() => (window as unknown as { shared: Shared }).shared);

async function openWorkshop(page: Page, address: string) {
  await fakeWorkshop(page, CARDS);
  await fakePacks(page, WEEKS, 10, {});
  await page.goto(address);
  await expect(page.getByRole('heading', { name: 'Build a tank out of bubbles.' })).toBeVisible();
  await page.getByRole('button', { name: 'Play' }).click();
  await expect(page.getByTestId('workshop-screen')).toBeVisible({ timeout: 60000 });
}
const panel = (page: Page, name: string) => page.getByRole('dialog', { name, exact: true });
const origin = (page: Page) => new URL(page.url()).origin;

const PAGES = [
  {
    place: 'the tank page',
    address: `/workshop/tank/${card.id}`,
    open: (page: Page) => page.locator('.wk-action[data-action="share"]'),
    dialog: 'Share this tank',
    label: 'Tank link',
    link: (page: Page) => `${origin(page)}/workshop/tank/${card.id}`,
  },
  {
    place: 'the publisher page',
    address: '/workshop/user/pub-foam',
    open: (page: Page) => page.getByRole('button', { name: 'Share', exact: true }),
    dialog: 'Share this page',
    label: 'Page link',
    link: (page: Page) => `${origin(page)}/workshop/user/pub-foam`,
  },
  {
    place: 'the pack page',
    address: `/workshop/packs/${WEEKS[1]}`,
    open: (page: Page) => page.getByRole('button', { name: 'Share', exact: true }),
    dialog: 'Share this pack',
    label: 'Pack link',
    link: (page: Page) => `${origin(page)}/workshop/packs/${WEEKS[1]}`,
  },
] as const;

for (const shown of PAGES) {
  test(`desktop: Share on ${shown.place} shows the link with a copy button`, async ({
    page,
    context,
  }) => {
    const errors = watchForPageErrors(page);
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await stubShareWindow(page);
    // A desktop: the browser may have a share window (stubbed above), the panel still only copies
    // because the pointer is not a touch one.
    await openWorkshop(page, shown.address);
    await shown.open(page).click();
    const dialog = panel(page, shown.dialog);
    await expect(dialog.getByLabel(shown.label)).toHaveValue(shown.link(page));
    await expect(dialog.getByRole('button', { name: 'SHARE…' })).toHaveCount(0);
    await dialog.getByRole('button', { name: 'COPY LINK' }).click();
    await expect(dialog.getByRole('status')).toHaveText(`${shown.label} copied.`);
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(shown.link(page));
    await dialog.getByRole('button', { name: 'Back', exact: true }).click();
    await expect(dialog).toHaveCount(0);
    expect(errors).toEqual([]);
  });
}

test.describe('phone', () => {
  test.use({
    viewport: { width: 390, height: 844 },
    screen: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });

  for (const shown of PAGES) {
    test(`Share on ${shown.place} opens the phone's own share window with the link`, async ({
      page,
    }) => {
      const errors = watchForPageErrors(page);
      await stubShareWindow(page);
      await openWorkshop(page, shown.address);
      await shown.open(page).tap();
      const dialog = panel(page, shown.dialog);
      await expect(dialog.getByLabel(shown.label)).toHaveValue(shown.link(page));
      await dialog.getByRole('button', { name: 'SHARE…' }).tap();
      const got = await shared(page);
      expect(got).toHaveLength(1);
      expect(got[0]!.url).toBe(shown.link(page));
      // The panel stays, with its copy button, as it does for the editor and the arena.
      await expect(dialog.getByRole('button', { name: 'COPY LINK' })).toBeEnabled();
      expect(errors).toEqual([]);
    });
  }
});

// ---- A subscribed tank in My tanks -------------------------------------------------------------
const API_HOST = /^https:\/\/api-soaptank\.wijma\.cloud\//;
const duck = {
  id: 'duck',
  version: 6,
  code: encodeFixtureBuild(builtInTanks.avatar_defaults[3]),
  name: 'Rubber Duck',
  handle: 'bubblesmith',
  latestVersion: 8,
  seenVersion: 8,
  uses: 12100,
};

async function openLibrary(page: Page) {
  await page.route(API_HOST, (route) => route.abort('connectionrefused'));
  await page.addInitScript(
    (record) => {
      if (!localStorage.getItem('soaptank.profile.v1'))
        localStorage.setItem('soaptank.profile.v1', JSON.stringify(record));
    },
    {
      version: 10,
      creatorHelpSeen: true,
      tanks: [],
      achievements: [],
      progression: [],
      nextTankId: 10000100,
      settings: {},
      subscriptions: [duck],
      published: [],
    },
  );
  await page.goto('/');
  await page.getByRole('button', { name: 'Play' }).click();
  await waitForMainMenu(page);
  await openMyTanks(page);
}

test('a subscribed tank in My tanks has Share, which gives the link of the version held', async ({
  page,
  context,
}) => {
  const errors = watchForPageErrors(page);
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await openLibrary(page);
  const entry = page.getByTestId('workshop-card').filter({ hasText: 'Rubber Duck' });
  await entry.getByRole('button', { name: 'Share', exact: true }).click();
  const dialog = panel(page, 'Share tank');
  // The held version (v6), not the newest (v8): the version the card shows.
  const link = `${origin(page)}/workshop/tank/duck/version/6`;
  await expect(dialog.getByLabel('Tank link')).toHaveValue(link);
  await dialog.getByRole('button', { name: 'COPY LINK' }).click();
  await expect(dialog.getByRole('status')).toHaveText('Tank link copied.');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(link);
  await dialog.getByRole('button', { name: 'Back', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  expect(errors).toEqual([]);
});
