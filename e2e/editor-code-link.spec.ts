import { expect, test, type Page } from '@playwright/test';
import type { TankDesign } from '../src/game/core/types';
import { fakeAccountApi, defaultAccount, rememberLogin } from './helpers/account-fake';
import { builtInTanks } from './helpers/built-in-tanks';
import { openMyTanks } from './helpers/journey/editor';
import { waitForMainMenu } from './helpers/main-menu';
import { encodeFixtureTank, partsIdentityOf } from './helpers/tank-code';

// An editor opened on a tank from a code is never linked to a published tank by that tank's id
// (docs/v2-plan.md, section 4, "Enter tank code" and "Version label"): an old-format code keeps the
// id it was made with, and every player's ids start at the same number, so another player's code
// often carries the id of the player's own published tank. Only a library tank of the player's own
// and `/editor?tank=<own workshop id>` link an editor to a published tank. A fake API stands in for
// the server.
test.describe.configure({ mode: 'parallel' });

const starter: TankDesign = builtInTanks.avatar_defaults[0];
const mine: TankDesign = { ...starter, id: 'L10000001', name: 'Foam Fortress', author: 'Me' };
delete mine.sourceCode;
// Another player's tank, with the id the player's own tank has too.
const other: TankDesign & { sourceCode?: string } = {
  ...builtInTanks.avatar_defaults.find((tank: TankDesign) => tank.id === 'A10000057'),
  id: 'L10000001',
  name: 'Other Builder',
  author: 'Someone',
};
delete other.sourceCode;
const otherCode = encodeFixtureTank(other);
// The player's tank was published as it is now: three versions, the parts and the one role.
const link = {
  id: 'pub-1',
  localId: 'L10000001',
  version: 3,
  name: 'Foam Fortress',
  identity: partsIdentityOf(mine.parts),
  roles: 'player',
};

async function openMenu(page: Page, address = '/') {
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
    [JSON.stringify(mine), JSON.stringify([link])],
  );
  await page.goto(address);
  await page.getByRole('button', { name: 'Play' }).click();
  if (address === '/') await waitForMainMenu(page);
}
const header = (page: Page) => page.getByLabel('Editor tools');
const version = (page: Page) => header(page).locator('.editor-version');
const storedProfile = (page: Page) =>
  page.evaluate(() => JSON.parse(localStorage.getItem('soaptank.profile.v1')!));

/** The other player's code, pasted into My tanks and opened in the editor. */
async function openOtherCodeInEditor(page: Page) {
  await openMenu(page);
  await openMyTanks(page);
  await page.getByRole('button', { name: 'ENTER TANK CODE' }).click();
  const window = page.getByRole('dialog', { name: 'Enter tank code', exact: true });
  await window.getByRole('textbox', { name: 'Tank code' }).fill(otherCode);
  await expect(window.locator('.code-tank')).toContainText('Other Builder');
  await window.getByRole('button', { name: 'OPEN IN EDITOR' }).click();
  await expect(page.locator('.editor-screen')).toBeVisible({ timeout: 60000 });
  await expect(header(page).locator('.editor-rename')).toHaveText('Other Builder');
}

