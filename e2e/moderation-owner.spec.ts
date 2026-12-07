import { expect, test, type Page } from '@playwright/test';
import { ACCOUNTS, fakeModeration } from './helpers/moderation-fake';
import { ownerWorld } from './helpers/moderation-world';

// The owner's part of the page (decisions 74, 112, 125, 152): the moderators, finding an account by
// its Discord id, appointing, erasing, restoring one tank, undoing a moderator's period, and the
// server settings. Everything here is the server's to refuse to anyone else; the fake does so too.

const FOAM_DISCORD_ID = '123456789012345678';

async function openOwner(page: Page) {
  const fake = await fakeModeration(page, ACCOUNTS.owner, ownerWorld());
  await page.goto('/moderation');
  await page.getByRole('tab', { name: 'Owner' }).click();
  await expect(page.getByTestId('owner-overview')).toBeVisible();
  return fake;
}

const posts = (fake: Awaited<ReturnType<typeof openOwner>>) =>
  fake.calls.filter((c) => c.method === 'POST' || c.method === 'PUT');

/** A time as a datetime-local field takes it, in the browser's zone (the test's zone is the same). */
const local = (at: number) => {
  const d = new Date(at);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

test.describe('the moderators', () => {
  test('are listed with when they were appointed', async ({ page }) => {
    await openOwner(page);
    await expect(page.getByTestId('owner-moderators')).toContainText('Moderators · 1');
    const row = page.getByTestId('owner-moderator');
    await expect(row).toHaveCount(1);
    await expect(row).toContainText('mod_squall');
    await expect(row).toContainText('Appointed');
  });

  test('a moderator’s name opens their page, with a way back', async ({ page }) => {
    await openOwner(page);
    await page.getByTestId('owner-moderator').getByTestId('user-pill').click();
    await expect(page.getByTestId('user-name')).toHaveText('mod_squall');
    await expect(page.getByTestId('action-remove-moderator')).toBeVisible();
    await expect(page.getByTestId('action-undo-period')).toBeVisible();
    await expect(page.getByTestId('action-appoint')).toHaveCount(0);
    await page.getByRole('button', { name: 'Back' }).click();
    await expect(page.getByTestId('owner-overview')).toBeVisible();
  });

  test('one can be removed from the list', async ({ page }) => {
    const fake = await openOwner(page);
    await page.getByTestId('owner-remove-moderator').click();
    await expect(page.getByTestId('owner-note')).toHaveText(
      'mod_squall is not a moderator any more.',
    );
    await expect(page.getByTestId('owner-moderators-empty')).toBeVisible();
    expect(posts(fake)).toEqual([
      { method: 'POST', path: '/moderation/accounts/u-squall/remove-moderator', body: {} },
    ]);
    expect(fake.world.log.at(-1)).toMatchObject({ action: 'moderator_removed' });
  });
});

test.describe('finding an account by its Discord id', () => {
  test('the id must be digits; nothing is sent otherwise', async ({ page }) => {
    const fake = await openOwner(page);
    await page.getByTestId('owner-find-go').click();
    await expect(page.getByTestId('owner-find-problem')).toHaveText('Write the Discord id.');
    await page.getByLabel('Discord id').fill('alice#1234');
    await page.getByTestId('owner-find-go').click();
    await expect(page.getByTestId('owner-find-problem')).toHaveText('A Discord id is digits only.');
    expect(posts(fake)).toHaveLength(0);
  });

  test('an unknown id says so', async ({ page }) => {
    await openOwner(page);
    await page.getByLabel('Discord id').fill('999');
    await page.getByTestId('owner-find-go').click();
    await expect(page.getByTestId('owner-find-problem')).toContainText(
      'No account has this Discord id.',
    );
    await expect(page.getByTestId('owner-find-problem')).toContainText('erased');
  });

  test('a found account opens its page; the Discord id went in the body, never an address', async ({
    page,
  }) => {
    const fake = await openOwner(page);
    await page.getByLabel('Discord id').fill(`  ${FOAM_DISCORD_ID} `);
    await page.getByTestId('owner-find-go').click();
    await expect(page.getByTestId('user-name')).toHaveText('foamfan');
    expect(posts(fake)).toEqual([
      {
        method: 'POST',
        path: '/moderation/accounts/find-by-discord-id',
        body: { discordId: FOAM_DISCORD_ID },
      },
    ]);
    expect(fake.calls.some((c) => c.path.includes(FOAM_DISCORD_ID))).toBe(false);
    expect(page.url()).not.toContain(FOAM_DISCORD_ID);
  });
});

test.describe('appointing and erasing', () => {
  async function findFoam(page: Page) {
    await page.getByLabel('Discord id').fill(FOAM_DISCORD_ID);
    await page.getByTestId('owner-find-go').click();
    await expect(page.getByTestId('user-name')).toHaveText('foamfan');
  }

  test('an account is appointed from its page and then listed', async ({ page }) => {
    const fake = await openOwner(page);
    await findFoam(page);
    await page.getByTestId('action-appoint').click();
    await expect(page.getByTestId('user-note')).toHaveText('foamfan is a moderator now.');
    await expect(page.getByTestId('action-remove-moderator')).toBeVisible();
    expect(posts(fake).at(-1)).toEqual({
      method: 'POST',
      path: '/moderation/accounts/u-foam/appoint-moderator',
      body: {},
    });
    await page.getByRole('button', { name: 'Back' }).click();
    await expect(page.getByTestId('owner-moderators')).toContainText('Moderators · 2');
    await expect(page.getByTestId('owner-moderator').filter({ hasText: 'foamfan' })).toHaveCount(1);
  });

  test('appointing one who is a moderator already is said in words', async ({ page }) => {
    const fake = await openOwner(page);
    await findFoam(page);
    fake.world.extraUsers!.find((u) => u.id === 'u-foam')!.role = 'moderator';
    await page.getByTestId('action-appoint').click();
    await expect(page.getByTestId('user-problem')).toHaveText(
      'This account is a moderator already.',
    );
  });

  test('an erasure may have a reason, and leaves a deleted account', async ({ page }) => {
    const fake = await openOwner(page);
    await findFoam(page);
    await page.getByTestId('action-erase').click();
    const dialog = page.getByRole('dialog', { name: 'Erase foamfan' });
    await expect(dialog).toContainText('cannot come back');
    await dialog.getByLabel('Reason').fill('  Asked on Discord.  ');
    // The name must be typed: nothing is sent before.
    await dialog.getByRole('button', { name: 'Erase account' }).click();
    await expect(dialog.getByTestId('reason-problem')).toHaveText('Type “foamfan” to confirm.');
    await dialog.getByLabel('Type foamfan to confirm').fill('foamfa');
    await dialog.getByRole('button', { name: 'Erase account' }).click();
    await expect(dialog.getByTestId('reason-problem')).toHaveText('Type “foamfan” to confirm.');
    expect(posts(fake).filter((c) => c.path.endsWith('/erase'))).toHaveLength(0);
    await dialog.getByLabel('Type foamfan to confirm').fill(' foamfan ');
    await dialog.getByRole('button', { name: 'Erase account' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByTestId('user-note')).toHaveText('Erased the account of foamfan.');
    await expect(page.getByTestId('user-name')).toHaveText('deleted user');
    await expect(page.getByTestId('moderation-user')).toContainText('Account deleted');
    expect(posts(fake).at(-1)).toEqual({
      method: 'POST',
      path: '/moderation/accounts/u-foam/erase',
      body: { reason: 'Asked on Discord.' },
    });
    expect(fake.world.log.at(-1)).toMatchObject({
      action: 'account_erased',
      note: 'Asked on Discord.',
    });
    // Its Discord id finds nothing any more.
    await page.getByRole('button', { name: 'Back' }).click();
    await page.getByLabel('Discord id').fill(FOAM_DISCORD_ID);
    await page.getByTestId('owner-find-go').click();
    await expect(page.getByTestId('owner-find-problem')).toContainText(
      'No account has this Discord id.',
    );
  });

  test('an erasure without a reason sends none; cancelling sends nothing', async ({ page }) => {
    const fake = await openOwner(page);
    await findFoam(page);
    await page.getByTestId('action-erase').click();
    await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click();
    expect(posts(fake).filter((c) => c.path.endsWith('/erase'))).toHaveLength(0);
    await page.getByTestId('action-erase').click();
    await page.getByLabel('Type foamfan to confirm').fill('foamfan');
    await page.getByRole('dialog').getByRole('button', { name: 'Erase account' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(posts(fake).at(-1)?.body).toEqual({});
  });
});

test.describe('restoring a tank', () => {
  test('is on the page of the one who published it, for the owner only', async ({ page }) => {
    const fake = await fakeModeration(page, ACCOUNTS.owner, ownerWorld());
    await page.goto('/moderation');
    await expect(page.getByTestId('moderation-queue')).toBeVisible();
    await page.getByTestId('detail-publisher').getByTestId('user-pill').click();
    await expect(page.getByTestId('chip-removed')).toHaveText('1 tank removed');
    await page.getByTestId('action-restore').click();
    await expect(page.getByTestId('user-note')).toHaveText('Restored Old Soap.');
    expect(posts(fake)).toEqual([
      { method: 'POST', path: '/moderation/tanks/tank-old/restore', body: {} },
    ]);
    await expect(page.getByTestId('chip-removed')).toHaveText('0 tanks removed');
    await expect(page.getByTestId('user-removed-empty')).toBeVisible();
    expect(fake.world.tanks.find((t) => t.id === 'tank-old')!.removed).toBeNull();
  });

  test('a moderator has no restore button', async ({ page }) => {
    await fakeModeration(page, ACCOUNTS.moderator, ownerWorld());
    await page.goto('/moderation');
    await page.getByTestId('detail-publisher').getByTestId('user-pill').click();
    await expect(page.getByTestId('user-removed')).toHaveCount(1);
    await expect(page.getByTestId('action-restore')).toHaveCount(0);
    await expect(page.getByTestId('owner-actions')).toHaveCount(0);
  });
});

test.describe('undoing a moderator’s period', () => {
  async function openSquall(page: Page) {
    const fake = await openOwner(page);
    await page.getByTestId('owner-moderator').getByTestId('user-pill').click();
    await expect(page.getByTestId('user-name')).toHaveText('mod_squall');
    await page.getByTestId('action-undo-period').click();
    return { fake, dialog: page.getByRole('dialog', { name: 'Undo what mod_squall did' }) };
  }

  test('starts with the last day, which holds nothing to undo', async ({ page }) => {
    const { fake, dialog } = await openSquall(page);
    await expect(dialog.getByLabel('From')).not.toHaveValue('');
    await expect(dialog.getByLabel('To')).not.toHaveValue('');
    await dialog.getByRole('button', { name: 'Undo this period' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByTestId('user-note')).toHaveText('Undid 0 entries; 0 tanks restored.');
    const call = posts(fake)[0];
    expect(call.path).toBe('/moderation/accounts/u-squall/undo-period');
    const body = call.body as { from: number; to: number };
    expect(body.to - body.from).toBeGreaterThan(23 * 3_600_000);
    expect(body.to - body.from).toBeLessThan(25 * 3_600_000);
  });

  test('the times typed are in the owner’s zone, and the end includes its whole minute', async ({
    browser,
  }) => {
    // Amsterdam in January is UTC+1.
    const context = await browser.newContext({ timezoneId: 'Europe/Amsterdam' });
    const page = await context.newPage();
    const { fake, dialog } = await openSquall(page);
    await dialog.getByLabel('From').fill('2026-01-15T10:00');
    await dialog.getByLabel('To').fill('2026-01-15T12:30');
    await dialog.getByRole('button', { name: 'Undo this period' }).click();
    await expect(dialog).toHaveCount(0);
    expect(posts(fake)[0].body).toEqual({
      from: Date.UTC(2026, 0, 15, 9, 0),
      to: Date.UTC(2026, 0, 15, 11, 30) + 59_999,
    });
    await context.close();
  });

  test('a moderator who was removed can still have their period undone', async ({ page }) => {
    const fake = await openOwner(page);
    await page.getByTestId('owner-remove-moderator').click();
    await expect(page.getByTestId('owner-moderators-empty')).toBeVisible();
    // Their page is found by their Discord id; they are a player now, and the button is still there.
    await page.getByLabel('Discord id').fill('555000111222333444');
    await page.getByTestId('owner-find-go').click();
    await expect(page.getByTestId('user-name')).toHaveText('mod_squall');
    await expect(page.getByTestId('action-undo-period')).toHaveText('Undo what they did…');
    await page.getByTestId('action-undo-period').click();
    const dialog = page.getByRole('dialog', { name: 'Undo what mod_squall did' });
    await dialog.getByLabel('From').fill(local(Date.now() - 200 * 24 * 3_600_000));
    await dialog.getByRole('button', { name: 'Undo this period' }).click();
    await expect(page.getByTestId('user-note')).toHaveText('Undid 1 entry; 1 tank restored.');
    expect(fake.world.tanks.find((t) => t.id === 'tank-old')!.removed).toBeNull();
  });

  test('a long period puts back what the moderator removed', async ({ page }) => {
    const { fake, dialog } = await openSquall(page);
    await dialog.getByLabel('From').fill(local(Date.now() - 200 * 24 * 3_600_000));
    await dialog.getByRole('button', { name: 'Undo this period' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByTestId('user-note')).toHaveText('Undid 1 entry; 1 tank restored.');
    expect(fake.world.tanks.find((t) => t.id === 'tank-old')!.removed).toBeNull();
    // The log keeps the line and marks it; one more line says who undid what.
    expect(fake.world.log.find((e) => e.action === 'tank_removed')!.undone).not.toBeNull();
    expect(fake.world.log.at(-1)).toMatchObject({ action: 'period_undone' });
  });

  test('a start after the end is refused before the call', async ({ page }) => {
    const { fake, dialog } = await openSquall(page);
    await dialog.getByLabel('From').fill(local(Date.now() + 2 * 24 * 3_600_000));
    await dialog.getByRole('button', { name: 'Undo this period' }).click();
    await expect(dialog.getByTestId('period-problem')).toHaveText('The start is after the end.');
    await dialog.getByLabel('From').fill('');
    await dialog.getByRole('button', { name: 'Undo this period' }).click();
    await expect(dialog.getByTestId('period-problem')).toHaveText(
      'Choose a start and an end time.',
    );
    expect(posts(fake)).toHaveLength(0);
  });
});

test.describe('the server settings', () => {
  test('show each with its description, its value and its bounds', async ({ page }) => {
    await openOwner(page);
    const rows = page.getByTestId('owner-setting');
    await expect(rows).toHaveCount(2);
    await expect(rows.nth(0)).toContainText('Publishes per day');
    await expect(rows.nth(0)).toContainText('Now 10 · default 10 · from 1 to 1000');
    await expect(rows.nth(1)).toContainText('Tanks per tier in the weekly pack');
    await expect(rows.nth(1)).toContainText('from 1 to 50');
    await expect(rows.nth(0).getByLabel('Publishes per day')).toHaveValue('10');
    await expect(rows.nth(0).getByTestId('setting-save')).toBeDisabled();
  });

  test('a new number is saved, and the page shows what the server has now', async ({ page }) => {
    const fake = await openOwner(page);
    const row = page.getByTestId('owner-setting').nth(0);
    await row.getByLabel('Publishes per day').fill(' 25 ');
    await row.getByTestId('setting-save').click();
    await expect(row.getByTestId('setting-note')).toHaveText('Saved.');
    await expect(row).toContainText('Now 25 · default 10');
    await expect(row).toContainText('changed');
    expect(posts(fake)).toEqual([
      { method: 'PUT', path: '/moderation/settings/publishes-per-day', body: { value: 25 } },
    ]);
    expect(fake.world.settings![0].value).toBe(25);
    await expect(row.getByTestId('setting-save')).toBeDisabled();
  });

  test('a number that is not whole or out of bounds is refused before the call', async ({
    page,
  }) => {
    const fake = await openOwner(page);
    const row = page.getByTestId('owner-setting').nth(1);
    const field = row.getByLabel('Tanks per tier in the weekly pack');
    await field.fill('abc');
    await row.getByTestId('setting-save').click();
    await expect(row.getByTestId('setting-problem')).toHaveText('Write a whole number.');
    await field.fill('0');
    await row.getByTestId('setting-save').click();
    await expect(row.getByTestId('setting-problem')).toHaveText('The number is from 1 to 50.');
    await field.fill('51');
    await row.getByTestId('setting-save').click();
    await expect(row.getByTestId('setting-problem')).toHaveText('The number is from 1 to 50.');
    expect(posts(fake)).toHaveLength(0);
  });

  test('a number the server refuses is said, and nothing changes', async ({ page }) => {
    const fake = await openOwner(page);
    // The server's bounds are narrower than the page was told (a setting changed meanwhile).
    fake.world.settings![0].max = 20;
    const row = page.getByTestId('owner-setting').nth(0);
    await row.getByLabel('Publishes per day').fill('500');
    await row.getByTestId('setting-save').click();
    await expect(row.getByTestId('setting-problem')).toContainText('did not take that number');
    expect(fake.world.settings![0].value).toBe(10);
  });
});

test.describe('the server decides, every time', () => {
  test('a login that ended shows the login at the next action', async ({ page }) => {
    const fake = await openOwner(page);
    await expect(page.getByTestId('owner-setting')).toHaveCount(2);
    fake.account = null;
    const row = page.getByTestId('owner-setting').nth(0);
    await row.getByLabel('Publishes per day').fill('25');
    await row.getByTestId('setting-save').click();
    await expect(page.getByTestId('moderation-logged-out')).toBeVisible();
    expect(fake.world.settings![0].value).toBe(10);
  });

  test('a moderator is refused every call the owner makes', async ({ page }) => {
    await fakeModeration(page, ACCOUNTS.moderator, ownerWorld());
    await page.goto('/moderation');
    await expect(page.getByTestId('moderation-queue')).toBeVisible();
    // The page offers none of it; the server would answer 403 to each if it were asked.
    const answers = await page.evaluate(async () => {
      const base = 'https://api-soaptank.wijma.cloud';
      const call = async (method: string, path: string, body?: unknown) =>
        (
          await fetch(base + path, {
            method,
            credentials: 'include',
            headers: body === undefined ? {} : { 'content-type': 'application/json' },
            body: body === undefined ? undefined : JSON.stringify(body),
          })
        ).status;
      return [
        await call('GET', '/moderation/moderators'),
        await call('GET', '/moderation/settings'),
        await call('PUT', '/moderation/settings/publishes-per-day', { value: 99 }),
        await call('POST', '/moderation/accounts/u-foam/appoint-moderator', {}),
        await call('POST', '/moderation/accounts/find-by-discord-id', { discordId: '1' }),
        await call('POST', '/moderation/accounts/u-foam/erase', {}),
        await call('POST', '/moderation/tanks/tank-old/restore', {}),
        await call('POST', '/moderation/bans/1/remove', {}),
      ];
    });
    expect(answers).toEqual([403, 403, 403, 403, 403, 403, 403, 403]);
  });
});

test.describe('a phone held upright', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('the owner tab fits, and its buttons and fields are big enough to press', async ({
    page,
  }) => {
    await openOwner(page);
    const sideways = () =>
      page.locator('main.mod-page').evaluate((node) => node.scrollWidth > node.clientWidth);
    expect(await sideways()).toBe(false);
    for (const locator of [
      page.getByTestId('owner-remove-moderator'),
      page.getByTestId('owner-find-go'),
      page.getByTestId('setting-save').first(),
    ])
      expect((await locator.boundingBox())!.height).toBeGreaterThanOrEqual(34);
    await page.getByLabel('Discord id').fill(FOAM_DISCORD_ID);
    await page.getByTestId('owner-find-go').click();
    await expect(page.getByTestId('user-name')).toHaveText('foamfan');
    expect(await sideways()).toBe(false);
    await page.getByTestId('action-erase').click();
    const box = (await page.getByRole('dialog').boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(390);
  });
});
