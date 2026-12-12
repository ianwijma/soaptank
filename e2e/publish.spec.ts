import { expect, test, type Page } from '@playwright/test';
import type { TankDesign } from '../src/game/core/types';
import { marksOfCode, partsIdentityOf } from './helpers/tank-code';
import { fakeAccountApi, defaultAccount, rememberLogin } from './helpers/account-fake';
import { builtInTanks } from './helpers/built-in-tanks';
import { waitForMainMenu } from './helpers/main-menu';
import { loadTankFromLibrary, openEditor, openMyTanks, placePart } from './helpers/journey/editor';

// Workstream G, G3: Publish in the editor, in three steps. A fake API stands in for the server
// (`helpers/account-fake.ts`), answering and refusing as `server/src/routes/publish.ts` does.
test.describe.configure({ mode: 'parallel' });

const starter: TankDesign = builtInTanks.avatar_defaults[0];
const mine: TankDesign = { ...starter, id: 'L10000001', name: 'Foam Fortress', author: 'Me' };
delete mine.sourceCode;

interface Seed {
  published?: { id: string; localId: string; version: number; name?: string }[];
}
async function openMineInEditor(page: Page, seed: Seed = {}) {
  await page.addInitScript(
    ([tank, published]) => {
      localStorage.setItem(
        'soaptank.profile.v1',
        JSON.stringify({
          version: 1,
          creatorHelpSeen: true,
          tanks: [JSON.parse(tank!)],
          published: JSON.parse(published!),
          achievements: [],
          progression: [],
          nextTankId: 10000100,
          settings: {},
        }),
      );
    },
    [JSON.stringify(mine), JSON.stringify(seed.published ?? [])],
  );
  await page.goto('/');
  await page.getByRole('button', { name: 'Play' }).click();
  await waitForMainMenu(page);
  await openMyTanks(page);
  await loadTankFromLibrary(page, 'Foam Fortress');
}
const publishButton = (page: Page) => page.getByTestId('editor-publish');
const dialog = (page: Page) => page.getByRole('dialog', { name: 'Publish', exact: true });
const next = (page: Page) => dialog(page).getByRole('button', { name: 'Next' });
const steps = (page: Page) =>
  dialog(page).getByRole('list', { name: 'Steps' }).getByRole('listitem');
const storedProfile = (page: Page) =>
  page.evaluate(() => JSON.parse(localStorage.getItem('soaptank.profile.v1')!));

