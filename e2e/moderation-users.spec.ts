import { expect, test, type Page } from '@playwright/test';
import { ACCOUNTS, fakeModeration, type FakeAccount } from './helpers/moderation-fake';
import { historyWorld, type World } from './helpers/moderation-world';

// The page of one user (decisions 117, 136, 138, 141, 142): a name that is clearly pressable, the
// chips, the removed tanks and past reports, dismissing all open reports, the report block, ban,
// unban, and the owner's removal of a ban. The server is a fake that keeps the data and checks what
// the real one checks; its own rules are tested on the server.

async function open(page: Page, account: FakeAccount = ACCOUNTS.moderator, world?: World) {
  const fake = await fakeModeration(page, account, world ?? historyWorld());
  await page.goto('/moderation');
  await expect(page.getByTestId('moderation-queue')).toBeVisible();
  await expect(page.getByTestId('moderation-log')).toContainText('mod_squall');
  return fake;
}

const userPage = (page: Page) => page.getByTestId('moderation-user');
const posts = (fake: Awaited<ReturnType<typeof open>>) =>
  fake.calls.filter((c) => c.method === 'POST');

/** Opens the page of a reporter of the first tank. */
async function openReporter(page: Page, name: string) {
  await page
    .getByTestId('detail-report')
    .getByTestId('user-pill')
    .filter({ hasText: name })
    .click();
  await expect(page.getByTestId('user-name')).toHaveText(name);
}

test.describe('a name is a button', () => {
  test('the publisher and every reporter open their page, and the pill says it can be pressed', async ({
    page,
  }) => {
    await open(page);
    const pill = page.getByTestId('detail-publisher').getByTestId('user-pill');
    await expect(pill).toHaveText('suds_lord');
    await expect(pill).toHaveAttribute('title', "Open this user's page");
    // The round letter and the arrow are drawn by the style, in front of and behind the name.
    expect(await pill.evaluate((n) => getComputedStyle(n, '::before').content)).toBe('"S"');
    expect(await pill.evaluate((n) => getComputedStyle(n, '::after').content)).toBe('"›"');
    await expect(page.getByTestId('detail-report').getByTestId('user-pill')).toHaveText([
      'tubcaptain',
      'bubblesmith',
      'lather_lad',
    ]);
    await pill.click();
    await expect(page.getByTestId('user-name')).toHaveText('suds_lord');
    await expect(page.getByTestId('detail-name')).toHaveCount(0);
  });

  test('"Back" returns to the tank the user was opened from', async ({ page }) => {
    await open(page);
    await page.getByTestId('detail-publisher').getByTestId('user-pill').click();
    await userPage(page).getByRole('button', { name: 'Back' }).click();
    await expect(page.getByTestId('detail-name')).toHaveText('Drain Dragon');
    await expect(userPage(page)).toHaveCount(0);
  });

  test('pressing an inbox card leaves the user page', async ({ page }) => {
    await open(page);
    await page.getByTestId('detail-publisher').getByTestId('user-pill').click();
    await page.getByTestId('inbox-card').nth(1).click();
    await expect(page.getByTestId('detail-name')).toHaveText('Sponge Siege');
  });

  test('a deleted publisher has a page too, and cannot be banned', async ({ page }) => {
    await open(page);
    await page.getByTestId('inbox-card').nth(1).click();
    await page.getByTestId('detail-publisher').getByTestId('user-pill').click();
    await expect(page.getByTestId('user-name')).toHaveText('deleted user');
    await expect(userPage(page)).toContainText('Account deleted');
    await expect(page.getByTestId('action-ban-user')).toBeDisabled();
    await expect(page.getByTestId('action-block')).toBeDisabled();
  });
});

