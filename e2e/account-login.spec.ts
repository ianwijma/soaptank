import { expect, test, type Page } from '@playwright/test';
import { fakeAccountApi, rememberLogin, defaultAccount } from './helpers/account-fake';
import { waitForMainMenu } from './helpers/main-menu';
import { openSettings } from './helpers/journey/settings';
import { openEditor, placePart, saveTank } from './helpers/journey/editor';

// Workstream G, G18: login from the client. A fake API stands in for the real one and a fake login
// for Discord (`helpers/account-fake.ts`): the start address sends the browser straight back with
// the display name in the fragment, as the real server does.
test.describe.configure({ mode: 'parallel' });

async function toMenu(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Play' }).click();
  await waitForMainMenu(page);
}
const pill = (page: Page) => page.locator('.account-pill');
const dialog = (page: Page) => page.getByRole('dialog', { name: 'Account', exact: true });

test('a game that never logged in shows "Log in" and calls the API for nothing', async ({
  page,
}) => {
  const api = await fakeAccountApi(page);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await toMenu(page);
  await expect(pill(page)).toHaveText('Log in');
  await page.waitForTimeout(500);
  expect(api.requests).toEqual([]);
  expect(errors).toEqual([]);
});

test('log in from the menu: back at the menu, logged in, the address clean, state kept on reload', async ({
  page,
}) => {
  const api = await fakeAccountApi(page, { discordName: 'Ada Lovelace' });
  await toMenu(page);
  await pill(page).click();
  await expect(dialog(page)).toBeVisible();
  await dialog(page).getByRole('button', { name: 'Log in with Discord' }).click();
  // The fake Discord sends the browser back to the game; the game asks who is logged in.
  await page.getByRole('button', { name: 'Play' }).click();
  await waitForMainMenu(page);
  expect(api.returned).toBe('/');
  await expect(pill(page)).toHaveText('Logged in');
  expect(api.requests).toContain('GET /me/account');
  // The name Discord gave is not in the address once the game has read it.
  expect(page.url()).not.toContain('soaptank-login-name');
  // A reload asks again (the device remembers) and is still logged in.
  await page.reload();
  await page.getByRole('button', { name: 'Play' }).click();
  await waitForMainMenu(page);
  await expect(pill(page)).toHaveText('Logged in');
});

test('log out: the session ends on the server, the pill says "Log in" again', async ({ page }) => {
  const api = await fakeAccountApi(page, { account: defaultAccount({ handle: 'ann' }) });
  await rememberLogin(page);
  await toMenu(page);
  await expect(pill(page)).toHaveText('ann');
  await pill(page).click();
  await expect(dialog(page).getByTestId('account-name')).toContainText('ann');
  await dialog(page).getByRole('button', { name: 'Log out' }).click();
  // The dialog turns into the logged-out one; closing it shows the pill.
  await expect(dialog(page).getByRole('button', { name: 'Log in with Discord' })).toBeVisible();
  await dialog(page).getByRole('button', { name: 'Not now' }).click();
  await expect(pill(page)).toHaveText('Log in');
  expect(api.requests).toContain('POST /auth/logout');
  expect(api.account).toBe(null);
});

test('settings has an Account button that opens the same dialog', async ({ page }) => {
  await fakeAccountApi(page, { account: defaultAccount({ handle: 'ann' }) });
  await rememberLogin(page);
  await toMenu(page);
  await openSettings(page);
  await page.getByRole('button', { name: 'Account', exact: true }).click();
  await expect(dialog(page)).toBeVisible();
  await expect(dialog(page).getByTestId('account-name')).toContainText('ann');
  await dialog(page).getByRole('button', { name: 'Done' }).click();
  await expect(dialog(page)).toHaveCount(0);
});

test('a banned account is told why actions are blocked and gets the Discord appeal link', async ({
  page,
}) => {
  await fakeAccountApi(page, {
    account: defaultAccount({
      handle: 'ann',
      banned: true,
      appealUrl: 'https://discord.gg/soaptank',
    }),
  });
  await rememberLogin(page);
  await toMenu(page);
  await pill(page).click();
  const banned = dialog(page).getByTestId('account-banned');
  await expect(banned).toContainText('Publishing and reporting are switched off');
  await expect(banned).toContainText('play, browse');
  await expect(banned.getByRole('link', { name: 'Appeal on Discord' })).toHaveAttribute(
    'href',
    'https://discord.gg/soaptank',
  );
});

