import { expect, test, type Page } from '@playwright/test';
import { ACCOUNTS, fakeModeration, type FakeAccount } from './helpers/moderation-fake';
import { sampleWorld, type World } from './helpers/moderation-world';

// The moderation queue (decisions 96, 131, 133, 134, 135): the inbox on the left, and on the right
// everything about the chosen tank, drawn as one area with the log. Remove, dismiss and ban, with a
// written reason for remove and ban. The server is a fake that keeps the data (`moderation-world`);
// its rules are tested on the server itself.

async function open(page: Page, account: FakeAccount = ACCOUNTS.moderator, world?: World) {
  const fake = await fakeModeration(page, account, world);
  await page.goto('/moderation');
  await expect(page.getByTestId('moderation-queue')).toBeVisible();
  return fake;
}

const detail = (page: Page) => page.getByTestId('moderation-detail');
const cards = (page: Page) => page.getByTestId('inbox-card');

test.describe('the inbox', () => {
  test('lists the reported tanks, the most recently reported first, with the report count', async ({
    page,
  }) => {
    await open(page);
    await expect(page.getByTestId('inbox-title')).toContainText('2 tanks reported');
    await expect(cards(page)).toHaveCount(2);
    await expect(cards(page).nth(0)).toContainText('Drain Dragon');
    await expect(cards(page).nth(0)).toContainText('v2');
    await expect(cards(page).nth(0)).toContainText('by suds_lord');
    await expect(cards(page).nth(0).getByLabel('3 open reports')).toBeVisible();
    await expect(cards(page).nth(1)).toContainText('Sponge Siege');
    await expect(cards(page).nth(1)).toContainText('by deleted user');
    // The first is open at once.
    await expect(cards(page).nth(0)).toHaveAttribute('aria-current', 'true');
    await expect(page.getByTestId('detail-name')).toHaveText('Drain Dragon');
  });

  test('a moderator does not see the tank of the owner, the owner sees every tank', async ({
    page,
  }) => {
    await open(page);
    await expect(page.getByText('Foam Dart')).toHaveCount(0);
    const owner = await page.context().newPage();
    await fakeModeration(owner, ACCOUNTS.owner);
    await owner.goto('/moderation');
    await expect(owner.getByTestId('inbox-title')).toContainText('3 tanks reported');
    await expect(owner.getByTestId('inbox-card').filter({ hasText: 'Foam Dart' })).toHaveCount(1);
  });

  test('an empty inbox says there is nothing to handle', async ({ page }) => {
    const world = sampleWorld();
    world.tanks = [];
    await open(page, ACCOUNTS.moderator, world);
    await expect(page.getByTestId('inbox-empty')).toContainText('Nothing to handle');
    await expect(cards(page)).toHaveCount(0);
  });

  test('pressing a card opens its report', async ({ page }) => {
    const fake = await open(page);
    await cards(page).nth(1).click();
    await expect(page.getByTestId('detail-name')).toHaveText('Sponge Siege');
    await expect(cards(page).nth(1)).toHaveAttribute('aria-current', 'true');
    await expect(cards(page).nth(0)).not.toHaveAttribute('aria-current', 'true');
    expect(fake.calls.some((c) => c.path === '/moderation/tanks/tank-siege')).toBe(true);
  });
});