test.describe('the chips', () => {
  test('removed tanks are gold, an earlier ban says how long ago, in red', async ({ page }) => {
    await open(page);
    await page.getByTestId('detail-publisher').getByTestId('user-pill').click();
    const removed = page.getByTestId('chip-removed');
    await expect(removed).toHaveText('1 tank removed');
    await expect(removed).toHaveAttribute('data-tone', 'warn');
    const earlier = page.getByTestId('chip-earlier');
    await expect(earlier).toHaveText('Banned 8 months ago');
    await expect(earlier).toHaveAttribute('data-tone', 'danger');
    // They are tags to read, not buttons.
    await expect(page.getByTestId('user-chips').getByRole('button')).toHaveCount(0);
  });

  test('a user with a clean history has quiet chips', async ({ page }) => {
    await open(page);
    await openReporter(page, 'tubcaptain');
    await expect(page.getByTestId('chip-removed')).toHaveText('0 tanks removed');
    await expect(page.getByTestId('chip-removed')).toHaveAttribute('data-tone', 'quiet');
    await expect(page.getByTestId('chip-earlier')).toHaveText('Never banned');
    await expect(page.getByTestId('chip-earlier')).toHaveAttribute('data-tone', 'quiet');
  });
});

test.describe('what they did and what was done', () => {
  test('past removed tanks say by whom, when and why', async ({ page }) => {
    await open(page);
    await page.getByTestId('detail-publisher').getByTestId('user-pill').click();
    await expect(page.getByTestId('user-removed-title')).toContainText('Removed tanks · 1');
    const row = page.getByTestId('user-removed');
    await expect(row).toHaveCount(1);
    await expect(row).toContainText('Old Soap');
    await expect(row).toContainText('removed by mod_squall');
    await expect(row).toContainText('“Copied from another tank.”');
  });

  test('a user whose tanks were never removed says so', async ({ page }) => {
    await open(page);
    await openReporter(page, 'bubblesmith');
    await expect(page.getByTestId('user-removed-empty')).toBeVisible();
  });

  test('the reports they filed show the tank, the reason and where it stands', async ({ page }) => {
    const fake = await open(page);
    // One of tubcaptain's reports was handled before.
    fake.world.tanks[1].reports[0].handled = 'confirmed';
    await openReporter(page, 'tubcaptain');
    await expect(page.getByTestId('user-reports-title')).toContainText(
      'Reports they filed · 2 (1 open, 1 confirmed, 0 dismissed)',
    );
    const rows = page.getByTestId('user-report');
    await expect(rows).toHaveCount(2);
    await expect(rows.nth(0)).toContainText('Drain Dragon');
    await expect(rows.nth(0)).toContainText('Offensive name or note');
    await expect(rows.nth(0).locator('.mod-outcome')).toHaveText('Open');
    await expect(rows.nth(1)).toContainText('Sponge Siege');
    await expect(rows.nth(1).locator('.mod-outcome')).toHaveText('Confirmed');
    // A report is a category, never free text.
    await expect(userPage(page).locator('textarea, input')).toHaveCount(0);
  });

  test('the log beside it is about this user and their tanks', async ({ page }) => {
    const fake = await open(page);
    await page.getByTestId('detail-publisher').getByTestId('user-pill').click();
    const log = page.getByTestId('moderation-log');
    await expect(log).toContainText('this user and their tanks');
    await expect(log).toContainText('mod_squall removed Old Soap');
    expect(fake.calls.some((c) => c.path === '/moderation/log?publisher=u-suds')).toBe(true);
  });

  test('a moderator may not open the owner: the server says no and the page says why', async ({
    page,
  }) => {
    // The owner filed a report on a tank (the server only gives a moderator the reports on tanks
    // they may handle, but their name can come in as a reporter).
    const world = historyWorld();
    world.tanks[0].reports[0].reporter = world.tanks[2].publisher;
    await open(page, ACCOUNTS.moderator, world);
    await page.getByTestId('detail-report').getByTestId('user-pill').first().click();
    await expect(page.getByTestId('user-failed')).toContainText('You may not open this');
    await page.getByRole('button', { name: 'Back' }).click();
    await expect(page.getByTestId('detail-name')).toHaveText('Drain Dragon');
  });

  test('a user page that does not load can be asked for again', async ({ page }) => {
    await open(page);
    await page.route(/\/moderation\/users\/u-tub$/, (route) => route.abort());
    await page.getByTestId('detail-report').getByTestId('user-pill').first().click();
    await expect(page.getByTestId('user-failed')).toBeVisible();
    await page.unroute(/\/moderation\/users\/u-tub$/);
    await page.getByTestId('user-failed').getByRole('button', { name: 'Try again' }).click();
    await expect(page.getByTestId('user-name')).toHaveText('tubcaptain');
  });
});

