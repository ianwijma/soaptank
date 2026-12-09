import { expect, test, type Page } from '@playwright/test';
import { builtInTanks } from './helpers/built-in-tanks';
import { watchForPageErrors } from './helpers/journey/app';
import { openMyTanks } from './helpers/journey/editor';
import { waitForMainMenu } from './helpers/main-menu';
import { encodeFixtureBothRoles, partsIdentityOf } from './helpers/tank-code';

// Share gives the workshop link of a published tank (docs/v2-plan.md, section 4, "Share button";
// step 9, rows D5 and F5), and the code only when the tank is not published or was changed since:
// in My tanks (own tanks: a subscribed card has no Share, `e2e/library-cards.spec.ts`), the editor
// and the arena (own, subscribed and workshop tanks). (The code itself, the phone's share window
// and the unpublished tank are `e2e/share.spec.ts`.)
test.describe.configure({ mode: 'parallel' });

const API_HOST = /^https:\/\/api-soaptank\.wijma\.cloud\//;
const own = (id: string, name: string, base: number) => ({
  ...builtInTanks.avatar_defaults[base],
  id,
  name,
  author: 'Me',
});
const tanks = [
  own('L10000001', 'Pumice', 1),
  own('L10000002', 'Soap Dish', 2),
  own('L10000003', 'Loofah', 3),
];
const subscription = {
  id: 'duck',
  version: 6,
  // Marked for both roles, so that it can be driven (`tank=duck`) and stand as the opponent
  // (`enemy=duck`): the arena refuses a tank named in the wrong role (decision 188).
  code: encodeFixtureBothRoles(builtInTanks.avatar_defaults[4]),
  name: 'Rubber Duck',
  handle: 'bubblesmith',
  latestVersion: 7,
  seenVersion: 6,
  uses: 12100,
};
// Pumice is published as it is; Soap Dish was published as another build, so it was changed since.
const published = [
  {
    id: 'pumice',
    localId: 'L10000001',
    version: 3,
    identity: partsIdentityOf(tanks[0].parts),
  },
  {
    id: 'dish',
    localId: 'L10000002',
    version: 1,
    identity: partsIdentityOf(tanks[2].parts),
  },
];

async function openApp(page: Page, address: string) {
  // The workshop is out of reach: nothing here asks it.
  await page.route(API_HOST, (route) => route.abort('connectionrefused'));
  await page.addInitScript(
    (record) => {
      if (!localStorage.getItem('soaptank.profile.v1'))
        localStorage.setItem('soaptank.profile.v1', JSON.stringify(record));
    },
    {
      version: 10,
      creatorHelpSeen: true,
      tanks,
      achievements: [],
      progression: [],
      nextTankId: 10000100,
      settings: {},
      subscriptions: [subscription],
      published,
    },
  );
  await page.goto(address);
  await page.getByRole('button', { name: 'Play' }).click();
}

const panel = (page: Page) => page.getByRole('dialog', { name: 'Share tank', exact: true });
const linkBox = (page: Page) => panel(page).getByRole('textbox', { name: 'Tank link' });
const codeBox = (page: Page) => panel(page).getByRole('textbox', { name: 'Tank code' });
const origin = (page: Page) => new URL(page.url()).origin;
const card = (page: Page, name: string) =>
  page.getByTestId('workshop-card').filter({ hasText: name });

async function openLibrary(page: Page) {
  await openApp(page, '/');
  await waitForMainMenu(page);
  await openMyTanks(page);
  await expect(page.getByTestId('workshop-card')).toHaveCount(4);
}

test('My tanks: a published tank still as published gives its workshop link', async ({ page }) => {
  const errors = watchForPageErrors(page);
  await openLibrary(page);
  await card(page, 'Pumice').getByRole('button', { name: 'Share', exact: true }).click();
  await expect(linkBox(page)).toHaveValue(`${origin(page)}/workshop/tank/pumice`);
  await expect(codeBox(page)).toHaveCount(0);
  await expect(panel(page)).toContainText('Anyone with this link sees the tank in the workshop.');
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await panel(page).getByRole('button', { name: 'COPY LINK' }).click();
  await expect(panel(page).getByRole('status')).toHaveText('Tank link copied.');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
    `${origin(page)}/workshop/tank/pumice`,
  );
  expect(errors).toEqual([]);
});

