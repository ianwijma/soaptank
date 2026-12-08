import { expect, test } from '@playwright/test';
import { ACCOUNTS, fakeModeration, type FakeAccount } from './helpers/moderation-fake';

// The moderation page's door (decisions 71, 79, 83): moderators and the owner only, with the
// server deciding. Every case here is the server's answer to `GET /me/account`; the page only
// says what that answer means. A person who is not allowed sees one plain message and no part of
// the page behind it, and the page asks the server for nothing else.
test.describe.configure({ mode: 'parallel' });

const TABS = 'moderation-page';

test('someone who is not logged in is asked to log in, and the login comes back here', async ({
  page,
}) => {
  const fake = await fakeModeration(page, null);
  await page.goto('/moderation');
  await expect(page.getByTestId('moderation-logged-out')).toBeVisible();
  await expect(page.getByRole('tab')).toHaveCount(0);
  await page.getByRole('button', { name: 'Log in with Discord' }).click();
  await page.waitForURL(/api-soaptank\.wijma\.cloud\/auth\/discord\/start\?return=%2Fmoderation$/);
  expect(fake.calls.map((c) => c.path)).toContain('/auth/discord/start?return=%2Fmoderation');
});

test.describe('everyone who is not a moderator sees the plain message', () => {
  const cases: [string, FakeAccount][] = [
    ['a player', ACCOUNTS.player],
    ['a banned player', ACCOUNTS.bannedPlayer],
    ['a banned moderator', ACCOUNTS.bannedModerator],
  ];
  for (const [who, account] of cases) {
    test(who, async ({ page }) => {
      const fake = await fakeModeration(page, account);
      await page.goto('/moderation');
      const notice = page.getByTestId('moderation-not-for-you');
      await expect(notice).toBeVisible();
      await expect(notice).toContainText('This page is not for you');
      // Nothing of the page is there: no tabs, no role badge, no login button.
      await expect(page.getByRole('tab')).toHaveCount(0);
      await expect(page.getByTestId('moderation-role')).toHaveCount(0);
      await expect(page.getByRole('button', { name: /log in/i })).toHaveCount(0);
      // It asked who it was and nothing else.
      expect(fake.calls.map((c) => `${c.method} ${c.path}`)).toEqual(['GET /me/account']);
      // The page says nothing of why, of a ban, or of who has powers.
      await expect(page.getByTestId(TABS)).not.toContainText(/banned|owner|paused|log in/i);
    });
  }
});

test.describe('a moderator whose powers are paused is told why and may log in again', () => {
  const cases: [string, FakeAccount, string][] = [
    ['two-step login is off', ACCOUNTS.twoStepOff, 'two-step login'],
    ['the login is over 7 days old', ACCOUNTS.loginTooOld, 'every 7 days'],
    ['the owner, too', ACCOUNTS.pausedOwner, 'every 7 days'],
  ];
  for (const [why, account, words] of cases) {
    test(why, async ({ page }) => {
      const fake = await fakeModeration(page, account);
      await page.goto('/moderation');
      const notice = page.getByTestId('moderation-paused');
      await expect(notice).toContainText('Your powers are paused');
      await expect(notice).toContainText(words);
      await expect(page.getByRole('tab')).toHaveCount(0);
      await page.getByRole('button', { name: 'Log in again' }).click();
      await page.waitForURL(/\/auth\/discord\/start\?return=%2Fmoderation$/);
      expect(fake.calls.some((c) => c.path.startsWith('/auth/discord/start'))).toBe(true);
    });
  }
});