test.describe('dismiss all open reports', () => {
  test('closes every open report they filed, with no window, and the inbox follows', async ({
    page,
  }) => {
    const fake = await open(page);
    await openReporter(page, 'tubcaptain');
    await page.getByTestId('action-dismiss-all').click();
    await expect(page.getByTestId('user-note')).toHaveText(
      'Dismissed 2 open reports of tubcaptain.',
    );
    expect(posts(fake)).toEqual([
      { method: 'POST', path: '/moderation/accounts/u-tub/dismiss-reports', body: {} },
    ]);
    await expect(page.getByTestId('action-dismiss-all')).toBeDisabled();
    await expect(page.getByTestId('user-reports-title')).toContainText(
      '0 open, 0 confirmed, 2 dismissed',
    );
    // Drain Dragon keeps two reports, Sponge Siege had only theirs and leaves the inbox.
    await expect(page.getByTestId('inbox-title')).toContainText('1 tank reported');
    await expect(page.getByTestId('inbox-card')).toHaveCount(1);
    await expect(page.getByTestId('inbox-card')).toContainText('Drain Dragon');
    await expect(page.getByTestId('inbox-card').getByLabel('2 open reports')).toBeVisible();
  });
});

test.describe('the report block', () => {
  test('may be given without a reason, and is shown until it is lifted', async ({ page }) => {
    const fake = await open(page);
    await openReporter(page, 'tubcaptain');
    await page.getByTestId('action-block').click();
    const dialog = page.getByRole('dialog', { name: 'Block the reports of tubcaptain' });
    await expect(dialog.getByLabel('Reason')).toHaveAttribute('placeholder', /if you want/);
    await dialog.getByRole('button', { name: 'Block reports' }).click();
    await expect(dialog).toHaveCount(0);
    expect(posts(fake)).toEqual([
      { method: 'POST', path: '/moderation/accounts/u-tub/block-reports', body: {} },
    ]);
    await expect(page.getByTestId('user-blocked')).toContainText('May not report since');
    await expect(page.getByTestId('action-unblock')).toHaveText('Let them report again');
    // The account is not banned by this.
    await expect(page.getByTestId('chip-earlier')).toHaveText('Never banned');
  });

  test('a written reason is sent, and one that is too long is refused before the call', async ({
    page,
  }) => {
    const fake = await open(page);
    await openReporter(page, 'tubcaptain');
    await page.getByTestId('action-block').click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Reason').fill('x'.repeat(501));
    await dialog.getByRole('button', { name: 'Block reports' }).click();
    await expect(dialog.getByTestId('reason-problem')).toContainText('at most 500');
    expect(posts(fake)).toHaveLength(0);
    await dialog.getByLabel('Reason').fill('  Reports everything.  ');
    await dialog.getByRole('button', { name: 'Block reports' }).click();
    await expect(dialog).toHaveCount(0);
    expect(posts(fake)[0].body).toEqual({ reason: 'Reports everything.' });
    expect(fake.world.log.at(-1)).toMatchObject({
      action: 'user_report_blocked',
      note: 'Reports everything.',
    });
  });

  test('can be lifted again', async ({ page }) => {
    const fake = await open(page);
    await openReporter(page, 'tubcaptain');
    await page.getByTestId('action-block').click();
    await page.getByRole('dialog').getByRole('button', { name: 'Block reports' }).click();
    await page.getByTestId('action-unblock').click();
    await page.getByRole('dialog').getByRole('button', { name: 'Let them report' }).click();
    await expect(page.getByTestId('user-blocked')).toHaveCount(0);
    await expect(page.getByTestId('action-block')).toBeVisible();
    expect(posts(fake).map((c) => c.path)).toEqual([
      '/moderation/accounts/u-tub/block-reports',
      '/moderation/accounts/u-tub/unblock-reports',
    ]);
  });

  test('blocking one who is blocked already says so in the window', async ({ page }) => {
    const fake = await open(page);
    await openReporter(page, 'tubcaptain');
    fake.world.tanks[0].reports[0].reporter.reportBlocked = true;
    await page.getByTestId('action-block').click();
    await page.getByRole('dialog').getByRole('button', { name: 'Block reports' }).click();
    await expect(page.getByTestId('reason-problem')).toHaveText(
      'This account may not report already.',
    );
  });
});

