import { expect, test, type Page } from '@playwright/test';
import { passStartScreen } from './helpers/start-screen';
import type { TankDesign } from '../src/game/core/types';
import { withWorld } from './helpers/wide-window';
import { defaultAccount, fakeAccountApi, rememberLogin } from './helpers/account-fake';
import { builtInTanks } from './helpers/built-in-tanks';
import { fakeCards, fakeWorkshop } from './helpers/workshop-fake';

// "Play now" on the player's OWN workshop tank (decision 187): shown, no Subscribe, and it starts
// the own library copy without a subscription (the server refuses one: own_tank). Without the copy
// on this device the published build is played, still unsubscribed. Someone else's tank is
// unchanged (`e2e/workshop-play-now.spec.ts`). The API is `helpers/workshop-fake.ts` and
// `helpers/account-fake.ts`.
test.describe.configure({ mode: 'parallel' });

const ME = 'acc_fake_1';
const CARDS = fakeCards(40);
const tank = CARDS.find((card) => card.usableByPlayer && card.version === 1)!;
const MINE = { ...tank, publisher: { id: ME, handle: 'ada' } };
const library: TankDesign = {
  ...builtInTanks.avatar_defaults[0],
  id: 'L10000001',
  name: 'Foam Fortress',
  author: 'ada',
};
delete library.sourceCode;
const link = { id: tank.id, localId: 'L10000001', version: 1, name: tank.name };

const play = (page: Page) => page.locator('.wk-action[data-action="play"]');
const canvas = (page: Page) => page.locator('.game-canvas canvas');
const storedProfile = (page: Page) =>
  page.evaluate(() => JSON.parse(localStorage.getItem('soaptank.profile.v1')!));

/** The library holds the copy and its link unless `copy` is false (deleted, or another device). */
async function setUp(page: Page, copy: boolean) {
  const writes: string[] = [];
  page.on('request', (req) => {
    if (req.method() !== 'GET' && req.url().includes('/subscriptions')) writes.push(req.url());
  });
  const api = await fakeAccountApi(page, { account: defaultAccount({ handle: 'ada' }) });
  await fakeWorkshop(page, [MINE] as typeof CARDS, 6, api);
  await rememberLogin(page);
  await page.addInitScript(
    ([held, links]) => {
      if (localStorage.getItem('soaptank.profile.v1')) return;
      localStorage.setItem(
        'soaptank.profile.v1',
        JSON.stringify({
          version: 1,
          creatorHelpSeen: true,
          tanks: held ? [JSON.parse(held)] : [],
          published: JSON.parse(links!),
          achievements: [],
          progression: [],
          nextTankId: 10000100,
          settings: {},
        }),
      );
    },
    copy ? [JSON.stringify(library), JSON.stringify([link])] : [null, '[]'],
  );
  return writes;
}
async function openTank(page: Page) {
  await page.goto(`/workshop/tank/${tank.id}`);
  await passStartScreen(page);
  await expect(page.getByTestId('workshop-tank')).toBeVisible({ timeout: 60000 });
  await expect(page.locator('.account-pill')).toHaveText('ada');
}

for (const copy of [true, false]) {
  test(`own tank${copy ? '' : ' without its copy on this device'}: Play now starts a run, no Subscribe, no subscription`, async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    const writes = await setUp(page, copy);
    await openTank(page);
    await expect(page.locator('.wk-action[data-action="subscribe"]')).toHaveCount(0);
    await expect(play(page)).toBeVisible();
    await expect(play(page)).toContainText('own copy');
    await play(page).click();
    await expect(canvas(page)).toBeVisible({ timeout: 30000 });
    // The run: level 0 as for every Play now (the starter drives), and the selected build is in
    // its upgrade library (the own copy, or the published build when the copy is not here), as
    // someone else's tank is after its Play now.
    const run = await withWorld(page, (world) => ({
      level: world.progression.level as number,
      library: world.avatarLibrary.map((held: TankDesign) => `${held.id}|${held.name}`),
    }));
    expect(run.level).toBe(0);
    expect(run.library).toContain(
      copy ? `${library.id}|${library.name}` : `workshop:${tank.id}|${tank.name}`,
    );
    if (copy) expect(run.library).toHaveLength(1);
    const profile = await storedProfile(page);
    expect(profile.subscriptions ?? []).toEqual([]);
    // The library is as it was: the copy is kept, none is added.
    expect(profile.tanks.map((held: TankDesign) => held.id)).toEqual(copy ? [library.id] : []);
    expect(writes).toEqual([]);
    expect(errors).toEqual([]);
  });
}

test('while the account lookup is pending Play now is disabled and busy, then it works', async ({
  page,
}) => {
  await setUp(page, false);
  let release!: () => void;
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route(/\/me\/account$/, async (route) => {
    await held;
    await route.fallback();
  });
  await page.goto(`/workshop/tank/${tank.id}`);
  await passStartScreen(page);
  await expect(page.getByTestId('workshop-tank')).toBeVisible({ timeout: 60000 });
  await expect(play(page)).toBeDisabled();
  await expect(play(page)).toHaveAttribute('aria-busy', 'true');
  release();
  await expect(play(page)).toBeEnabled();
  await expect(play(page)).not.toHaveAttribute('aria-busy');
  await expect(play(page)).toContainText('own copy');
  await play(page).click();
  await expect(canvas(page)).toBeVisible({ timeout: 30000 });
});