test('a first publish: handle, details with the card, confirm, then the tank page', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const api = await fakeAccountApi(page, { account: defaultAccount() });
  await rememberLogin(page);
  await openMineInEditor(page);
  await publishButton(page).click();
  await expect(dialog(page)).toBeVisible();
  // Three steps, the handle first because this account has none.
  await expect(steps(page)).toHaveText([/Handle/, /Details/, /Confirm/]);
  await expect(next(page)).toBeDisabled();
  await dialog(page).getByRole('textbox', { name: 'Your public handle' }).fill('foam wright');
  await next(page).click();

  // Details: the name offered is the library name; the card shows it as the workshop will.
  const name = dialog(page).getByRole('textbox', { name: 'Tank name' });
  await expect(name).toHaveValue('Foam Fortress');
  await expect(dialog(page).getByTestId('publish-card')).toContainText('Foam Fortress');
  await expect(dialog(page).getByTestId('publish-card')).toContainText('foam wright');
  await dialog(page).getByRole('textbox', { name: 'Change note' }).fill('The first one');
  // The roles start as the editor's boxes show them: a player's tank is usable by the player.
  await expect(
    dialog(page).getByRole('checkbox', { name: 'Usable as an enemy' }),
  ).not.toBeChecked();
  await expect(dialog(page).getByRole('checkbox', { name: 'Usable by the player' })).toBeChecked();
  await dialog(page).getByRole('checkbox', { name: 'Usable as an enemy' }).check();
  await next(page).click();

  // Confirm: the terms statement, no "I understand" tick.
  await expect(dialog(page).getByTestId('publish-terms')).toContainText(
    'You can hide a published tank, unless you are banned.',
  );
  await expect(dialog(page).getByTestId('publish-terms')).not.toContainText('Placeholder');
  await expect(dialog(page).getByRole('checkbox')).toHaveCount(0);
  await dialog(page).getByRole('button', { name: 'Publish', exact: true }).click();

  await expect(page).toHaveURL(/\/workshop\/tank\/pub-1/);
  const sent = (api.bodies['POST /me/tanks'] ?? []) as Record<string, string>[];
  expect(sent).toHaveLength(1);
  expect(sent[0]).toMatchObject({
    name: 'Foam Fortress',
    changeNote: 'The first one',
    handle: 'foam wright',
    termsVersion: '1',
  });
  expect(marksOfCode(sent[0]!.code)).toEqual({ enemy: true, player: true });
  // The library tank that was published is linked to the workshop's.
  const profile = await storedProfile(page);
  expect(profile.published).toHaveLength(1);
  expect(profile.published[0]).toMatchObject({ id: 'pub-1', version: 1 });
  expect(profile.tanks.some((t: TankDesign) => t.id === profile.published[0].localId)).toBe(true);
  // The link keeps the identity of the parts that went out, so Share can tell a change made since.
  expect(profile.published[0].identity).toBe(
    partsIdentityOf(
      profile.tanks.find((t: TankDesign) => t.id === profile.published[0].localId).parts,
    ),
  );
  // And the roles of that library tank, so Share can tell a change of only the role boxes since
  // (decision 177). The dialog ticked "as an enemy" after the tank was saved: that is not on the
  // library tank, which is the one published, so it is no change of it.
  expect(profile.published[0].roles).toBe('player');
  // So Share in My tanks gives the workshop link of the tank just published, not its code (the
  // tank it was saved from is not published: its code). In the app, not by a reload, which would
  // seed the profile again.
  await page.getByTestId('workshop-screen').locator('.wk-top > button').first().click();
  await waitForMainMenu(page);
  await openMyTanks(page);
  const cards = page.getByTestId('workshop-card').filter({ hasText: 'Foam Fortress' });
  const share = page.getByRole('dialog', { name: 'Share tank', exact: true });
  const gave: string[] = [];
  for (let at = 0; at < (await cards.count()); at += 1) {
    await cards.nth(at).getByRole('button', { name: 'Share', exact: true }).click();
    gave.push(await share.getByRole('textbox').inputValue());
    await share.getByRole('button', { name: 'Back', exact: true }).click();
  }
  expect(gave.length).toBeGreaterThan(0);
  expect(gave.filter((text) => /\/workshop\/tank\/pub-1$/.test(text))).toHaveLength(1);
  expect(gave.filter((text) => text.startsWith('ST2.'))).toHaveLength(gave.length - 1);
  expect(errors).toEqual([]);
});

test('the role boxes: at least one stays ticked, and the code carries the choice', async ({
  page,
}) => {
  const api = await fakeAccountApi(page, { account: defaultAccount({ handle: 'ann' }) });
  await rememberLogin(page);
  await openMineInEditor(page);
  await publishButton(page).click();
  // An account with a handle has no handle step.
  await expect(steps(page)).toHaveText([/Details/, /Confirm/]);
  await dialog(page).getByRole('checkbox', { name: 'Usable as an enemy' }).check();
  await dialog(page).getByRole('checkbox', { name: 'Usable by the player' }).uncheck();
  await dialog(page).getByRole('checkbox', { name: 'Usable as an enemy' }).uncheck();
  await expect(next(page)).toBeDisabled();
  await expect(dialog(page)).toContainText('Choose who can use this tank');
  await dialog(page).getByRole('checkbox', { name: 'Usable as an enemy' }).check();
  await next(page).click();
  await dialog(page).getByRole('button', { name: 'Publish', exact: true }).click();
  await expect(page).toHaveURL(/\/workshop\/tank\/pub-1/);
  const sent = (api.bodies['POST /me/tanks'] ?? []) as { code: string; handle?: string }[];
  expect(marksOfCode(sent[0]!.code)).toEqual({ enemy: true, player: false });
  expect(sent[0]!.handle).toBeUndefined();
});