test.describe('ban, unban and removing a ban', () => {
  test('a ban needs a written reason, then the chip and the button change', async ({ page }) => {
    const fake = await open(page);
    await openReporter(page, 'lather_lad');
    await page.getByTestId('action-ban-user').click();
    const dialog = page.getByRole('dialog', { name: 'Ban lather_lad' });
    await dialog.getByRole('button', { name: 'Ban lather_lad' }).click();
    await expect(dialog.getByTestId('reason-problem')).toHaveText('Write a reason.');
    expect(posts(fake)).toHaveLength(0);
    await dialog.getByLabel('Reason').fill('Harasses people with reports.');
    await dialog.getByRole('button', { name: 'Ban lather_lad' }).click();
    await expect(dialog).toHaveCount(0);
    expect(posts(fake)).toEqual([
      {
        method: 'POST',
        path: '/moderation/accounts/u-lather/ban',
        body: { reason: 'Harasses people with reports.' },
      },
    ]);
    await expect(page.getByTestId('chip-banned')).toHaveText('Banned now');
    await expect(page.getByTestId('chip-banned')).toHaveAttribute('data-tone', 'danger');
    await expect(page.getByTestId('user-ban')).toContainText('“Harasses people with reports.”');
    await expect(page.getByTestId('action-unban')).toHaveText('Unban lather_lad');
    await expect(page.getByTestId('action-ban-user')).toHaveCount(0);
    await expect(page.getByTestId('user-ban-row')).toHaveCount(1);
  });

  test('an unban needs no reason, ends the ban and keeps it in the list', async ({ page }) => {
    const fake = await open(page);
    await openReporter(page, 'lather_lad');
    await page.getByTestId('action-ban-user').click();
    await page.getByRole('dialog').getByLabel('Reason').fill('Spam.');
    await page.getByRole('dialog').getByRole('button', { name: 'Ban lather_lad' }).click();
    await page.getByTestId('action-unban').click();
    await page.getByRole('dialog').getByRole('button', { name: 'Unban lather_lad' }).click();
    await expect(page.getByTestId('chip-banned')).toHaveCount(0);
    // Earlier now, and counted: "Banned today".
    await expect(page.getByTestId('chip-earlier')).toHaveText('Banned today');
    await expect(page.getByTestId('action-ban-user')).toBeVisible();
    await expect(page.getByTestId('user-ban-row')).toHaveCount(1);
    await expect(page.getByTestId('user-ban-row')).toContainText('Ended');
    expect(posts(fake)[1]).toEqual({
      method: 'POST',
      path: '/moderation/accounts/u-lather/unban',
      body: {},
    });
  });

  test('a moderator does not get "Remove this ban"', async ({ page }) => {
    await open(page);
    await page.getByTestId('detail-publisher').getByTestId('user-pill').click();
    await expect(page.getByTestId('user-ban-row')).toHaveCount(1);
    await expect(page.getByTestId('action-remove-ban')).toHaveCount(0);
  });

  test('the owner removes a ban: it leaves the chips and the list, the log keeps its lines', async ({
    page,
  }) => {
    const fake = await open(page, ACCOUNTS.owner);
    await page.getByTestId('detail-publisher').getByTestId('user-pill').click();
    await expect(page.getByTestId('chip-earlier')).toHaveText('Banned 8 months ago');
    await page.getByTestId('action-remove-ban').click();
    const dialog = page.getByRole('dialog', { name: 'Remove this ban' });
    await dialog.getByLabel('Reason').fill('It was a mistake.');
    await dialog.getByRole('button', { name: 'Remove ban' }).click();
    await expect(dialog).toHaveCount(0);
    expect(posts(fake)).toEqual([
      {
        method: 'POST',
        path: '/moderation/bans/1/remove',
        body: { reason: 'It was a mistake.' },
      },
    ]);
    await expect(page.getByTestId('chip-earlier')).toHaveText('Never banned');
    await expect(page.getByTestId('user-ban-row')).toHaveCount(0);
    await expect(page.getByTestId('moderation-log')).toContainText(
      'owner removed a ban of suds_lord',
    );
    // The earlier lines are still there.
    await expect(page.getByTestId('moderation-log')).toContainText('mod_squall removed Old Soap');
  });
});