test('My tanks: a published tank changed since gives its code, an unpublished one too', async ({
  page,
}) => {
  const errors = watchForPageErrors(page);
  await openLibrary(page);
  await card(page, 'Soap Dish').getByRole('button', { name: 'Share', exact: true }).click();
  await expect(codeBox(page)).toHaveValue(/^ST2\./);
  await expect(linkBox(page)).toHaveCount(0);
  await expect(panel(page)).toContainText('changed after it was published');
  await panel(page).getByRole('button', { name: 'Back', exact: true }).click();
  await card(page, 'Loofah').getByRole('button', { name: 'Share', exact: true }).click();
  await expect(codeBox(page)).toHaveValue(/^ST2\./);
  await expect(panel(page)).toContainText('not published');
  expect(errors).toEqual([]);
});

// A change of only the role boxes counts as a change since published (decision 177), for Share alone:
// links made with the roles they were published for (`roles`).
async function seedRoles(page: Page, roles: Record<string, 'player' | 'both'>) {
  await page.addInitScript(
    (record) => {
      if (!localStorage.getItem('soaptank.profile.v1'))
        localStorage.setItem('soaptank.profile.v1', JSON.stringify(record));
    },
    {
      version: 10,
      creatorHelpSeen: true,
      tanks,
      achievements: [],
      progression: [],
      nextTankId: 10000100,
      settings: {},
      subscriptions: [subscription],
      published: [
        {
          id: 'pumice',
          localId: 'L10000001',
          version: 3,
          identity: partsIdentityOf(tanks[0].parts),
          roles: roles.pumice,
        },
        {
          id: 'dish',
          localId: 'L10000002',
          version: 1,
          identity: partsIdentityOf(tanks[1].parts),
          roles: roles.dish,
        },
      ],
    },
  );
}

test('My tanks: a published tank whose roles changed since gives its code, until it is published again', async ({
  page,
}) => {
  const errors = watchForPageErrors(page);
  // Pumice was published for both roles and holds the player's only; Soap Dish still holds its own.
  await seedRoles(page, { pumice: 'both', dish: 'player' });
  await openLibrary(page);
  await card(page, 'Pumice').getByRole('button', { name: 'Share', exact: true }).click();
  await expect(codeBox(page)).toHaveValue(/^ST2\./);
  await expect(linkBox(page)).toHaveCount(0);
  await expect(panel(page)).toContainText('changed after it was published');
  await panel(page).getByRole('button', { name: 'Back', exact: true }).click();
  await card(page, 'Soap Dish').getByRole('button', { name: 'Share', exact: true }).click();
  await expect(linkBox(page)).toHaveValue(`${origin(page)}/workshop/tank/dish`);
  expect(errors).toEqual([]);
});

test('the editor follows the role boxes: ticking another role gives the code, unticking it the link', async ({
  page,
}) => {
  const errors = watchForPageErrors(page);
  await seedRoles(page, { pumice: 'player', dish: 'player' });
  await openApp(page, '/editor?tank=local:L10000001');
  await expect(page.locator('.editor-screen')).toBeVisible({ timeout: 60000 });
  const share = page.getByRole('button', { name: 'Share', exact: true });
  await share.click();
  await expect(linkBox(page)).toHaveValue(`${origin(page)}/workshop/tank/pumice`);
  await panel(page).getByRole('button', { name: 'Back', exact: true }).click();
  // Only the role boxes change: the parts are the ones published.
  const asEnemy = page.getByTestId('editor-roles').getByRole('checkbox', { name: 'as an enemy' });
  await asEnemy.check();
  await share.click();
  await expect(codeBox(page)).toHaveValue(/^ST2\./);
  await expect(panel(page)).toContainText('changed after it was published');
  await panel(page).getByRole('button', { name: 'Back', exact: true }).click();
  await asEnemy.uncheck();
  await share.click();
  await expect(linkBox(page)).toHaveValue(`${origin(page)}/workshop/tank/pumice`);
  expect(errors).toEqual([]);
});

test('the arena gives the code of a driven tank whose roles changed since published', async ({
  page,
}) => {
  const errors = watchForPageErrors(page);
  await seedRoles(page, { pumice: 'both', dish: 'player' });
  await openApp(page, '/arena?tank=local:L10000001');
  await arena(page).getByRole('button', { name: 'Share tank' }).click({ timeout: 60000 });
  await expect(codeBox(page)).toHaveValue(/^ST2\./);
  await expect(panel(page)).toContainText('changed after it was published');
  await panel(page).getByRole('button', { name: 'Back', exact: true }).click();
  await page.goto('/arena?tank=local:L10000002');
  await page.getByRole('button', { name: 'Play' }).click();
  await arena(page).getByRole('button', { name: 'Share tank' }).click({ timeout: 60000 });
  await expect(linkBox(page)).toHaveValue(`${origin(page)}/arena?tank=dish`);
  expect(errors).toEqual([]);
});