test('a banned account whose server sends no appeal link gets the default one', async ({
  page,
}) => {
  await fakeAccountApi(page, {
    account: defaultAccount({ handle: 'ann', banned: true, appealUrl: null }),
  });
  await rememberLogin(page);
  await toMenu(page);
  await pill(page).click();
  await expect(
    dialog(page).getByTestId('account-banned').getByRole('link', { name: 'Appeal on Discord' }),
  ).toHaveAttribute('href', 'https://discord.gg/TVqJdFJNE9');
});

test('a banned account whose server sends another host gets the default link, not that one', async ({
  page,
}) => {
  await fakeAccountApi(page, {
    account: defaultAccount({ handle: 'ann', banned: true, appealUrl: 'https://evil.example/x' }),
  });
  await rememberLogin(page);
  await toMenu(page);
  await pill(page).click();
  await expect(
    dialog(page).getByTestId('account-banned').getByRole('link', { name: 'Appeal on Discord' }),
  ).toHaveAttribute('href', 'https://discord.gg/TVqJdFJNE9');
});

test('Tab stays in the dialog, also past a link: the last link wraps to the first control', async ({
  page,
}) => {
  await fakeAccountApi(page, {
    account: defaultAccount({ handle: 'ann', banned: true, appealUrl: 'https://discord.gg/x' }),
  });
  await rememberLogin(page);
  await toMenu(page);
  await pill(page).click();
  const box = dialog(page);
  await expect(box.getByRole('link', { name: 'Appeal on Discord' })).toBeVisible();
  // Tab goes through the name field (its Save button is off while nothing changed) and the link
  // on its way, and Done wraps to the cross.
  await box.getByRole('button', { name: 'Close' }).focus();
  await page.keyboard.press('Tab');
  await expect(box.getByRole('textbox', { name: 'Your name' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(box.getByRole('button', { name: 'Save name' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(box.getByRole('link', { name: 'Appeal on Discord' })).toBeFocused();
  await box.getByRole('button', { name: 'Done' }).focus();
  await page.keyboard.press('Tab');
  await expect(box.getByRole('button', { name: 'Close' })).toBeFocused();
  // A link that is the last control of the dialog is part of the cycle (it was not counted).
  await box.evaluate((node) => {
    const tail = document.createElement('a');
    tail.href = '#tail';
    tail.textContent = 'Tail link';
    node.append(tail);
  });
  await box.getByRole('link', { name: 'Tail link' }).focus();
  await page.keyboard.press('Tab');
  await expect(box.getByRole('button', { name: 'Close' })).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(box.getByRole('link', { name: 'Tail link' })).toBeFocused();
});

test('an API that cannot be reached leaves the game as it was, and Try again works later', async ({
  page,
}) => {
  const api = await fakeAccountApi(page, {
    account: defaultAccount({ handle: 'ann' }),
    down: true,
  });
  await rememberLogin(page);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await toMenu(page);
  // Never "Log in" to a player who is logged in on this device and may only be offline.
  await expect(pill(page)).toHaveText('Account');
  await pill(page).click();
  await expect(dialog(page)).toContainText('cannot be reached');
  api.down = false;
  await dialog(page).getByRole('button', { name: 'Try again' }).click();
  await expect(dialog(page).getByTestId('account-name')).toContainText('ann');
  expect(errors).toEqual([]);
});

test('a hand-written login fragment on a fresh page is ignored and removed from the address', async ({
  page,
}) => {
  const api = await fakeAccountApi(page);
  await page.goto('/#soaptank-login-name=Mallory');
  await page.getByRole('button', { name: 'Play' }).click();
  await waitForMainMenu(page);
  await expect.poll(() => new URL(page.url()).hash).toBe('');
  expect(api.requests).toEqual([]);
});

// G17, the client half: "Delete my account" (a soft delete, decisions 73, 74, 81) and "Log out".
test('delete my account asks first, then deletes: logged out, the device forgets the login', async ({
  page,
}) => {
  const api = await fakeAccountApi(page, { account: defaultAccount({ handle: 'ann' }) });
  await rememberLogin(page);
  await toMenu(page);
  await pill(page).click();
  await dialog(page).getByRole('button', { name: 'Delete my account', exact: true }).click();
  // Nothing has been sent: the dialog says what happens and asks again, with the focus on the ask.
  await expect(dialog(page)).toContainText('deleted user');
  await expect(dialog(page).getByRole('group', { name: 'Delete your account?' })).toBeFocused();
  expect(api.requests).not.toContain('POST /me/delete-account');
  // "Keep my account" goes back, with no request, and the focus returns to the button.
  await dialog(page).getByRole('button', { name: 'Keep my account' }).click();
  await expect(dialog(page).getByRole('button', { name: 'Log out' })).toBeVisible();
  await expect(
    dialog(page).getByRole('button', { name: 'Delete my account', exact: true }),
  ).toBeFocused();
  expect(api.requests).not.toContain('POST /me/delete-account');
  await dialog(page).getByRole('button', { name: 'Delete my account', exact: true }).click();
  await dialog(page).getByTestId('confirm-delete-account').click();
  await expect(dialog(page).getByTestId('account-deleted')).toContainText(
    'Your account is deleted',
  );
  expect(api.requests).toContain('POST /me/delete-account');
  expect(api.account).toBe(null);
  await expect(dialog(page).getByRole('button', { name: 'Log in with Discord' })).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('soaptank.account.v1'))).toBeNull();
  await dialog(page).getByRole('button', { name: 'Not now' }).click();
  await expect(pill(page)).toHaveText('Log in');
  // The tanks on this device are untouched: the game plays on.
  await expect(page.getByRole('button', { name: 'My tanks', exact: true })).toBeVisible();
});

test('delete my account that cannot be done says so and stays logged in', async ({ page }) => {
  const api = await fakeAccountApi(page, { account: defaultAccount({ handle: 'ann' }) });
  await rememberLogin(page);
  await toMenu(page);
  await pill(page).click();
  await dialog(page).getByRole('button', { name: 'Delete my account', exact: true }).click();
  api.down = true;
  await dialog(page).getByTestId('confirm-delete-account').click();
  await expect(dialog(page).getByRole('alert').filter({ hasText: 'not deleted' })).toBeVisible();
  await expect(dialog(page).getByTestId('account-name')).toContainText('ann');
  // Still logged in on this device, and a second try works once the workshop is back.
  expect(await page.evaluate(() => localStorage.getItem('soaptank.account.v1'))).toBe('1');
  api.down = false;
  await dialog(page).getByRole('button', { name: 'Delete my account', exact: true }).click();
  await expect(dialog(page).getByRole('alert')).toHaveCount(0);
  await dialog(page).getByTestId('confirm-delete-account').click();
  await expect(dialog(page).getByTestId('account-deleted')).toContainText(
    'Your account is deleted',
  );
});

test('a banned account may still delete its account, and sees the reason and the appeal', async ({
  page,
}) => {
  const api = await fakeAccountApi(page, {
    account: defaultAccount({
      handle: 'ann',
      banned: true,
      appealUrl: 'https://discord.gg/soaptank',
    }),
  });
  await rememberLogin(page);
  await toMenu(page);
  await pill(page).click();
  await expect(dialog(page).getByTestId('account-banned')).toContainText('switched off');
  await dialog(page).getByRole('button', { name: 'Delete my account', exact: true }).click();
  await expect(dialog(page)).toContainText('A ban stays with the account');
  await dialog(page).getByTestId('confirm-delete-account').click();
  await expect(dialog(page).getByTestId('account-deleted')).toContainText(
    'Your account is deleted',
  );
  expect(api.requests).toContain('POST /me/delete-account');
});

// Decision 171: the profile's name is set in the account window, logged in or not; it is the
// author of new tanks (decision 157). The public handle (decision 121) is a separate name.
const storedName = (page: Page) =>
  page.evaluate(() => JSON.parse(localStorage.getItem('soaptank.profile.v1')!).name as string);

test('"Your name": set logged out, kept over a reload, and the author of the tanks built next', async ({
  page,
}) => {
  await fakeAccountApi(page);
  await toMenu(page);
  await pill(page).click();
  const field = dialog(page).getByRole('textbox', { name: 'Your name' });
  const save = dialog(page).getByRole('button', { name: 'Save name' });
  await expect(field).toHaveValue('Player');
  // Nothing changed: nothing to save.
  await expect(save).toBeDisabled();
  await field.fill('  Ada  ');
  await save.click();
  await expect(dialog(page).locator('.account-name-saved')).toHaveText('Name saved.');
  await expect(field).toHaveValue('Ada');
  await expect(save).toBeDisabled();
  expect(await storedName(page)).toBe('Ada');
  await dialog(page).getByRole('button', { name: 'Not now' }).click();
  // The tank built next is by that name.
  await openEditor(page);
  await placePart(page, 'Small Bubble');
  await saveTank(page, 'Named Minnow');
  const authors = await page.evaluate(() =>
    (
      JSON.parse(localStorage.getItem('soaptank.profile.v1')!).tanks as {
        name: string;
        author: string;
      }[]
    )
      .filter((tank) => tank.name === 'Named Minnow')
      .map((tank) => tank.author),
  );
  expect(authors).toEqual(['Ada']);
  // A reload: the name is still there.
  await page.reload();
  await page.getByRole('button', { name: 'Play' }).click();
  await waitForMainMenu(page);
  await pill(page).click();
  await expect(dialog(page).getByRole('textbox', { name: 'Your name' })).toHaveValue('Ada');
});

test('"Your name" refuses an empty name and says so; the name stays as it was', async ({
  page,
}) => {
  await fakeAccountApi(page);
  await toMenu(page);
  await pill(page).click();
  const field = dialog(page).getByRole('textbox', { name: 'Your name' });
  await field.fill('   ');
  await dialog(page).getByRole('button', { name: 'Save name' }).click();
  await expect(dialog(page).getByRole('alert')).toHaveText('A name has 1 to 40 characters.');
  expect(await storedName(page)).toBe('Player');
  // The field takes no more than 40 characters.
  await field.fill('x'.repeat(60));
  await expect(field).toHaveValue('x'.repeat(40));
  // The refusal goes away with the next typing.
  await expect(dialog(page).getByRole('alert')).toHaveCount(0);
});

test('"Your name" saved from the keyboard keeps the focus in the dialog, so Escape still closes it', async ({
  page,
}) => {
  await fakeAccountApi(page);
  await toMenu(page);
  await pill(page).click();
  const field = dialog(page).getByRole('textbox', { name: 'Your name' });
  const save = dialog(page).getByRole('button', { name: 'Save name' });
  await field.fill('Cy');
  await page.keyboard.press('Tab');
  await expect(save).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(dialog(page).locator('.account-name-saved')).toHaveText('Name saved.');
  expect(await storedName(page)).toBe('Cy');
  // Nothing left to save, and the focus did not leave the button.
  await expect(save).toHaveAttribute('aria-disabled', 'true');
  await expect(save).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog(page)).toHaveCount(0);
});

test('"Your name" is not the handle: logged in, each keeps its own, and Enter saves', async ({
  page,
}) => {
  await fakeAccountApi(page, { account: defaultAccount({ handle: 'ann' }) });
  await rememberLogin(page);
  await toMenu(page);
  await pill(page).click();
  await expect(dialog(page).getByTestId('account-name')).toContainText('ann');
  const field = dialog(page).getByRole('textbox', { name: 'Your name' });
  await expect(field).toHaveValue('Player');
  await field.fill('Bea');
  await field.press('Enter');
  await expect(dialog(page).locator('.account-name-saved')).toHaveText('Name saved.');
  expect(await storedName(page)).toBe('Bea');
  // The handle and the pill are untouched.
  await expect(dialog(page).getByTestId('account-name')).toContainText('ann');
  await dialog(page).getByRole('button', { name: 'Done' }).click();
  await expect(pill(page)).toHaveText('ann');
});
