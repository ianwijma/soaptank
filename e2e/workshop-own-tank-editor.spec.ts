import { expect, test, type Page } from '@playwright/test';
import type { TankDesign } from '../src/game/core/types';
import { defaultAccount, fakeAccountApi, rememberLogin } from './helpers/account-fake';
import { builtInTanks } from './helpers/built-in-tanks';
import { readEditorParts, renameTank, waitForEditorView } from './helpers/journey/editor';
import { API_HOST, fakeCards, fakeWorkshop } from './helpers/workshop-fake';

// "Open in editor" on the page of the player's OWN published tank continues it (decision 214; plan
// workstreams D and G): the working copy opens, the label shows the version, and Publish makes the
// next version, the same as `/editor?tank=<own id>`. On someone else's tank, or logged out, the
// button stays an unlinked, unsaved copy (decision 179; `e2e/workshop-open-in-editor.spec.ts`).
// The workshop is `helpers/workshop-fake.ts` and the account `helpers/account-fake.ts`.
test.describe.configure({ mode: 'parallel' });

const ME = 'acc_fake_1';
const CARDS = fakeCards(40);
// A tank with three versions whose first version is another tank's build.
const other = CARDS.find((card) => card.usableByPlayer && card.version === 1)!;
const three = CARDS.find(
  (card) => card.version === 3 && card.usableByPlayer && card.code !== other.code,
)!;
const MINE = { ...three, publisher: { id: ME, handle: 'ada' }, versionCodes: { 1: other.code } };
const THEIRS = { ...three, versionCodes: { 1: other.code } };
// The player's library holds the working copy of MINE, published (v3) from this device.
const library: TankDesign = {
  ...builtInTanks.avatar_defaults[0],
  id: 'L10000001',
  name: 'Foam Fortress',
  author: 'ada',
};
delete library.sourceCode;
const link = { id: three.id, localId: 'L10000001', version: 3, name: three.name };

const action = (page: Page, id: string) => page.locator(`.wk-action[data-action="${id}"]`);
const header = (page: Page) => page.getByLabel('Editor tools');
const version = (page: Page) => header(page).locator('.editor-version');
const path = (page: Page) => new URL(page.url()).pathname + new URL(page.url()).search;
const storedProfile = (page: Page) =>
  page.evaluate(() => JSON.parse(localStorage.getItem('soaptank.profile.v1')!));

/** The workshop with `cards`, the profile holding the published tank, and a login unless `out`. */
async function setUp(page: Page, cards: unknown[], out = false) {
  const api = await fakeAccountApi(page, {
    account: out ? null : defaultAccount({ handle: 'ada' }),
    published: [1, 2, 3].map((n) => ({ id: three.id, version: n, name: three.name, code: '' })),
  });
  await fakeWorkshop(page, cards as typeof CARDS, 6, api);
  if (!out) await rememberLogin(page);
  await page.addInitScript(
    ([tank, links]) => {
      // Seeded once: a reload in the app must not put the first state back.
      if (localStorage.getItem('soaptank.profile.v1')) return;
      localStorage.setItem(
        'soaptank.profile.v1',
        JSON.stringify({
          version: 1,
          creatorHelpSeen: true,
          tanks: [JSON.parse(tank!)],
          published: JSON.parse(links!),
          achievements: [],
          progression: [],
          nextTankId: 10000100,
          settings: {},
        }),
      );
    },
    [JSON.stringify(library), JSON.stringify([link])],
  );
  return api;
}
async function openTank(page: Page, address: string, loggedIn = true) {
  await page.goto(address);
  await page.getByRole('button', { name: 'Play' }).click();
  await expect(page.getByTestId('workshop-tank')).toBeVisible({ timeout: 60000 });
  // The pill names the account (its handle) once the game knows who is logged in.
  if (loggedIn) await expect(page.locator('.account-pill')).toHaveText('ada');
}
async function openInEditor(page: Page) {
  await action(page, 'edit').click();
  await expect(page.locator('.editor-screen')).toBeVisible({ timeout: 60000 });
  await waitForEditorView(page);
}