test.describe('everything about the tank, in one area with the log', () => {
  test('the tank is drawn live from its code, with its facts', async ({ page }) => {
    await open(page);
    await expect(page.locator('.mod-picture canvas.tank-preview')).toHaveAttribute(
      'data-picture',
      'ready',
    );
    await expect(page.getByTestId('detail-publisher')).toHaveText('published by suds_lord');
    await expect(page.getByTestId('fact-level')).toHaveText('level 9');
    await expect(page.getByTestId('fact-uses')).toHaveText('9,420');
    await expect(detail(page).getByText('Primary', { exact: true })).toBeVisible();
    await expect(detail(page).getByText('Secondary', { exact: true })).toBeVisible();
  });

  // The page has no `data-look` (it is outside the game's shell): its picture is photoreal. The test
  // build's maker draws plain circles in one blue, which no drawn art does.
  test('the picture is the photoreal one, though the page names no look', async ({ page }) => {
    await open(page);
    const picture = page.locator('.mod-picture canvas.tank-preview');
    await expect(picture).toHaveAttribute('data-picture', 'ready');
    expect(await page.locator('html').getAttribute('data-look')).toBeNull();
    expect(
      await picture.evaluate((node) => {
        const canvas = node as HTMLCanvasElement;
        const { data } = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height);
        let blue = 0;
        for (let i = 0; i < data.length; i += 4)
          if (data[i] === 42 && data[i + 1] === 123 && data[i + 2] === 216 && data[i + 3] === 255)
            blue++;
        return blue;
      }),
    ).toBeGreaterThan(20);
  });

  test('"Open" is the tank\'s workshop page, in a new tab', async ({ page }) => {
    await open(page);
    const link = page.getByTestId('detail-open');
    await expect(link).toHaveAttribute('href', '/workshop/tank/tank-dragon');
    await expect(link).toHaveAttribute('target', '_blank');
    await expect(link).toHaveAttribute('rel', /noopener/);
    const [popup] = await Promise.all([page.context().waitForEvent('page'), link.click()]);
    expect(new URL(popup.url()).pathname).toBe('/workshop/tank/tank-dragon');
    await popup.close();
  });

  test('another version can be looked at, and its link names it', async ({ page }) => {
    await open(page);
    await page.getByRole('button', { name: 'v1', exact: true }).click();
    await expect(page.getByTestId('detail-open')).toHaveAttribute(
      'href',
      '/workshop/tank/tank-dragon/version/1',
    );
    await expect(page.getByTestId('fact-uses')).toHaveText('9,420');
  });

  test('the reports show who, which of the four reasons, and how long ago: no free text', async ({
    page,
  }) => {
    await open(page);
    await expect(page.getByTestId('detail-reports-title')).toContainText('3 reports');
    const rows = page.getByTestId('detail-report');
    await expect(rows).toHaveCount(3);
    await expect(rows.nth(0)).toContainText('tubcaptain');
    await expect(rows.nth(0)).toContainText('Offensive name or note');
    await expect(rows.nth(0)).toContainText('2 h ago');
    await expect(rows.nth(1)).toContainText('Broken or unfair tank');
    await expect(rows.nth(2)).toContainText('Spam or copy');
    // Nothing can be typed on the page until an action asks for a reason.
    await expect(page.locator('textarea, input')).toHaveCount(0);
  });

  test('the log shows everything about the tank and its publisher, newest first', async ({
    page,
  }) => {
    const fake = await open(page);
    const log = page.getByTestId('moderation-log');
    await expect(log).toContainText('mod_squall dismissed a report on Drain Dragon v1');
    await expect(log.locator('.mod-log-entry')).toHaveCount(1);
    const world = fake.world;
    world.log.push({
      id: 2,
      at: Date.now() - 1000,
      action: 'user_banned',
      actor: { id: 'm', handle: 'mod_ripple' },
      target: { type: 'user', id: 'u-suds' },
      tank: null,
      user: { id: 'u-suds', handle: 'suds_lord' },
      note: 'Spam.',
      undone: null,
    });
    await cards(page).nth(1).click();
    await cards(page).nth(0).click();
    await expect(log.locator('.mod-log-entry')).toHaveCount(2);
    await expect(log.locator('.mod-log-entry').nth(0)).toContainText('mod_ripple banned suds_lord');
    await expect(log.locator('.mod-log-entry').nth(0)).toContainText('“Spam.”');
    await expect(log.locator('.mod-log-entry').nth(1)).toContainText('mod_squall');
    // It asked for this tank and its publisher.
    expect(
      fake.calls.some((c) => c.path === '/moderation/log?tank=tank-dragon&publisher=u-suds'),
    ).toBe(true);
  });

  test('a tank with nothing in the log says so', async ({ page }) => {
    await open(page);
    await cards(page).nth(1).click();
    await expect(page.getByTestId('moderation-log-empty')).toBeVisible();
  });

  test('older entries are asked for when there are more', async ({ page }) => {
    const world = sampleWorld();
    world.logPageSize = 2;
    for (let i = 2; i <= 5; i++)
      world.log.push({
        ...world.log[0],
        id: i,
        at: Date.now() - (6 - i) * 1000,
        action: 'report_dismissed',
        actor: { id: 'm', handle: `mod_${i}` },
      });
    await open(page, ACCOUNTS.moderator, world);
    const entries = page.getByTestId('moderation-log').locator('.mod-log-entry');
    await expect(entries).toHaveCount(2);
    await expect(entries.nth(0)).toContainText('mod_5');
    await page.getByRole('button', { name: 'Show older' }).click();
    await expect(entries).toHaveCount(4);
    await page.getByRole('button', { name: 'Show older' }).click();
    await expect(entries).toHaveCount(5);
    await expect(entries.nth(4)).toContainText('mod_squall');
    await expect(page.getByRole('button', { name: 'Show older' })).toHaveCount(0);
  });
});