const editorRoles = (page: Page) => page.getByTestId('editor-roles');

test('the roles set in the editor show in Publish, and a change there is written back', async ({
  page,
}) => {
  const api = await fakeAccountApi(page, { account: defaultAccount({ handle: 'ann' }) });
  await rememberLogin(page);
  await openMineInEditor(page);
  // The editor's boxes: a tank with no marks yet starts from its one role (a player's tank).
  await expect(editorRoles(page).getByRole('checkbox', { name: 'by the player' })).toBeChecked();
  await expect(editorRoles(page).getByRole('checkbox', { name: 'as an enemy' })).not.toBeChecked();
  await editorRoles(page).getByRole('checkbox', { name: 'as an enemy' }).check();
  await editorRoles(page).getByRole('checkbox', { name: 'by the player' }).uncheck();
  await publishButton(page).click();
  // Publish starts from what the editor holds.
  const enemy = dialog(page).getByRole('checkbox', { name: 'Usable as an enemy' });
  const player = dialog(page).getByRole('checkbox', { name: 'Usable by the player' });
  await expect(enemy).toBeChecked();
  await expect(player).not.toBeChecked();
  // A change in the dialog is the same value: the editor's box follows when the dialog closes.
  await player.check();
  await enemy.uncheck();
  await next(page).click();
  await dialog(page).getByRole('button', { name: 'Publish', exact: true }).click();
  await expect(page).toHaveURL(/\/workshop\/tank\/pub-1/);
  const sent = (api.bodies['POST /me/tanks'] ?? []) as { code: string }[];
  expect(marksOfCode(sent[0]!.code)).toEqual({ enemy: false, player: true });
});

test('closing Publish after a change leaves the editor with the same roles', async ({ page }) => {
  await fakeAccountApi(page, { account: defaultAccount({ handle: 'ann' }) });
  await rememberLogin(page);
  await openMineInEditor(page);
  await publishButton(page).click();
  // Publish starts from what the boxes show (a player's tank), and the editor's follow a change.
  await expect(
    dialog(page).getByRole('checkbox', { name: 'Usable as an enemy' }),
  ).not.toBeChecked();
  await dialog(page).getByRole('checkbox', { name: 'Usable as an enemy' }).check();
  await page.keyboard.press('Escape');
  await expect(dialog(page)).toHaveCount(0);
  await expect(editorRoles(page).getByRole('checkbox', { name: 'as an enemy' })).toBeChecked();
  await expect(editorRoles(page).getByRole('checkbox', { name: 'by the player' })).toBeChecked();
});

test('a tank never ticked publishes with the role the boxes showed, not both', async ({ page }) => {
  const api = await fakeAccountApi(page, { account: defaultAccount({ handle: 'ann' }) });
  await rememberLogin(page);
  await openMineInEditor(page);
  await publishButton(page).click();
  await next(page).click();
  await dialog(page).getByRole('button', { name: 'Publish', exact: true }).click();
  await expect(page).toHaveURL(/\/workshop\/tank\/pub-1/);
  const sent = (api.bodies['POST /me/tanks'] ?? []) as { code: string }[];
  expect(marksOfCode(sent[0]!.code)).toEqual({ enemy: false, player: true });
});