test('on the player’s own tank it opens the working copy, v3, and Publish makes v4, not a second tank', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const api = await setUp(page, [MINE]);
  await openTank(page, `/workshop/tank/${three.id}`);
  await openInEditor(page);
  // The library tank, the version, and the address of the own tank (as `/editor?tank=<id>`).
  await expect(header(page).locator('.editor-rename')).toHaveText('Foam Fortress');
  await expect(version(page)).toHaveText('v3');
  expect(path(page)).toBe(`/editor?tank=${three.id}`);
  expect((await storedProfile(page)).tanks).toHaveLength(1);

  await page.getByTestId('editor-publish').click();
  const dialog = page.getByRole('dialog', { name: 'Publish', exact: true });
  await expect(dialog).toContainText('New version of');
  await expect(dialog).toContainText('This will be v4');
  await dialog.getByRole('button', { name: 'Next' }).click();
  await dialog.getByRole('button', { name: 'Publish version' }).click();
  await expect(page).toHaveURL(new RegExp(`/workshop/tank/${three.id}$`));
  expect(api.bodies['POST /me/tanks'] ?? []).toHaveLength(0);
  expect(api.bodies[`POST /me/tanks/${three.id}/versions`] ?? []).toHaveLength(1);
  const profile = await storedProfile(page);
  expect(profile.published).toHaveLength(1);
  expect(profile.published[0]).toMatchObject({ id: three.id, version: 4 });
  expect(errors).toEqual([]);
});

test('Back returns to the tank page, and a Save moves the link to the saved tank, as for the address', async ({
  page,
}) => {
  await setUp(page, [MINE]);
  const address = `/workshop/tank/${three.id}`;
  await openTank(page, address);
  await openInEditor(page);
  // The editor's own Back is named for the place it returns to, and the browser's does the same.
  await header(page).getByRole('button', { name: 'Workshop', exact: true }).click();
  await expect(page.locator('.editor-screen')).toHaveCount(0);
  await expect(page.getByTestId('workshop-tank')).toBeVisible();
  expect(path(page)).toBe(address);
  await openInEditor(page);
  await page.goBack();
  await expect(page.locator('.editor-screen')).toHaveCount(0);
  expect(path(page)).toBe(address);

  // Save writes a new library tank and the link follows it; the label stays the published version.
  await openInEditor(page);
  await header(page).locator('.editor-rename').click();
  await header(page).getByRole('textbox', { name: 'Tank name' }).fill('Foam Fortress 2');
  await page.keyboard.press('Enter');
  await header(page).getByRole('button', { name: /^Save/ }).click();
  await expect(header(page).getByRole('button', { name: 'Saved', exact: true })).toBeVisible();
  const profile = await storedProfile(page);
  expect(profile.published).toHaveLength(1);
  expect(profile.published[0]).toMatchObject({ id: three.id, version: 3 });
  expect(profile.published[0].localId).not.toBe('L10000001');
  expect(profile.tanks.find((t: TankDesign) => t.id === profile.published[0].localId)?.name).toBe(
    'Foam Fortress 2',
  );
  await expect(version(page)).toHaveText('v3');
});

test('a reload of the editor opens the same working copy, still v3', async ({ page }) => {
  await setUp(page, [MINE]);
  await openTank(page, `/workshop/tank/${three.id}`);
  await openInEditor(page);
  const parts = await readEditorParts(page);
  await page.reload();
  await page.getByRole('button', { name: 'Play' }).click();
  await expect(page.locator('.editor-screen')).toBeVisible({ timeout: 60000 });
  await waitForEditorView(page);
  await expect(header(page).locator('.editor-rename')).toHaveText('Foam Fortress');
  await expect(version(page)).toHaveText('v3');
  expect(await readEditorParts(page)).toEqual(parts);
  expect(path(page)).toBe(`/editor?tank=${three.id}`);
});

