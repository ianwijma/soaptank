import { expect, test, type Page, type Request } from '@playwright/test';
import { waitForMainMenu } from './helpers/main-menu';

// The Feedback dialog, level 1 (docs/feedback-plan.md, section 9): text reports. The game's own
// site key answer, Cloudflare Turnstile and the backend's `POST /api/feedback` are all answered
// here, at the network, so nothing leaves the test.

const FEEDBACK_API = /^https:\/\/api-soaptank\.wijma\.cloud\/api\/feedback$/;
const TURNSTILE = /^https:\/\/challenges\.cloudflare\.com\/turnstile\//;
const CONSENT =
  'Sends your message, a picture of the game, your save and details about the game and your device (browser, screen, settings) to a private GitHub repository, so the maintainer can fix things. GitHub stores it for us. We do not ask for your name or email. Do not write personal details in the message. After sending, you see a report number; quote it to ask us to delete your report.';

/** A Turnstile stand-in: every check passes at once with the same token. */
const FAKE_TURNSTILE = `window.turnstile = {
  render(container, options) { window.__turnstile = options; window.__turnstileKey = options.sitekey; return 'w' + Math.random(); },
  execute() { setTimeout(() => window.__turnstile.callback('test-token'), 0); },
  reset() {}, remove() {},
};`;

async function withSiteKey(page: Page) {
  await page.route('**/feedback-config', (route) =>
    route.fulfill({ json: { turnstileSiteKey: 'test-site-key' } }),
  );
  await page.route(TURNSTILE, (route) =>
    route.fulfill({ contentType: 'application/javascript', body: FAKE_TURNSTILE }),
  );
}

/** Answers each send with the next answer of the list; returns the requests it saw. */
async function backend(page: Page, answers: { status: number; body: unknown }[]) {
  const seen: Request[] = [];
  await page.route(FEEDBACK_API, (route) => {
    seen.push(route.request());
    const answer = answers.shift() ?? { status: 500, body: { error: 'x' } };
    return route.fulfill({
      status: answer.status,
      json: answer.body,
      headers: { 'Access-Control-Allow-Origin': '*' },
    });
  });
  return seen;
}

/** One field of a multipart body. */
function field(request: Request, name: string): string | null {
  const body = request.postDataBuffer()?.toString('utf8') ?? '';
  const match = new RegExp(`name="${name}"\\r\\n\\r\\n([\\s\\S]*?)\\r\\n--`).exec(body);
  return match ? match[1] : null;
}

async function toMenu(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Play' }).click();
  await waitForMainMenu(page);
}

async function openFromMenu(page: Page) {
  await toMenu(page);
  await page.getByRole('button', { name: 'Feedback', exact: true }).click();
  return page.getByRole('dialog', { name: 'Feedback', exact: true });
}

async function pauseRun(page: Page) {
  await toMenu(page);
  await page.getByRole('button', { name: 'Enemy sources', exact: true }).click();
  await page
    .getByRole('dialog', { name: 'Enemy sources' })
    .getByRole('button', { name: 'PLAY', exact: true })
    .click();
  await expect(page.locator('.game-canvas canvas')).toBeVisible();
  await page.getByRole('button', { name: 'Pause game' }).click();
  const paused = page.getByRole('dialog', { name: 'Paused', exact: true });
  await expect(paused).toBeVisible();
  return paused;
}