test('a moderator goes in, to the inbox, and has no owner tab', async ({ page }) => {
  const fake = await fakeModeration(page, ACCOUNTS.moderator);
  await page.goto('/moderation');
  await expect(page.getByTestId('moderation-role')).toContainText('moderator');
  await expect(page.getByRole('tab')).toHaveText(['Reports']);
  await expect(page.getByRole('tab', { name: 'Reports' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('moderation-panel-reports')).toBeVisible();
  await expect(page.getByTestId('moderation-panel-owner')).toHaveCount(0);
  // It asked who it was first, then read the inbox; it changed nothing.
  expect(fake.calls[0].path).toBe('/me/account');
  expect(fake.calls.some((c) => c.path === '/moderation/reports')).toBe(true);
  expect(fake.calls.every((c) => c.method === 'GET')).toBe(true);
});

test('the owner goes in and has the owner tab too', async ({ page }) => {
  await fakeModeration(page, ACCOUNTS.owner);
  await page.goto('/moderation');
  await expect(page.getByTestId('moderation-role')).toContainText('owner');
  await expect(page.getByRole('tab')).toHaveText(['Reports', 'Owner']);
  await page.getByRole('tab', { name: 'Owner' }).click();
  await expect(page.getByRole('tab', { name: 'Owner' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('moderation-panel-owner')).toBeVisible();
  await expect(page.getByTestId('moderation-panel-reports')).toHaveCount(0);
});

test('the page sends the session cookie, never a token of its own', async ({ page }) => {
  await fakeModeration(page, ACCOUNTS.moderator);
  const credentialed = page.waitForRequest((r) => r.url().endsWith('/me/account'));
  await page.goto('/moderation');
  const request = await credentialed;
  // No credential in the page's own hands: no Authorization header, and none in the address.
  expect(request.headers().authorization).toBeUndefined();
  expect(request.url()).not.toContain('?');
  await expect(page.getByTestId('moderation-role')).toBeVisible();
});

test('the Discord name the login sends back leaves the address at once', async ({ page }) => {
  await fakeModeration(page, ACCOUNTS.moderator);
  await page.goto('/moderation#soaptank-login-name=Alice');
  await expect(page.getByTestId('moderation-role')).toBeVisible();
  expect(await page.evaluate(() => window.location.hash)).toBe('');
  expect(page.url()).toMatch(/\/moderation$/);
});

test('when the powers of this login run out the page asks again and closes the tabs', async ({
  page,
}) => {
  // The powers end in 1.5 s; by then the server says the login is too old.
  const fake = await fakeModeration(page, {
    ...ACCOUNTS.moderator,
    powersUntil: Date.now() + 1500,
  });
  await page.goto('/moderation');
  await expect(page.getByRole('tab')).toHaveText(['Reports']);
  fake.account = ACCOUNTS.loginTooOld;
  await expect(page.getByTestId('moderation-paused')).toBeVisible({ timeout: 10_000 });
  await expect(page.getByRole('tab')).toHaveCount(0);
  expect(fake.calls.filter((c) => c.path === '/me/account')).toHaveLength(2);
});

test('an account that loses its login while the page is open sees the login, not the tabs', async ({
  page,
}) => {
  const fake = await fakeModeration(page, {
    ...ACCOUNTS.moderator,
    powersUntil: Date.now() + 1500,
  });
  await page.goto('/moderation');
  await expect(page.getByRole('tab')).toHaveCount(1);
  fake.account = null;
  await expect(page.getByTestId('moderation-logged-out')).toBeVisible({ timeout: 10_000 });
  await expect(page.getByRole('tab')).toHaveCount(0);
});

test('a server that cannot be reached says so and can be asked again', async ({ page }) => {
  const fake = await fakeModeration(page, ACCOUNTS.moderator);
  fake.reachable(false);
  await page.goto('/moderation');
  await expect(page.getByTestId('moderation-failed')).toContainText('cannot be reached');
  await expect(page.getByRole('tab')).toHaveCount(0);
  fake.reachable(true);
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByTestId('moderation-role')).toBeVisible();
});

test('a role the server does not know opens nothing', async ({ page }) => {
  // A server answer that is not the contract is treated as a failure, never as a role.
  await fakeModeration(page, { ...ACCOUNTS.player, role: 'admin' as never });
  await page.goto('/moderation');
  await expect(page.getByTestId('moderation-failed')).toBeVisible();
  await expect(page.getByRole('tab')).toHaveCount(0);
});

test('a phone held upright shows the door without sideways scrolling', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await fakeModeration(page, ACCOUNTS.owner);
  await page.goto('/moderation');
  await expect(page.getByTestId('moderation-role')).toBeVisible();
  const page_ = page.locator('main.mod-page');
  const sideways = await page_.evaluate((node) => node.scrollWidth > node.clientWidth);
  expect(sideways).toBe(false);
  for (const tab of await page.getByRole('tab').all())
    expect((await tab.boundingBox())!.height).toBeGreaterThanOrEqual(44);
});

test('the page is not for a search engine, and leads back to the game', async ({ page }) => {
  await fakeModeration(page, ACCOUNTS.player);
  await page.goto('/moderation');
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
  await expect(page.getByRole('link', { name: 'Game' })).toHaveAttribute('href', '/');
});