// The plan: "A reload returns to the same tank." The unsaved work of the click is kept as a draft of
// the tank the address names, so the button and the address must open the same design (and so the
// same draft id), for the newest version and for an older one.
for (const [label, address, expected] of [
  ['the newest version', `/workshop/tank/${three.id}`, `/editor?tank=${three.id}`],
  [
    'an older version',
    `/workshop/tank/${three.id}/version/1`,
    `/editor?tank=${three.id}&version=1`,
  ],
] as const)
  test(`unsaved work on the own tank opened from its page (${label}) is still there after a reload`, async ({
    page,
  }) => {
    await setUp(page, [MINE]);
    await openTank(page, address);
    await openInEditor(page);
    expect(path(page)).toBe(expected);
    await renameTank(page, 'Unsaved Rename');
    await expect(header(page).locator('.editor-rename')).toHaveText('Unsaved Rename');
    await page.reload();
    await page.getByRole('button', { name: 'Play' }).click();
    await expect(page.locator('.editor-screen')).toBeVisible({ timeout: 60000 });
    await waitForEditorView(page);
    expect(path(page)).toBe(expected);
    // The work, not the tank as it was opened, and still the published tank's next version.
    await expect(header(page).locator('.editor-rename')).toHaveText('Unsaved Rename');
    await expect(version(page)).toHaveText('v3');
    // Nothing was saved by the reload.
    expect((await storedProfile(page)).tanks).toHaveLength(1);
  });

test('with an older version on the page the next version starts from that build, still linked', async ({
  page,
}) => {
  await setUp(page, [MINE]);
  await openTank(page, `/workshop/tank/${three.id}/version/1`);
  await openInEditor(page);
  // Version 1 is another tank's build, not the library tank's; the link is the published tank's.
  expect(path(page)).toBe(`/editor?tank=${three.id}&version=1`);
  await expect(version(page)).toHaveText('v3');
  const older = await readEditorParts(page);
  expect(older.length).toBeGreaterThan(0);
  await page.getByTestId('editor-publish').click();
  await expect(page.getByRole('dialog', { name: 'Publish', exact: true })).toContainText(
    'This will be v4',
  );
});

test('an older version opens from the page even when the workshop cannot be reached any more', async ({
  page,
}) => {
  await setUp(page, [MINE]);
  await openTank(page, `/workshop/tank/${three.id}/version/1`);
  // The page holds the version it shows; the click must not ask the workshop for it again.
  await page.route(API_HOST, (route) => route.abort());
  await openInEditor(page);
  expect(path(page)).toBe(`/editor?tank=${three.id}&version=1`);
  await expect(version(page)).toHaveText('v3');
  expect((await readEditorParts(page)).length).toBeGreaterThan(0);
  // Not the blank tank an unreachable workshop would open.
  await expect(header(page).locator('.editor-rename')).not.toHaveText(/^New /);
});

test('while the account is still being checked the button waits instead of copying the own tank', async ({
  page,
}) => {
  await setUp(page, [MINE]);
  let release!: () => void;
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route(API_HOST, async (route) => {
    if (route.request().url().endsWith('/me/account')) await held;
    await route.fallback();
  });
  await page.goto(`/workshop/tank/${three.id}`);
  await page.getByRole('button', { name: 'Play' }).click();
  await expect(page.getByTestId('workshop-tank')).toBeVisible({ timeout: 60000 });
  await action(page, 'edit').click();
  await expect(page.getByText('Checking your account')).toBeVisible();
  await expect(page.locator('.editor-screen')).toHaveCount(0);
  release();
  await expect(page.locator('.account-pill')).toHaveText('ada');
  await openInEditor(page);
  expect(path(page)).toBe(`/editor?tank=${three.id}`);
  await expect(version(page)).toHaveText('v3');
});

test('on another player’s tank, logged in, it stays an unlinked, unsaved copy', async ({
  page,
}) => {
  await setUp(page, [THEIRS]);
  await openTank(page, `/workshop/tank/${three.id}`);
  await openInEditor(page);
  await expect(header(page).locator('.editor-rename')).toHaveText(three.name);
  await expect(version(page)).toHaveText('Not published');
  // Not the own tank's address, and nothing joined the library.
  expect(path(page)).not.toBe(`/editor?tank=${three.id}`);
  expect((await storedProfile(page)).tanks).toHaveLength(1);
  await page.getByTestId('editor-publish').click();
  const dialog = page.getByRole('dialog', { name: 'Publish', exact: true });
  await expect(dialog).toBeVisible();
  await expect(dialog).not.toContainText('New version of');
});

test('logged out, the own tank’s page gives an unlinked, unsaved copy too', async ({ page }) => {
  await setUp(page, [MINE], true);
  await openTank(page, `/workshop/tank/${three.id}`, false);
  await openInEditor(page);
  await expect(version(page)).toHaveText('Not published');
  expect(path(page)).not.toBe(`/editor?tank=${three.id}`);
  expect((await storedProfile(page)).published).toEqual([link]);
});