test.describe('the actions', () => {
  test('dismissing needs no reason, closes the reports and moves to the next tank', async ({
    page,
  }) => {
    const fake = await open(page);
    await page.getByTestId('action-dismiss').click();
    await expect(page.getByTestId('moderation-flash')).toHaveText(
      'Dismissed the reports on Drain Dragon.',
    );
    await expect(cards(page)).toHaveCount(1);
    await expect(page.getByTestId('detail-name')).toHaveText('Sponge Siege');
    expect(fake.calls.filter((c) => c.method === 'POST')).toEqual([
      { method: 'POST', path: '/moderation/tanks/tank-dragon/dismiss', body: {} },
    ]);
    expect(fake.world.tanks[0].removed).toBeNull();
    expect(fake.world.tanks[0].reports.every((r) => r.handled === 'dismissed')).toBe(true);
  });

  test('removing needs a written reason, which goes to the server and the log', async ({
    page,
  }) => {
    const fake = await open(page);
    await page.getByTestId('action-remove').click();
    const dialog = page.getByRole('dialog', { name: 'Remove Drain Dragon' });
    await expect(dialog).toBeVisible();
    // Without a reason nothing is sent.
    await dialog.getByRole('button', { name: 'Remove tank' }).click();
    await expect(dialog.getByTestId('reason-problem')).toHaveText('Write a reason.');
    await dialog.getByLabel('Reason').fill('   ');
    await dialog.getByRole('button', { name: 'Remove tank' }).click();
    await expect(dialog.getByTestId('reason-problem')).toHaveText('Write a reason.');
    expect(fake.calls.filter((c) => c.method === 'POST')).toHaveLength(0);

    await dialog.getByLabel('Reason').fill('  Copied from another tank.  ');
    await dialog.getByRole('button', { name: 'Remove tank' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByTestId('moderation-flash')).toHaveText('Removed Drain Dragon.');
    await expect(cards(page)).toHaveCount(1);
    expect(fake.calls.filter((c) => c.method === 'POST')).toEqual([
      {
        method: 'POST',
        path: '/moderation/tanks/tank-dragon/remove',
        body: { reason: 'Copied from another tank.' },
      },
    ]);
    expect(fake.world.tanks[0].removed).not.toBeNull();
    expect(fake.world.log.map((e) => e.action)).toContain('tank_removed');
    expect(fake.world.log.find((e) => e.action === 'tank_removed')!.note).toBe(
      'Copied from another tank.',
    );
  });

  test('a reason that is too long or not plain text is refused before the call', async ({
    page,
  }) => {
    const fake = await open(page);
    await page.getByTestId('action-remove').click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Reason').fill('x'.repeat(501));
    await dialog.getByRole('button', { name: 'Remove tank' }).click();
    await expect(dialog.getByTestId('reason-problem')).toContainText('at most 500');
    await dialog.getByLabel('Reason').fill('bad​text');
    await dialog.getByRole('button', { name: 'Remove tank' }).click();
    await expect(dialog.getByTestId('reason-problem')).toHaveText('A reason is plain text.');
    expect(fake.calls.filter((c) => c.method === 'POST')).toHaveLength(0);
  });

  test('cancelling the window changes nothing', async ({ page }) => {
    const fake = await open(page);
    await page.getByTestId('action-remove').click();
    await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await page.getByTestId('action-ban').click();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(fake.calls.filter((c) => c.method === 'POST')).toHaveLength(0);
    await expect(cards(page)).toHaveCount(2);
  });

  test('banning needs a written reason and names the publisher', async ({ page }) => {
    const fake = await open(page);
    await expect(page.getByTestId('action-ban')).toHaveText('Ban suds_lord');
    await page.getByTestId('action-ban').click();
    const dialog = page.getByRole('dialog', { name: 'Ban suds_lord' });
    await dialog.getByRole('button', { name: 'Ban suds_lord' }).click();
    await expect(dialog.getByTestId('reason-problem')).toHaveText('Write a reason.');
    await dialog.getByLabel('Reason').fill('Posts only spam.');
    await dialog.getByRole('button', { name: 'Ban suds_lord' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByTestId('moderation-flash')).toHaveText('Banned suds_lord.');
    expect(fake.calls.filter((c) => c.method === 'POST')).toEqual([
      {
        method: 'POST',
        path: '/moderation/accounts/u-suds/ban',
        body: { reason: 'Posts only spam.' },
      },
    ]);
    expect(fake.world.log.find((e) => e.action === 'user_banned')!.note).toBe('Posts only spam.');
    // A ban does not hand the reports in: the tank is still in the inbox.
    await expect(cards(page)).toHaveCount(2);
  });

  test('banning an account that is already banned says so in the window', async ({ page }) => {
    const fake = await open(page);
    fake.world.tanks[0].publisher.banned = true;
    await page.getByTestId('action-ban').click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Reason').fill('Again.');
    await dialog.getByRole('button', { name: 'Ban suds_lord' }).click();
    await expect(dialog.getByTestId('reason-problem')).toHaveText(
      'This account is already banned.',
    );
    await expect(dialog).toBeVisible();
  });

  test('a deleted publisher cannot be banned', async ({ page }) => {
    await open(page);
    await cards(page).nth(1).click();
    await expect(page.getByTestId('action-ban')).toBeDisabled();
    await expect(page.getByTestId('action-ban')).toHaveText('Ban deleted user');
  });

  test('a tank someone else handled meanwhile is said so, and the inbox is read again', async ({
    page,
  }) => {
    const fake = await open(page);
    await expect(page.getByTestId('action-dismiss')).toBeEnabled();
    for (const report of fake.world.tanks[0].reports) report.handled = 'dismissed';
    await page.getByTestId('action-dismiss').click();
    await expect(page.getByTestId('moderation-flash')).toContainText('someone handled it');
    await expect(cards(page)).toHaveCount(1);
    await expect(page.getByTestId('detail-name')).toHaveText('Sponge Siege');
  });

  test('opening another tank while an action runs keeps that tank on show', async ({ page }) => {
    await open(page);
    await expect(page.getByTestId('action-dismiss')).toBeEnabled();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    await page.route('**/moderation/tanks/tank-dragon/dismiss', async (route) => {
      await gate;
      await route.fallback();
    });
    await page.getByTestId('action-dismiss').click();
    await cards(page).nth(1).click();
    await expect(page.getByTestId('detail-name')).toHaveText('Sponge Siege');
    release();
    // The dismissal arrives: the list is read again, and the tank on show is still the one chosen.
    await expect(page.getByTestId('moderation-flash')).toHaveText(
      'Dismissed the reports on Drain Dragon.',
    );
    await expect(cards(page)).toHaveCount(1);
    await expect(page.getByTestId('detail-name')).toHaveText('Sponge Siege');
  });

  test('a read again that fails says that what is shown may be out of date', async ({ page }) => {
    const fake = await open(page);
    await expect(page.getByTestId('action-ban')).toBeEnabled();
    fake.world.tanks[0].publisher.banned = true;
    await page.route(/\/moderation\/tanks\/tank-dragon$/, (route) => route.abort());
    await page.getByTestId('action-ban').click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Reason').fill('Again.');
    await dialog.getByRole('button', { name: 'Ban suds_lord' }).click();
    await expect(dialog.getByTestId('reason-problem')).toHaveText(
      'This account is already banned.',
    );
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByTestId('detail-problem')).toContainText('may be out of date');
  });
});

test.describe('the server decides, every time', () => {
  test('a login that ended while the page was open shows the login at the next action', async ({
    page,
  }) => {
    const fake = await open(page);
    await expect(page.getByTestId('action-dismiss')).toBeEnabled();
    await expect(page.getByTestId('moderation-log')).toContainText('mod_squall');
    fake.account = null;
    await page.getByTestId('action-dismiss').click();
    await expect(page.getByTestId('moderation-logged-out')).toBeVisible();
    await expect(page.getByTestId('moderation-queue')).toHaveCount(0);
  });

  test('powers that paused while the page was open show the re-login, and the action did not happen', async ({
    page,
  }) => {
    const fake = await open(page);
    await expect(page.getByTestId('action-remove')).toBeEnabled();
    await expect(page.getByTestId('moderation-log')).toContainText('mod_squall');
    fake.account = ACCOUNTS.loginTooOld;
    await page.getByTestId('action-remove').click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Reason').fill('Copied.');
    await dialog.getByRole('button', { name: 'Remove tank' }).click();
    await expect(page.getByTestId('moderation-paused')).toBeVisible();
    await expect(page.getByTestId('moderation-queue')).toHaveCount(0);
    expect(fake.world.tanks[0].removed).toBeNull();
  });

  test('an account that became banned loses the page at the next read', async ({ page }) => {
    const fake = await open(page);
    await expect(page.getByTestId('moderation-log')).toContainText('mod_squall');
    fake.account = ACCOUNTS.bannedModerator;
    await cards(page).nth(1).click();
    await expect(page.getByTestId('moderation-not-for-you')).toBeVisible();
  });
});

test.describe('a phone held upright', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('shows the inbox, then the tank with a way back, and never scrolls sideways', async ({
    page,
  }) => {
    await open(page);
    await expect(cards(page).first()).toBeVisible();
    await expect(detail(page)).toBeHidden();
    const sideways = () =>
      page.locator('main.mod-page').evaluate((node) => node.scrollWidth > node.clientWidth);
    expect(await sideways()).toBe(false);

    await cards(page).first().click();
    await expect(page.getByTestId('detail-name')).toBeVisible();
    await expect(page.getByTestId('moderation-log')).toBeVisible();
    await expect(cards(page).first()).toBeHidden();
    expect(await sideways()).toBe(false);
    for (const id of ['action-remove', 'action-dismiss', 'action-ban'])
      expect((await page.getByTestId(id).boundingBox())!.height).toBeGreaterThanOrEqual(44);

    await page.getByRole('button', { name: 'Back to the inbox' }).click();
    await expect(cards(page).first()).toBeVisible();
    await expect(detail(page)).toBeHidden();
  });

  test('an empty inbox still says so', async ({ page }) => {
    const world = sampleWorld();
    world.tanks = [];
    await open(page, ACCOUNTS.moderator, world);
    await expect(page.getByTestId('inbox-empty')).toBeVisible();
    await expect(page.getByTestId('inbox-empty')).toContainText('Nothing to handle');
  });

  test('the reason window fits the screen', async ({ page }) => {
    await open(page);
    await cards(page).first().click();
    await page.getByTestId('action-remove').click();
    const box = (await page.getByRole('dialog').boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(390);
    expect(box.y + box.height).toBeLessThanOrEqual(844);
  });
});