test('from the menu: two panes, optional category, consent, and a sent report', async ({
  page,
}) => {
  await withSiteKey(page);
  const seen = await backend(page, [{ status: 201, body: { issue: 1234 } }]);
  const dialog = await openFromMenu(page);
  await expect(dialog).toBeVisible();
  // Never over the game: the menu's button is the menu's own.
  const message = dialog.getByRole('textbox', { name: 'Your message' });
  const sentWith = dialog.getByRole('list', { name: 'Sent with your message' });
  const [left, right] = [await message.boundingBox(), await sentWith.boundingBox()];
  expect(right!.x).toBeGreaterThan(left!.x + left!.width);
  // Level 1 sends the game details only; the list names nothing it does not send.
  await expect(sentWith.getByRole('listitem')).toHaveCount(1);
  await expect(sentWith).toContainText('Game details');
  await expect(sentWith).not.toContainText('Screenshot');
  await expect(dialog.getByText(CONSENT)).toBeVisible();
  await expect(dialog.getByRole('link', { name: 'Privacy' })).toHaveAttribute('href', '/privacy');
  await expect(dialog.getByText('0 / 2,000')).toBeVisible();
  const send = dialog.getByRole('button', { name: 'SEND', exact: true });
  await expect(send).toBeDisabled();
  // None picked at first; a second press takes the pick back.
  const categories = dialog.getByRole('group', { name: 'Category (optional)' });
  for (const name of ['Bug', 'Idea', 'Other'])
    await expect(categories.getByRole('button', { name })).toHaveAttribute('aria-pressed', 'false');
  await categories.getByRole('button', { name: 'Bug' }).click();
  await categories.getByRole('button', { name: 'Idea' }).click();
  await expect(categories.getByRole('button', { name: 'Idea' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(categories.getByRole('button', { name: 'Bug' })).toHaveAttribute(
    'aria-pressed',
    'false',
  );
  await message.fill('  The sound cuts out after the second field.  ');
  await expect(dialog.getByText('46 / 2,000')).toBeVisible();
  await send.click();

  await expect(dialog.getByText('Thank you. Your report was sent.')).toBeVisible();
  await expect(dialog.getByTestId('feedback-report-number')).toHaveText('Report #1234');
  await expect(dialog.getByRole('button', { name: 'CLOSE', exact: true })).toBeFocused();
  await expect(
    dialog.getByText('Quote this number to ask us to delete your report.'),
  ).toBeVisible();
  expect(seen).toHaveLength(1);
  expect(field(seen[0]!, 'message')).toBe('The sound cuts out after the second field.');
  expect(field(seen[0]!, 'category')).toBe('idea');
  expect(field(seen[0]!, 'turnstileToken')).toBe('test-token');
  expect(await page.evaluate(() => (window as { __turnstileKey?: string }).__turnstileKey)).toBe(
    'test-site-key',
  );
  const details = JSON.parse(field(seen[0]!, 'details')!);
  expect(details.build.version).toMatch(/^\d+\.\d+\.\d+$/);
  expect(details.page).toEqual({ address: 'http://localhost:3101/', area: 'menu' });
  expect(details.settings.bindings.h5).toBeTruthy();
  expect(details.run).toBeUndefined();
  await dialog.getByRole('button', { name: 'CLOSE', exact: true }).click();
  await expect(dialog).toHaveCount(0);
});

test('from the pause panel: an error keeps the message, try again sends, the run stays paused', async ({
  page,
}) => {
  await withSiteKey(page);
  const seen = await backend(page, [
    { status: 502, body: { error: 'github_failed' } },
    { status: 201, body: { issue: 77 } },
  ]);
  const paused = await pauseRun(page);
  await paused.getByRole('button', { name: 'Feedback', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Feedback', exact: true });
  await expect(dialog).toBeVisible();
  // The pause menu waits under it, and does not close.
  await expect(page.locator('.pause-button-layer')).toHaveAttribute('data-pause-phase', 'menu');
  await dialog.getByRole('textbox', { name: 'Your message' }).fill('Stuck on the wall.');
  await dialog.getByRole('button', { name: 'SEND', exact: true }).click();

  await expect(dialog.getByText('Your report was not sent.')).toBeVisible();
  await expect(
    dialog.getByText('Something went wrong. Your message is still here. You can try again.'),
  ).toBeVisible();
  await expect(dialog.getByRole('textbox', { name: 'Your message' })).toHaveValue(
    'Stuck on the wall.',
  );
  await expect(dialog.getByRole('button', { name: 'Cancel', exact: true })).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'TRY AGAIN', exact: true })).toBeFocused();
  await dialog.getByRole('button', { name: 'TRY AGAIN', exact: true }).click();
  await expect(dialog.getByTestId('feedback-report-number')).toHaveText('Report #77');
  expect(seen).toHaveLength(2);
  const details = JSON.parse(field(seen[1]!, 'details')!);
  expect(details.page.area).toBe('game');
  expect(details.run.paused).toBe(true);
  // The run's details the plan lists (section 5) and the World has at hand.
  expect(details.run.level).toBe(0);
  expect(details.run.health).toBeGreaterThan(0);
  expect(details.run.mapPosition).toEqual({ x: expect.any(Number), y: expect.any(Number) });
  expect(details.run.frames).toBeGreaterThan(0);
  expect(field(seen[1]!, 'category')).toBeNull();

  await dialog.getByRole('button', { name: 'CLOSE', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  // Still paused after sending (decision 12).
  await expect(paused).toBeVisible();
  await expect(page.locator('.pause-button-layer')).toHaveAttribute('data-pause-phase', 'menu');
});

test('unavailable: no site key set, or the backend without its secrets (503)', async ({ page }) => {
  // No answer is faked for the site key: the game's own server has none set.
  const dialog = await openFromMenu(page);
  await expect(dialog.getByText('Feedback cannot be sent right now.')).toBeVisible();
  await expect(
    dialog.getByText(
      'The game cannot reach the feedback service. You can copy your message and send it later.',
    ),
  ).toBeVisible();
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await dialog.getByRole('textbox', { name: 'Your message' }).fill('Later, please.');
  await dialog.getByRole('button', { name: 'COPY TEXT', exact: true }).click();
  await expect
    .poll(() => page.evaluate(() => navigator.clipboard.readText()))
    .toBe('Later, please.');
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(dialog).toHaveCount(0);

  await withSiteKey(page);
  await backend(page, [{ status: 503, body: { error: 'feedback_unavailable' } }]);
  await page.getByRole('button', { name: 'Feedback', exact: true }).click();
  await dialog.getByRole('textbox', { name: 'Your message' }).fill('Hello.');
  await dialog.getByRole('button', { name: 'SEND', exact: true }).click();
  await expect(dialog.getByText('Feedback cannot be sent right now.')).toBeVisible();
  await expect(dialog.getByRole('textbox', { name: 'Your message' })).toHaveValue('Hello.');
});

/** Unavailable with its Copy text, the focus on that button, and Escape still closing. */
async function expectUnavailable(page: Page, message: string) {
  const dialog = page.getByRole('dialog', { name: 'Feedback', exact: true });
  await expect(dialog.getByText('Feedback cannot be sent right now.')).toBeVisible();
  await expect(dialog.getByRole('textbox', { name: 'Your message' })).toHaveValue(message);
  await expect(dialog.getByRole('button', { name: 'COPY TEXT', exact: true })).toBeFocused();
  for (let n = 0; n < 4; n++) {
    await page.keyboard.press('Tab');
    expect(await dialog.evaluate((node) => node.contains(document.activeElement))).toBe(true);
  }
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
}

test('a stalled site key answer does not lock the dialog: Send ends in Unavailable', async ({
  page,
}) => {
  // The game's own server never answers.
  await page.route('**/feedback-config', () => {});
  const dialog = await openFromMenu(page);
  await dialog.getByRole('textbox', { name: 'Your message' }).fill('Waiting forever?');
  await dialog.getByRole('button', { name: 'SEND', exact: true }).click();
  await expect(dialog.getByText('Feedback cannot be sent right now.')).toBeVisible({
    timeout: 15000,
  });
  await expectUnavailable(page, 'Waiting forever?');
});

test('a late "no site key" answer while typing moves the focus to Copy text', async ({ page }) => {
  await page.route('**/feedback-config', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1500));
    await route.fulfill({ json: { turnstileSiteKey: null } });
  });
  const dialog = await openFromMenu(page);
  const message = dialog.getByRole('textbox', { name: 'Your message' });
  await message.click();
  await page.keyboard.type('Half a sentence');
  await expect(message).toBeFocused();
  await expectUnavailable(page, 'Half a sentence');
});

test('Turnstile cannot be loaded, or the player is offline: Unavailable with Copy text', async ({
  page,
}) => {
  await page.route('**/feedback-config', (route) =>
    route.fulfill({ json: { turnstileSiteKey: 'test-site-key' } }),
  );
  await page.route(TURNSTILE, (route) => route.abort('internetdisconnected'));
  const seen = await backend(page, [{ status: 201, body: { issue: 1 } }]);
  let dialog = await openFromMenu(page);
  await dialog.getByRole('textbox', { name: 'Your message' }).fill('No script.');
  await dialog.getByRole('button', { name: 'SEND', exact: true }).click();
  await expectUnavailable(page, 'No script.');

  // Offline once the dialog has its key: the same, not Try again.
  await page.getByRole('button', { name: 'Feedback', exact: true }).click();
  dialog = page.getByRole('dialog', { name: 'Feedback', exact: true });
  await dialog.getByRole('textbox', { name: 'Your message' }).fill('Offline.');
  await page.context().setOffline(true);
  await dialog.getByRole('button', { name: 'SEND', exact: true }).click();
  await expectUnavailable(page, 'Offline.');
  await page.context().setOffline(false);
  expect(seen).toHaveLength(0);
});

test('the connection drops while Turnstile checks: Unavailable with Copy text, not Try again', async ({
  page,
}) => {
  await page.route('**/feedback-config', (route) =>
    route.fulfill({ json: { turnstileSiteKey: 'test-site-key' } }),
  );
  // This Turnstile loads and starts its check, but never answers by itself.
  await page.route(TURNSTILE, (route) =>
    route.fulfill({
      contentType: 'application/javascript',
      body: `window.turnstile = {
        render(container, options) { window.__turnstile = options; return 'w1'; },
        execute() { window.__turnstileStarted = true; },
        reset() {}, remove() {},
      };`,
    }),
  );
  const seen = await backend(page, [{ status: 201, body: { issue: 1 } }]);
  const dialog = await openFromMenu(page);
  await dialog.getByRole('textbox', { name: 'Your message' }).fill('Dropped.');
  await dialog.getByRole('button', { name: 'SEND', exact: true }).click();
  await expect
    .poll(() =>
      page.evaluate(() => (window as { __turnstileStarted?: boolean }).__turnstileStarted),
    )
    .toBe(true);
  await page.context().setOffline(true);
  await page.evaluate(() =>
    (window as unknown as { __turnstile: { 'error-callback': () => void } }).__turnstile[
      'error-callback'
    ](),
  );
  await expectUnavailable(page, 'Dropped.');
  await page.context().setOffline(false);
  expect(seen).toHaveLength(0);
});

test('the message stops at 2,000 characters', async ({ page }) => {
  await withSiteKey(page);
  const dialog = await openFromMenu(page);
  const message = dialog.getByRole('textbox', { name: 'Your message' });
  await message.fill('a'.repeat(2100));
  await expect(message).toHaveValue('a'.repeat(2000));
  await expect(dialog.getByText('2,000 / 2,000')).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'SEND', exact: true })).toBeEnabled();
});