test('another player’s code that carries the id of an own published tank opens as not published; Save and Publish leave the own tank’s link and versions alone', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const api = await fakeAccountApi(page, {
    account: defaultAccount({ handle: 'ann' }),
    published: [
      { id: 'pub-1', version: 1, name: 'Foam Fortress', code: '' },
      { id: 'pub-1', version: 2, name: 'Foam Fortress', code: '' },
      { id: 'pub-1', version: 3, name: 'Foam Fortress', code: '' },
    ],
  });
  await rememberLogin(page);
  await openOtherCodeInEditor(page);

  // Not the player's tank: not published, not "v3, changed".
  await expect(version(page)).toHaveText('Not published');

  // Save writes a new library tank; the own tank and its link stay as they were.
  await header(page).getByRole('button', { name: /^Save/ }).click();
  await expect(header(page).getByRole('button', { name: 'Saved', exact: true })).toBeVisible();
  let profile = await storedProfile(page);
  expect(profile.tanks).toHaveLength(2);
  expect(profile.tanks.find((t: TankDesign) => t.id === 'L10000001').name).toBe('Foam Fortress');
  const saved = profile.tanks.find((t: TankDesign) => t.id !== 'L10000001');
  expect(saved.name).toBe('Other Builder');
  expect(profile.published).toEqual([link]);
  await expect(version(page)).toHaveText('Not published');

  // Publish makes a new workshop tank (a first publish: its own number), never the next version of
  // the player's own.
  await page.getByTestId('editor-publish').click();
  const dialog = page.getByRole('dialog', { name: 'Publish', exact: true });
  await expect(dialog).toBeVisible();
  await expect(dialog).not.toContainText('New version of');
  await expect(dialog.getByRole('textbox', { name: 'Tank name' })).toHaveValue('Other Builder');
  await dialog.getByRole('button', { name: 'Next' }).click();
  await dialog.getByRole('button', { name: 'Publish', exact: true }).click();
  await expect(page).toHaveURL(/\/workshop\/tank\/pub-4/);

  expect(api.bodies['POST /me/tanks'] ?? []).toHaveLength(1);
  expect(api.bodies['POST /me/tanks/pub-1/versions'] ?? []).toHaveLength(0);
  // The own tank keeps its three versions; the new tank has one.
  expect(api.published.filter((tank) => tank.id === 'pub-1').map((tank) => tank.version)).toEqual([
    1, 2, 3,
  ]);
  expect(api.published.filter((tank) => tank.id === 'pub-4')).toHaveLength(1);
  profile = await storedProfile(page);
  expect(profile.published).toHaveLength(2);
  expect(profile.published[0]).toEqual(link);
  expect(profile.published[1]).toMatchObject({ id: 'pub-4', version: 1 });
  expect(profile.published[1].localId).not.toBe('L10000001');
  expect(errors).toEqual([]);
});

// Decision 218: a tank copied to the library from a code gets a fresh library id of its own, so it
// can never be mistaken for the own tank whose id the code carries.
test('COPY TO LIBRARY of a code that carries the id of an own published tank adds a second tank under a fresh id; the own tank is unchanged and still linked', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await fakeAccountApi(page, {
    account: defaultAccount({ handle: 'ann' }),
    published: [
      { id: 'pub-1', version: 1, name: 'Foam Fortress', code: '' },
      { id: 'pub-1', version: 2, name: 'Foam Fortress', code: '' },
      { id: 'pub-1', version: 3, name: 'Foam Fortress', code: '' },
    ],
  });
  await rememberLogin(page);
  await openMenu(page);
  await openMyTanks(page);
  const copyOtherCode = async () => {
    await page.getByRole('button', { name: 'ENTER TANK CODE' }).click();
    const window = page.getByRole('dialog', { name: 'Enter tank code', exact: true });
    await window.getByRole('textbox', { name: 'Tank code' }).fill(otherCode);
    await expect(window.locator('.code-tank')).toContainText('Other Builder');
    await window.getByRole('button', { name: 'COPY TO LIBRARY' }).click();
    await expect(window).toBeHidden();
  };
  await copyOtherCode();

  let profile = await storedProfile(page);
  expect(profile.tanks).toHaveLength(2);
  // The own tank: the same id, the same tank, and its link.
  expect(profile.tanks[0]).toEqual(mine);
  expect(profile.published).toEqual([link]);
  // The copy: its own id, the counter's, never the one the code carried.
  const copy = profile.tanks[1];
  expect(copy.name).toBe('Other Builder');
  expect(copy.id).toBe('L10000100');
  expect(profile.nextTankId).toBe(10000101);

  // The same code again is the tank the library already holds: no third tank.
  await copyOtherCode();
  expect((await storedProfile(page)).tanks).toHaveLength(2);

  // Each opens as itself: the copy is not published, the own tank is v3.
  const edit = (name: string) =>
    page
      .getByTestId('workshop-card')
      .filter({ hasText: name })
      .getByRole('button', { name: 'Edit', exact: true })
      .first();
  await edit('Other Builder').click();
  await expect(page.locator('.editor-screen')).toBeVisible({ timeout: 60000 });
  await expect(version(page)).toHaveText('Not published');
  await page.goto('/');
  await page.getByRole('button', { name: 'Play' }).click();
  await waitForMainMenu(page);
  await openMyTanks(page);
  await edit('Foam Fortress').click();
  await expect(version(page)).toHaveText('v3');
  profile = await storedProfile(page);
  expect(profile.published).toEqual([link]);
  expect(errors).toEqual([]);
});