test('the editor gives the link of a tank still as published', async ({ page }) => {
  const errors = watchForPageErrors(page);
  await openApp(page, '/editor?tank=local:L10000001');
  await expect(page.locator('.editor-screen')).toBeVisible({ timeout: 60000 });
  await page.getByRole('button', { name: 'Share', exact: true }).click();
  await expect(linkBox(page)).toHaveValue(`${origin(page)}/workshop/tank/pumice`);
  expect(errors).toEqual([]);
});

test('the editor gives the code of a tank changed since it was published', async ({ page }) => {
  const errors = watchForPageErrors(page);
  await openApp(page, '/editor?tank=local:L10000002');
  await expect(page.locator('.editor-screen')).toBeVisible({ timeout: 60000 });
  await page.getByRole('button', { name: 'Share', exact: true }).click();
  await expect(codeBox(page)).toHaveValue(/^ST2\./);
  await expect(panel(page)).toContainText('changed after it was published');
  expect(errors).toEqual([]);
});

const arena = (page: Page) => page.getByRole('region', { name: 'Test arena' });

test('the arena gives a link that reopens the same published tank', async ({ page }) => {
  const errors = watchForPageErrors(page);
  await openApp(page, '/arena?tank=local:L10000001');
  await arena(page).getByRole('button', { name: 'Share tank' }).click({ timeout: 60000 });
  await expect(linkBox(page)).toHaveValue(`${origin(page)}/arena?tank=pumice`);
  expect(errors).toEqual([]);
});

test('the arena link reopens the opponent too (`enemy=`), with or without a tank chosen to drive', async ({
  page,
}) => {
  const errors = watchForPageErrors(page);
  // The opponent is a subscribed tank, so no call to the workshop is needed.
  await openApp(page, '/arena?tank=local:L10000001&enemy=duck&enemy-version=6');
  await arena(page).getByRole('button', { name: 'Share tank' }).click({ timeout: 60000 });
  await expect(linkBox(page)).toHaveValue(
    `${origin(page)}/arena?tank=pumice&enemy=duck&enemy-version=6`,
  );
  await panel(page).getByRole('button', { name: 'Back', exact: true }).click();
  // Nothing chosen to drive: the opponent alone is the link.
  await page.goto('/arena?enemy=duck&enemy-version=6');
  await page.getByRole('button', { name: 'Play' }).click();
  await arena(page).getByRole('button', { name: 'Share tank' }).click({ timeout: 60000 });
  await expect(linkBox(page)).toHaveValue(`${origin(page)}/arena?enemy=duck&enemy-version=6`);
  await panel(page).getByRole('button', { name: 'Back', exact: true }).click();
  // A driven tank with no link is shared as its code, as without an opponent.
  await page.goto('/arena?tank=local:L10000002&enemy=duck&enemy-version=6');
  await page.getByRole('button', { name: 'Play' }).click();
  await arena(page).getByRole('button', { name: 'Share tank' }).click({ timeout: 60000 });
  await expect(codeBox(page)).toHaveValue(/^ST2\./);
  expect(errors).toEqual([]);
});

test('an own tank opened by its workshop id is the library copy: changed since gives the code', async ({
  page,
}) => {
  const errors = watchForPageErrors(page);
  await openApp(page, '/arena?tank=pumice');
  await arena(page).getByRole('button', { name: 'Share tank' }).click({ timeout: 60000 });
  await expect(linkBox(page)).toHaveValue(`${origin(page)}/arena?tank=pumice`);
  await panel(page).getByRole('button', { name: 'Back', exact: true }).click();
  await page.goto('/arena?tank=dish');
  await page.getByRole('button', { name: 'Play' }).click();
  await arena(page).getByRole('button', { name: 'Share tank' }).click({ timeout: 60000 });
  await expect(codeBox(page)).toHaveValue(/^ST2\./);
  await expect(panel(page)).toContainText('changed after it was published');
  expect(errors).toEqual([]);
});

test('the arena gives the version held of a subscribed tank, and the code of a changed own tank', async ({
  page,
}) => {
  const errors = watchForPageErrors(page);
  await openApp(page, '/arena?tank=duck&version=6');
  await arena(page).getByRole('button', { name: 'Share tank' }).click({ timeout: 60000 });
  await expect(linkBox(page)).toHaveValue(`${origin(page)}/arena?tank=duck&version=6`);
  await panel(page).getByRole('button', { name: 'Back', exact: true }).click();
  await page.goto('/arena?tank=local:L10000002');
  await page.getByRole('button', { name: 'Play' }).click();
  await arena(page).getByRole('button', { name: 'Share tank' }).click({ timeout: 60000 });
  await expect(codeBox(page)).toHaveValue(/^ST2\./);
  await expect(panel(page)).toContainText('changed after it was published');
  expect(errors).toEqual([]);
});