test('keyboard: Tab stays in the dialog, Escape closes it and gives the focus back', async ({
  page,
}) => {
  await withSiteKey(page);
  await toMenu(page);
  const button = page.getByRole('button', { name: 'Feedback', exact: true });
  await button.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Feedback', exact: true });
  await expect(dialog).toBeVisible();
  // The corner notices sit under the dialog, out of reach: nothing draws over it.
  await expect(page.locator('.notices')).toHaveAttribute('inert', '');
  expect(
    await page.evaluate(() => {
      const notices = document.querySelector('.notices')!;
      notices.insertAdjacentHTML('beforeend', '<p class="save-notice">TEST NOTICE</p>');
      const box = notices.lastElementChild!.getBoundingClientRect();
      const top = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
      notices.lastElementChild!.remove();
      return !!top?.closest('.feedback-window');
    }),
  ).toBe(true);
  for (let n = 0; n < 12; n++) {
    await page.keyboard.press('Tab');
    expect(await dialog.evaluate((node) => node.contains(document.activeElement))).toBe(true);
  }
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(button).toBeFocused();

  // Over the pause panel, Escape closes the dialog alone: the run stays paused.
  const paused = await pauseRun(page);
  await paused.getByRole('button', { name: 'Feedback', exact: true }).click();
  await expect(dialog).toBeVisible();
  await dialog.getByRole('textbox', { name: 'Your message' }).fill('typing p and wasd');
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(paused).toBeVisible();
  await expect(page.locator('.pause-button-layer')).toHaveAttribute('data-pause-phase', 'menu');
});