test('the address of the player’s own published tank still follows its link: v3, and Publish makes v4, not a second tank (#348)', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const api = await fakeAccountApi(page, {
    account: defaultAccount({ handle: 'ann' }),
    published: [
      { id: 'pub-1', version: 1, name: 'Foam Fortress', code: '' },
      { id: 'pub-1', version: 2, name: 'Foam Fortress', code: '' },
      { id: 'pub-1', version: 3, name: 'Foam Fortress', code: '' },
    ],
  });
  await rememberLogin(page);
  await openMenu(page, '/editor?tank=pub-1');
  await expect(page.locator('.editor-screen')).toBeVisible({ timeout: 60000 });
  await expect(header(page).locator('.editor-rename')).toHaveText('Foam Fortress');
  await expect(version(page)).toHaveText('v3');

  await page.getByTestId('editor-publish').click();
  const dialog = page.getByRole('dialog', { name: 'Publish', exact: true });
  await expect(dialog).toContainText('New version of');
  await expect(dialog).toContainText('This will be v4');
  await dialog.getByRole('button', { name: 'Next' }).click();
  await dialog.getByRole('button', { name: 'Publish version' }).click();
  await expect(page).toHaveURL(/\/workshop\/tank\/pub-1/);
  expect(api.bodies['POST /me/tanks'] ?? []).toHaveLength(0);
  expect(api.bodies['POST /me/tanks/pub-1/versions'] ?? []).toHaveLength(1);
  expect((await storedProfile(page)).published).toHaveLength(1);
  expect(errors).toEqual([]);
});

test('the same code opened in the editor from the arena is not published either, and the own tank still is', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await fakeAccountApi(page, { account: defaultAccount({ handle: 'ann' }) });
  await rememberLogin(page);
  await openMenu(page);
  await page.getByRole('button', { name: 'Test arena', exact: true }).click();
  const arena = page.getByRole('region', { name: 'Test arena' });
  await arena.getByRole('button', { name: 'Enter tank code' }).click({ timeout: 30000 });
  const window = page.getByRole('dialog', { name: 'Enter tank code', exact: true });
  await window.getByRole('textbox', { name: 'Tank code' }).fill(otherCode);
  await window.getByRole('button', { name: 'OPEN IN EDITOR' }).click();
  await expect(page.locator('.editor-screen')).toBeVisible({ timeout: 60000 });
  await expect(version(page)).toHaveText('Not published');
  // Never "v3, changed": the code's tank is not the player's published one.
  await expect(version(page)).not.toContainText('v3');

  // The player's own tank, opened from My tanks, is v3 as it was.
  await page.goto('/');
  await page.getByRole('button', { name: 'Play' }).click();
  await waitForMainMenu(page);
  await openMyTanks(page);
  await page
    .getByTestId('workshop-card')
    .filter({ hasText: 'Foam Fortress' })
    .getByRole('button', { name: 'Edit', exact: true })
    .first()
    .click();
  await expect(version(page)).toHaveText('v3');
  expect(errors).toEqual([]);
});