test('a brand-new tank starts with both roles, and Publish shows the roles saved (decision 169)', async ({
  page,
}) => {
  const api = await fakeAccountApi(page, { account: defaultAccount({ handle: 'ann' }) });
  await rememberLogin(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Play' }).click();
  await waitForMainMenu(page);
  await openEditor(page);
  await placePart(page, 'Small Bubble');
  // Both boxes ticked: the tank needs a weapon, as a tank the player uses always did.
  await page
    .getByRole('group', { name: 'Part categories' })
    .getByRole('button', { name: 'Primary', exact: true })
    .click();
  await placePart(page, 'Basic Cannon');
  await expect(editorRoles(page).getByRole('checkbox', { name: 'as an enemy' })).toBeChecked();
  await expect(editorRoles(page).getByRole('checkbox', { name: 'by the player' })).toBeChecked();
  await publishButton(page).click();
  // Publish starts from the roles the Save step holds: both.
  await expect(dialog(page).getByRole('checkbox', { name: 'Usable as an enemy' })).toBeChecked();
  await expect(dialog(page).getByRole('checkbox', { name: 'Usable by the player' })).toBeChecked();
  await next(page).click();
  await dialog(page).getByRole('button', { name: 'Publish', exact: true }).click();
  await expect(page).toHaveURL(/\/workshop\/tank\/pub-1/);
  const sent = (api.bodies['POST /me/tanks'] ?? []) as { code: string }[];
  expect(marksOfCode(sent[0]!.code)).toEqual({ enemy: true, player: true });
});

test('a name the server refuses is shown in its words, on the spot, and can be changed', async ({
  page,
}) => {
  const api = await fakeAccountApi(page, {
    account: defaultAccount({ handle: 'ann' }),
    publishRefusal: {
      status: 400,
      body: { error: 'name_refused', message: 'This name is not allowed.', field: 'name' },
    },
  });
  await rememberLogin(page);
  await openMineInEditor(page);
  await publishButton(page).click();
  await next(page).click();
  await dialog(page).getByRole('button', { name: 'Publish', exact: true }).click();
  await expect(dialog(page).getByTestId('publish-error')).toHaveText('This name is not allowed.');
  // Back on Details, where the name is.
  await expect(dialog(page).getByRole('textbox', { name: 'Tank name' })).toBeVisible();
  api.publishRefusal = null;
  await dialog(page).getByRole('textbox', { name: 'Tank name' }).fill('Soapy');
  await next(page).click();
  await dialog(page).getByRole('button', { name: 'Publish', exact: true }).click();
  await expect(page).toHaveURL(/\/workshop\/tank\/pub-1/);
  expect(api.published[0]).toMatchObject({ name: 'Soapy' });
});

test('a handle that is taken sends the player back to the handle step', async ({ page }) => {
  await fakeAccountApi(page, {
    account: defaultAccount(),
    publishRefusal: {
      status: 409,
      body: { error: 'handle_taken', message: 'Someone else has this handle.', field: 'handle' },
    },
  });
  await rememberLogin(page);
  await openMineInEditor(page);
  await publishButton(page).click();
  await dialog(page).getByRole('textbox', { name: 'Your public handle' }).fill('ann');
  await next(page).click();
  await next(page).click();
  await dialog(page).getByRole('button', { name: 'Publish', exact: true }).click();
  await expect(dialog(page).getByTestId('publish-error')).toHaveText(
    'Someone else has this handle.',
  );
  await expect(dialog(page).getByRole('textbox', { name: 'Your public handle' })).toBeVisible();
});

test('the daily cap gives a clear message and publishes nothing', async ({ page }) => {
  await fakeAccountApi(page, {
    account: defaultAccount({ handle: 'ann' }),
    publishRefusal: {
      status: 429,
      headers: { 'retry-after': '3600' },
      body: {
        error: 'daily_cap',
        message: 'You have published as much as is allowed today. Try again tomorrow (UTC).',
        retryAfterSeconds: 3600,
      },
    },
  });
  await rememberLogin(page);
  await openMineInEditor(page);
  await publishButton(page).click();
  await next(page).click();
  await dialog(page).getByRole('button', { name: 'Publish', exact: true }).click();
  await expect(dialog(page).getByTestId('publish-error')).toContainText('allowed today');
  expect((await storedProfile(page)).published).toEqual([]);
});

test('not logged in: a login to publish, nothing sent', async ({ page }) => {
  const api = await fakeAccountApi(page);
  await openMineInEditor(page);
  await publishButton(page).click();
  await expect(dialog(page)).toContainText('Log in with Discord to publish this tank');
  expect(api.requests).toEqual([]);
  await dialog(page).getByRole('button', { name: 'Not now' }).click();
  await expect(dialog(page)).toHaveCount(0);
});

test('a banned account is told why publishing is off, with the appeal link', async ({ page }) => {
  const api = await fakeAccountApi(page, {
    account: defaultAccount({
      handle: 'ann',
      banned: true,
      appealUrl: 'https://discord.gg/soaptank',
    }),
  });
  await rememberLogin(page);
  await openMineInEditor(page);
  await publishButton(page).click();
  await expect(page.getByTestId('publish-banned')).toContainText('Publishing is switched off');
  await expect(page.getByRole('link', { name: 'Appeal on Discord' })).toHaveAttribute(
    'href',
    'https://discord.gg/soaptank',
  );
  expect(api.requests.filter((r) => r.startsWith('POST /me/tanks'))).toEqual([]);
});

test('the workshop cannot be reached: a plain message, and the editor stays', async ({ page }) => {
  const api = await fakeAccountApi(page, { account: defaultAccount({ handle: 'ann' }) });
  await rememberLogin(page);
  await openMineInEditor(page);
  await publishButton(page).click();
  await next(page).click();
  api.down = true;
  await dialog(page).getByRole('button', { name: 'Publish', exact: true }).click();
  await expect(dialog(page).getByTestId('publish-error')).toContainText('cannot be reached');
  await dialog(page).getByRole('button', { name: 'Back' }).click();
  await dialog(page).getByRole('button', { name: 'Cancel' }).click();
  await expect(page.locator('.editor-screen')).toBeVisible();
});

test('a new version of an own published tank: no handle, no name, the next number', async ({
  page,
}) => {
  const api = await fakeAccountApi(page, {
    account: defaultAccount({ handle: 'ann' }),
    published: [{ id: 'pub-1', version: 1, name: 'Foam Fortress', code: '' }],
  });
  await rememberLogin(page);
  await openMineInEditor(page, {
    published: [{ id: 'pub-1', localId: 'L10000001', version: 1 }],
  });
  await publishButton(page).click();
  await expect(steps(page)).toHaveText([/Details/, /Confirm/]);
  await expect(dialog(page)).toContainText('New version of');
  await expect(dialog(page).getByRole('textbox', { name: 'Tank name' })).toHaveCount(0);
  await expect(dialog(page)).toContainText('This will be v2');
  await dialog(page).getByRole('textbox', { name: 'Change note' }).fill('Stronger shell');
  await next(page).click();
  await dialog(page).getByRole('button', { name: 'Publish version' }).click();
  await expect(page).toHaveURL(/\/workshop\/tank\/pub-1/);
  const sent = (api.bodies['POST /me/tanks/pub-1/versions'] ?? []) as Record<string, string>[];
  expect(sent).toHaveLength(1);
  expect(sent[0]).toMatchObject({ changeNote: 'Stronger shell', termsVersion: '1' });
  expect(sent[0]).not.toHaveProperty('name');
  expect(sent[0]).not.toHaveProperty('handle');
  const profile = await storedProfile(page);
  expect(profile.published).toHaveLength(1);
  expect(profile.published[0]).toMatchObject({ id: 'pub-1', version: 2 });
});

test('a new version shows the name the tank was published under, not the library name', async ({
  page,
}) => {
  await fakeAccountApi(page, { account: defaultAccount({ handle: 'ann' }) });
  await rememberLogin(page);
  await openMineInEditor(page, {
    published: [{ id: 'pub-1', localId: 'L10000001', version: 1, name: 'Soapy' }],
  });
  await publishButton(page).click();
  await expect(dialog(page)).toContainText('New version of Soapy');
  await expect(dialog(page).getByTestId('publish-card')).toContainText('Soapy');
  await next(page).click();
  await expect(dialog(page)).toContainText('Publishing Soapy as v2');
});

test('escape and the cross do nothing while a publish is on its way, and it is sent once', async ({
  page,
}) => {
  const api = await fakeAccountApi(page, {
    account: defaultAccount({ handle: 'ann' }),
    publishDelay: 1500,
  });
  await rememberLogin(page);
  await openMineInEditor(page);
  await publishButton(page).click();
  await next(page).click();
  await dialog(page).getByRole('button', { name: 'Publish', exact: true }).click();
  await expect(dialog(page).getByRole('button', { name: 'Publishing…' })).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(dialog(page)).toBeVisible();
  // The answer still lands the player on the tank's page, and only one tank went out.
  await expect(page).toHaveURL(/\/workshop\/tank\/pub-1/);
  expect(api.published).toHaveLength(1);
});

test('a handle the account has already is not asked for again, and says to look before retrying', async ({
  page,
}) => {
  await fakeAccountApi(page, {
    account: defaultAccount(),
    publishRefusal: {
      status: 400,
      body: { error: 'handle_already_set', message: 'This account has a handle.', field: 'handle' },
    },
  });
  await rememberLogin(page);
  await openMineInEditor(page);
  await publishButton(page).click();
  await dialog(page).getByRole('textbox', { name: 'Your public handle' }).fill('ann');
  await next(page).click();
  await next(page).click();
  await dialog(page).getByRole('button', { name: 'Publish', exact: true }).click();
  await expect(dialog(page).getByTestId('publish-error')).toContainText('look on your page');
  await expect(steps(page)).toHaveText([/Details/, /Confirm/]);
  await expect(dialog(page).getByRole('textbox', { name: 'Tank name' })).toBeVisible();
});

test('a link that leads nowhere lets the tank go out as a new one', async ({ page }) => {
  const api = await fakeAccountApi(page, {
    account: defaultAccount({ handle: 'ann' }),
    publishRefusal: { status: 404, body: { error: 'not_found', message: 'No such tank.' } },
  });
  await rememberLogin(page);
  await openMineInEditor(page, {
    published: [{ id: 'gone-1', localId: 'L10000001', version: 2, name: 'Soapy' }],
  });
  await publishButton(page).click();
  await next(page).click();
  await dialog(page).getByRole('button', { name: 'Publish version' }).click();
  await expect(dialog(page).getByTestId('publish-error')).toContainText('as a new tank');
  // Now a new tank: it has a name to choose, and the version is 1.
  await expect(dialog(page).getByRole('textbox', { name: 'Tank name' })).toBeVisible();
  api.publishRefusal = null;
  await next(page).click();
  await dialog(page).getByRole('button', { name: 'Publish', exact: true }).click();
  await expect(page).toHaveURL(/\/workshop\/tank\/pub-1/);
  const profile = await storedProfile(page);
  expect(profile.published).toHaveLength(1);
  expect(profile.published[0]).toMatchObject({ id: 'pub-1', version: 1 });
});

test('saving an edit of a published tank moves its link to the new library tank', async ({
  page,
}) => {
  await fakeAccountApi(page, { account: defaultAccount({ handle: 'ann' }) });
  await rememberLogin(page);
  await openMineInEditor(page, {
    published: [{ id: 'pub-1', localId: 'L10000001', version: 3 }],
  });
  await page.getByLabel('Editor tools').locator('.editor-rename').click();
  await page
    .getByLabel('Editor tools')
    .getByRole('textbox', { name: 'Tank name' })
    .fill('Foam Fortress 2');
  await page.keyboard.press('Enter');
  await page.getByLabel('Editor tools').getByRole('button', { name: /^Save/ }).click();
  await expect(
    page.getByLabel('Editor tools').getByRole('button', { name: 'Saved', exact: true }),
  ).toBeVisible();
  const profile = await storedProfile(page);
  const link = profile.published[0];
  expect(link).toMatchObject({ id: 'pub-1', version: 3 });
  const held = profile.tanks.find((t: TankDesign) => t.id === link.localId);
  expect(held?.name).toBe('Foam Fortress 2');
  expect(link.localId).not.toBe('L10000001');
});

test('a game that never logs in has Publish but asks for nothing until it is pressed', async ({
  page,
}) => {
  const api = await fakeAccountApi(page);
  await openMineInEditor(page);
  await expect(publishButton(page)).toBeEnabled();
  await page.waitForTimeout(400);
  expect(api.requests).toEqual([]);
});