test.describe('the server decides, every time', () => {
  test('a login that ended shows the login at the next action', async ({ page }) => {
    const fake = await open(page);
    await openReporter(page, 'tubcaptain');
    await expect(page.getByTestId('moderation-log')).toHaveAttribute('data-status', 'ready');
    await expect(page.getByTestId('action-dismiss-all')).toBeEnabled();
    fake.account = null;
    await page.getByTestId('action-dismiss-all').click();
    await expect(page.getByTestId('moderation-logged-out')).toBeVisible();
    await expect(page.getByTestId('moderation-queue')).toHaveCount(0);
  });

  test('paused powers show the re-login, and nothing was done', async ({ page }) => {
    const fake = await open(page);
    await openReporter(page, 'tubcaptain');
    await expect(page.getByTestId('moderation-log')).toHaveAttribute('data-status', 'ready');
    await expect(page.getByTestId('action-block')).toBeEnabled();
    fake.account = ACCOUNTS.loginTooOld;
    await page.getByTestId('action-block').click();
    await page.getByRole('dialog').getByRole('button', { name: 'Block reports' }).click();
    await expect(page.getByTestId('moderation-paused')).toBeVisible();
    expect(fake.world.tanks[0].reports[0].reporter.reportBlocked).toBeUndefined();
  });
});

test.describe('a phone held upright', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('the user page fits, has a way back, and big buttons', async ({ page }) => {
    await open(page);
    await page.getByTestId('inbox-card').first().click();
    await page.getByTestId('detail-publisher').getByTestId('user-pill').click();
    await expect(page.getByTestId('user-name')).toBeVisible();
    const sideways = () =>
      page.locator('main.mod-page').evaluate((node) => node.scrollWidth > node.clientWidth);
    expect(await sideways()).toBe(false);
    for (const id of ['action-dismiss-all', 'action-block', 'action-ban-user'])
      expect((await page.getByTestId(id).boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await page.getByRole('button', { name: 'Back' }).click();
    await expect(page.getByTestId('detail-name')).toBeVisible();
  });

  test('an inbox that empties under an open user page leaves the page where it is', async ({
    page,
  }) => {
    const fake = await open(page);
    // Only tubcaptain has open reports, so dismissing them all empties the inbox.
    for (const tank of fake.world.tanks)
      tank.reports = tank.reports.filter((r) => r.reporter.id === 'u-tub');
    await page.getByTestId('inbox-card').first().click();
    await page
      .getByTestId('detail-report')
      .getByTestId('user-pill')
      .filter({ hasText: 'tubcaptain' })
      .click();
    await page.getByTestId('action-dismiss-all').click();
    await expect(page.getByTestId('user-note')).toContainText('Dismissed');
    await expect(page.getByTestId('inbox-title')).toContainText('0 tanks reported');
    // The page the moderator is reading stays; the way back leads to the empty inbox.
    await expect(page.getByTestId('user-name')).toHaveText('tubcaptain');
    await page.getByRole('button', { name: 'Back' }).click();
    await expect(page.getByTestId('inbox-empty')).toBeVisible();
  });
});
