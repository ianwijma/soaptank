import { gunzipSync } from 'node:zlib';
import { passStartScreen } from './helpers/start-screen';
import { expect, test, type Locator, type Page, type Request } from '@playwright/test';
import { withWorld } from './helpers/wide-window';
import { readAttachments } from '../server/src/feedback-attachments';
import { waitForMainMenu } from './helpers/main-menu';
import { useRealRenderer } from './helpers/photoreal';

// The Feedback dialog, levels 1 and 2 (docs/feedback-plan.md, section 9): text reports with the
// picture of the game, the save and the run. The game's own site key answer, Cloudflare Turnstile
// and the backend's `POST /api/feedback` are all answered here, at the network, so nothing leaves
// the test. The files are checked with the backend's own checks (`readAttachments`).

const FEEDBACK_API = /^https:\/\/api-soaptank\.wijma\.cloud\/api\/feedback$/;
const TURNSTILE = /^https:\/\/challenges\.cloudflare\.com\/turnstile\//;
const CONSENT =
  'Sends your message, a picture of the game, your save and details about the game and your device (browser, screen, settings) to a private GitHub repository, so the maintainer can fix things. GitHub stores it for us. We do not ask for your name or email. Do not write personal details in the message. After sending, you see a report number; quote it to ask us to delete your report.';

/**
 * A Turnstile stand-in: the check starts at render and passes at once. The first token is
 * `test-token`, every reset gives a new one (`test-token-1`, ...), as a real token is single use.
 */
const FAKE_TURNSTILE = `window.__resets = 0;
window.turnstile = {
  render(container, options) {
    window.__turnstile = options; window.__turnstileKey = options.sitekey;
    window.__renders = (window.__renders || 0) + 1;
    setTimeout(() => options.callback('test-token'), 0);
    return 'w1';
  },
  reset() { const n = ++window.__resets; setTimeout(() => window.__turnstile.callback('test-token-' + n), 0); },
  remove() { window.__removed = (window.__removed || 0) + 1; },
};`;

/**
 * A Turnstile that needs a click: its check box (a placeholder) is in the container, and the
 * player is asked before any answer. `window.__solve()` is the click.
 */
const CLICK_TURNSTILE = `window.turnstile = {
  render(container, options) {
    window.__turnstile = options;
    const box = document.createElement('div');
    box.id = 'fake-check-box';
    box.style.cssText = 'width:300px;height:65px;background:#fff;color:#000;display:grid;place-items:center';
    box.textContent = 'Verify you are human';
    container.append(box);
    window.__solve = () => options.callback('clicked-token');
    setTimeout(() => options['before-interactive-callback'](), 0);
    return 'w1';
  },
  reset() {}, remove() { window.__removed = true; },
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

/**
 * More colours than the background alone has in a picture's middle. Measured locally on
 * 2026-12-12: the menu's picture (background only) has 5 to 8, a paused run's (the tank) 94.
 */
const MIDDLE_COLOURS_OF_A_TANK = 30;

/** The multipart body as the backend parses it. */
function formOf(request: Request): Promise<FormData> {
  return new Response(new Uint8Array(request.postDataBuffer() ?? []), {
    headers: { 'Content-Type': request.headers()['content-type'] ?? '' },
  }).formData();
}

/**
 * The files of a send, checked by the backend's own checks (kind by bytes, caps, unzipped size):
 * the game never sends what the backend would refuse. By the name the backend gives each.
 */
async function filesOf(request: Request): Promise<Map<string, Uint8Array>> {
  const checked = await readAttachments(await formOf(request));
  if (!Array.isArray(checked)) throw new Error(`refused: ${JSON.stringify(checked)}`);
  return new Map(checked.map((file) => [file.name, file.bytes]));
}

/**
 * The picture's size and how many colours its middle holds (the player's tank in a run), decoded
 * by the browser.
 */
async function pictureOf(page: Page, bytes: Uint8Array, type: string) {
  return page.evaluate(
    async ({ data, type }) => {
      const blob = new Blob([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], { type });
      const bitmap = await createImageBitmap(blob);
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
      const context = canvas.getContext('2d')!;
      context.drawImage(bitmap, 0, 0);
      const side = Math.round(Math.min(bitmap.width, bitmap.height) / 8);
      const middle = context.getImageData(
        Math.round(bitmap.width / 2 - side / 2),
        Math.round(bitmap.height / 2 - side / 2),
        side,
        side,
      ).data;
      const colours = new Set<number>();
      for (let i = 0; i < middle.length; i += 4)
        colours.add((middle[i] >> 4) * 256 + (middle[i + 1] >> 4) * 16 + (middle[i + 2] >> 4));
      return { width: bitmap.width, height: bitmap.height, middleColours: colours.size };
    },
    { data: Buffer.from(bytes).toString('base64'), type },
  );
}

async function toMenu(page: Page) {
  await page.goto('/');
  await passStartScreen(page);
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
  // The real renderer's first picture can take well over 5 s on a runner.
  await expect(page.locator('.game-canvas canvas')).toBeVisible({ timeout: 30000 });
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
  // Level 2: the picture, the save and the game details, in mockup B's order. On the menu there
  // is no run yet, so the save is the profile alone; the list names nothing it does not send.
  await expect(sentWith.getByRole('listitem')).toHaveCount(3);
  await expect(sentWith.getByRole('listitem').nth(0)).toContainText('Screenshot');
  await expect(sentWith.getByRole('listitem').nth(1)).toHaveText(/^✓\s*SaveProfile$/);
  await expect(sentWith.getByRole('listitem').nth(2)).toContainText('Game details');
  await expect(dialog.getByTestId('feedback-picture')).toBeVisible();
  await expect(dialog.getByText(CONSENT)).toBeVisible();
  await expect(dialog.getByRole('link', { name: 'Privacy' })).toHaveAttribute('href', '/privacy');
  await expect(dialog.getByText('0 / 2,000')).toBeVisible();
  const send = dialog.getByRole('button', { name: 'SEND', exact: true });
  await expect(send).toBeDisabled();
  // None picked at first; a second press takes the pick back.
  const categories = dialog.getByRole('group', { name: 'Category (optional)' });
  for (const name of ['Bug', 'Idea', 'Other', 'Performance'])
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
  // The files left out, and why (decision 130): on the menu no run is saved.
  expect(details.files).toEqual({ leftOut: [{ file: 'run', reason: 'none' }] });
  // The files, as the backend checks them: a WebP of the menu's canvas and the gzipped profile,
  // which is the save file itself. No run is saved yet.
  const files = await filesOf(seen[0]!);
  expect([...files.keys()]).toEqual(['screenshot.webp', 'profile.json.gz']);
  const save = JSON.parse(gunzipSync(files.get('profile.json.gz')!).toString('utf8'));
  expect(save.version).toBe(details.profile.formatVersion);
  const picture = await pictureOf(page, files.get('screenshot.webp')!, 'image/webp');
  expect(picture.width).toBeGreaterThanOrEqual(600);
  expect(picture.height).toBeGreaterThanOrEqual(500);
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
  test.setTimeout(120000);
  // Small, because software GL draws the photoreal picture slowly.
  await page.setViewportSize({ width: 600, height: 400 });
  await useRealRenderer(page);
  const paused = await pauseRun(page);
  await paused.getByRole('button', { name: 'Feedback', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Feedback', exact: true });
  await expect(dialog).toBeVisible();
  // The pause menu waits under it, and does not close.
  await expect(page.locator('.pause-button-layer')).toHaveAttribute('data-pause-phase', 'menu');
  // In a run the save holds the run as well.
  await expect(
    dialog.getByRole('list', { name: 'Sent with your message' }).getByRole('listitem').nth(1),
  ).toHaveText(/^✓\s*SaveProfile, run$/);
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
  // Every file goes: the list of files left out is there, and empty (decision 130).
  expect(details.files).toEqual({ leftOut: [] });
  expect(field(seen[1]!, 'category')).toBeNull();
  // The run in progress goes too: the checkpoint the pause wrote, with the profile it belongs to.
  // Both sends carry the same files.
  for (const request of seen) {
    const files = await filesOf(request);
    expect([...files.keys()]).toEqual(['screenshot.webp', 'profile.json.gz', 'run.json.gz']);
    const run = JSON.parse(gunzipSync(files.get('run.json.gz')!).toString('utf8'));
    const profile = JSON.parse(gunzipSync(files.get('profile.json.gz')!).toString('utf8'));
    expect(run.profileId).toBe(profile.id);
    expect(run.checkpoint).toBeTruthy();
    // The picture is the game's, held at the moment of pausing: the WebGL canvas is in it (its
    // tank in the middle), not an empty frame over the background.
    const picture = await pictureOf(page, files.get('screenshot.webp')!, 'image/webp');
    expect(picture.middleColours).toBeGreaterThan(MIDDLE_COLOURS_OF_A_TANK);
  }

  await dialog.getByRole('button', { name: 'CLOSE', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  // Still paused after sending (decision 12).
  await expect(paused).toBeVisible();
  await expect(page.locator('.pause-button-layer')).toHaveAttribute('data-pause-phase', 'menu');
});

test('a file the backend refuses is left out and the report goes again with the same token', async ({
  page,
}) => {
  await withSiteKey(page);
  const seen = await backend(page, [
    { status: 413, body: { error: 'attachment_too_large', field: 'profile' } },
    { status: 201, body: { issue: 88 } },
  ]);
  const dialog = await openFromMenu(page);
  await dialog.getByRole('textbox', { name: 'Your message' }).fill('Big save.');
  await dialog.getByRole('button', { name: 'SEND', exact: true }).click();
  await expect(dialog.getByTestId('feedback-report-number')).toHaveText('Report #88');
  expect(seen).toHaveLength(2);
  expect([...(await filesOf(seen[1]!)).keys()]).toEqual(['screenshot.webp']);
  expect(field(seen[1]!, 'turnstileToken')).toBe('test-token');
  expect(field(seen[1]!, 'message')).toBe('Big save.');
  // The resend's details add the refused save to the files left out (decision 130).
  expect(JSON.parse(field(seen[0]!, 'details')!).files.leftOut).toEqual([
    { file: 'run', reason: 'none' },
  ]);
  expect(JSON.parse(field(seen[1]!, 'details')!).files.leftOut).toEqual([
    { file: 'run', reason: 'none' },
    { file: 'profile', reason: 'refused-too-large' },
  ]);
});

test('a browser without WebP sends a JPEG; one that cannot zip sends no save', async ({ page }) => {
  // As iOS Safari does: a WebP request gives a PNG. And no `CompressionStream`.
  await page.addInitScript(() => {
    const toBlob = HTMLCanvasElement.prototype.toBlob;
    HTMLCanvasElement.prototype.toBlob = function (callback, type, quality) {
      return toBlob.call(this, callback, type === 'image/webp' ? 'image/png' : type, quality);
    };
    delete (window as { CompressionStream?: unknown }).CompressionStream;
  });
  await withSiteKey(page);
  const seen = await backend(page, [{ status: 201, body: { issue: 9 } }]);
  const dialog = await openFromMenu(page);
  const sentWith = dialog.getByRole('list', { name: 'Sent with your message' });
  await expect(dialog.getByTestId('feedback-picture')).toBeVisible();
  // The save that could not be zipped keeps its row; the run there never was has none.
  await expect(sentWith.getByRole('listitem')).toHaveCount(3);
  await expect(sentWith.getByRole('listitem').nth(1)).toHaveText(/^–\s*ProfileNot included$/);
  await expect(sentWith).not.toContainText('Save');
  await expect(sentWith).not.toContainText('Run');
  await dialog.getByRole('textbox', { name: 'Your message' }).fill('On my phone.');
  await dialog.getByRole('button', { name: 'SEND', exact: true }).click();
  await expect(dialog.getByTestId('feedback-report-number')).toHaveText('Report #9');
  const files = await filesOf(seen[0]!);
  expect([...files.keys()]).toEqual(['screenshot.jpg']);
  const picture = await pictureOf(page, files.get('screenshot.jpg')!, 'image/jpeg');
  expect(picture.width).toBeGreaterThanOrEqual(600);
  expect(JSON.parse(field(seen[0]!, 'details')!).files.leftOut).toEqual([
    { file: 'profile', reason: 'cannot-zip' },
    { file: 'run', reason: 'none' },
  ]);
});

test('no file can be made: the report goes as text and the details still list every file and why', async ({
  page,
}) => {
  // No picture and no zip in this browser (decision 130: listed also when no file is sent).
  await page.addInitScript(() => {
    HTMLCanvasElement.prototype.toBlob = function (callback) {
      setTimeout(() => callback(null), 0);
    };
    delete (window as { CompressionStream?: unknown }).CompressionStream;
  });
  await withSiteKey(page);
  const seen = await backend(page, [{ status: 201, body: { issue: 10 } }]);
  const dialog = await openFromMenu(page);
  await dialog.getByRole('textbox', { name: 'Your message' }).fill('Nothing attached.');
  await dialog.getByRole('button', { name: 'SEND', exact: true }).click();
  await expect(dialog.getByTestId('feedback-report-number')).toHaveText('Report #10');
  expect(await filesOf(seen[0]!)).toEqual(new Map());
  expect(JSON.parse(field(seen[0]!, 'details')!).files.leftOut).toEqual([
    { file: 'screenshot', reason: 'cannot-encode' },
    { file: 'profile', reason: 'cannot-zip' },
    { file: 'run', reason: 'none' },
  ]);
});

test('a lost graphics context: no picture is sent, and the details say it failed', async ({
  page,
}) => {
  await withSiteKey(page);
  const seen = await backend(page, [{ status: 201, body: { issue: 13 } }]);
  test.setTimeout(120000);
  await page.setViewportSize({ width: 600, height: 400 });
  await useRealRenderer(page);
  const paused = await pauseRun(page);
  // As a phone does to a tab in the background: the game's canvas is blank until it is back, and
  // no new one is made while the page is away, however long that is. (In front, a new canvas after
  // 3 s has the true picture again, and that one may be sent.)
  await page.evaluate(() => {
    const canvas = document.querySelector<HTMLCanvasElement>('.game-canvas canvas')!;
    canvas.addEventListener('webglcontextlost', () => {
      Object.defineProperty(document, 'visibilityState', {
        configurable: true,
        get: () => 'hidden',
      });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    // Asking again for the context a canvas already has returns that same context.
    canvas.getContext('webgl2')!.getExtension('WEBGL_lose_context')!.loseContext();
  });
  // Longer than the 3 s after which a page in front gets a new canvas.
  await page.waitForTimeout(3500);
  await paused.getByRole('button', { name: 'Feedback', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Feedback', exact: true });
  const sentWith = dialog.getByRole('list', { name: 'Sent with your message' });
  // The picture that failed keeps its row; no picture is shown.
  await expect(sentWith.getByRole('listitem').nth(0)).toHaveText(/^–\s*ScreenshotNot included$/);
  await expect(sentWith.getByRole('listitem').nth(1)).toHaveText(/^✓\s*SaveProfile, run$/);
  await expect(dialog.getByTestId('feedback-picture')).toHaveCount(0);
  await dialog.getByRole('textbox', { name: 'Your message' }).fill('Went blank.');
  await dialog.getByRole('button', { name: 'SEND', exact: true }).click();
  await expect(dialog.getByTestId('feedback-report-number')).toHaveText('Report #13');
  expect([...(await filesOf(seen[0]!)).keys()]).toEqual(['profile.json.gz', 'run.json.gz']);
  expect(JSON.parse(field(seen[0]!, 'details')!).files.leftOut).toEqual([
    { file: 'screenshot', reason: 'failed' },
  ]);
});

type Held = typeof window & { __hold?: boolean; __held: (() => void)[] };

/** While `__hold`, a picture being encoded waits until `release`. */
async function holdablePictures(page: Page) {
  await page.addInitScript(() => {
    const seen = window as unknown as Held;
    seen.__held = [];
    const toBlob = HTMLCanvasElement.prototype.toBlob;
    HTMLCanvasElement.prototype.toBlob = function (callback, type, quality) {
      const encode = () => toBlob.call(this, callback, type, quality);
      if (seen.__hold) seen.__held.push(encode);
      else encode();
    };
  });
}
const hold = (page: Page) => page.evaluate(() => ((window as unknown as Held).__hold = true));
const release = (page: Page) =>
  page.evaluate(() => {
    const seen = window as unknown as Held;
    seen.__hold = false;
    for (const encode of seen.__held.splice(0)) encode();
  });

/** The form while its picture is held back, then either released in time or left hanging. */
async function heldPart(page: Page, open: () => Promise<Locator>, arrives: boolean) {
  const dialog = await open();
  const message = dialog.getByRole('textbox', { name: 'Your message' }),
    sentWith = dialog.getByRole('list', { name: 'Sent with your message' }),
    send = dialog.getByRole('button', { name: 'SEND', exact: true }),
    status = dialog.locator('#feedback-files-status');
  await message.fill('A slow picture.');
  await expect(sentWith).toContainText('Preparing');
  await expect(status).toHaveText('Preparing the picture and the save.');
  await expect(send).toBeDisabled();
  await expect(send).toHaveAccessibleDescription('Preparing the picture and the save.');
  await expect(message).toBeFocused();
  if (arrives) await release(page);
  await expect(send).toBeEnabled({ timeout: 10000 });
  await expect(status).toHaveText('Ready to send.');
  await expect(sentWith).not.toContainText('Preparing');
  await expect(message).toBeFocused();
  await expect(dialog.getByTestId('feedback-picture')).toHaveCount(arrives ? 1 : 0);
  if (!arrives) {
    await expect(sentWith).toContainText('ScreenshotNot included');
    // It comes after its limit: neither shown nor sent.
    await release(page);
    await page.waitForTimeout(1000);
    await expect(sentWith).toContainText('ScreenshotNot included');
    await expect(dialog.getByTestId('feedback-picture')).toHaveCount(0);
  }
  return { dialog, send };
}

async function sentFiles(seen: Request[]) {
  return {
    files: [...(await filesOf(seen[0]!)).keys()],
    leftOut: JSON.parse(field(seen[0]!, 'details')!).files.leftOut as {
      file: string;
      reason: string;
    }[],
  };
}

for (const arrives of [true, false]) {
  const how = arrives ? 'held back is waited for' : 'that hangs is left out';

  test(`a part ${how}, and what is sent is what was shown`, async ({ page }) => {
    await holdablePictures(page);
    await withSiteKey(page);
    const seen = await backend(page, [{ status: 201, body: { issue: 21 } }]);
    const { dialog, send } = await heldPart(
      page,
      async () => {
        await toMenu(page);
        await hold(page);
        await page.getByRole('button', { name: 'Feedback', exact: true }).click();
        return page.getByRole('dialog', { name: 'Feedback', exact: true });
      },
      arrives,
    );
    await send.click();
    await expect(dialog.getByTestId('feedback-report-number')).toHaveText('Report #21');
    const sent = await sentFiles(seen);
    expect(sent.files.includes('screenshot.webp')).toBe(arrives);
    // Only the part that hung is missing.
    expect(sent.files).toContain('profile.json.gz');
    expect(sent.leftOut.filter((left) => left.file === 'screenshot')).toEqual(
      arrives ? [] : [{ file: 'screenshot', reason: 'timed-out' }],
    );
  });

  test(`the crash form: a part ${how}`, async ({ page }) => {
    await holdablePictures(page);
    await withSiteKey(page);
    const seen = await backend(page, [{ status: 201, body: { issue: 22 } }]);
    const { dialog, send } = await heldPart(
      page,
      async () => {
        const paused = await pauseRun(page);
        await paused.getByRole('button', { name: 'Resume', exact: true }).click();
        await hold(page);
        await withWorld(page, (world) => {
          world.step = () => {
            throw new Error('forced step');
          };
        });
        await page.getByRole('button', { name: 'Report', exact: true }).click();
        return page.getByRole('dialog', { name: 'Feedback', exact: true });
      },
      arrives,
    );
    await dialog.getByRole('button', { name: 'Show everything' }).click();
    const everything = JSON.parse((await dialog.getByTestId('feedback-everything').textContent())!);
    await send.click();
    await expect(dialog.getByTestId('feedback-report-number')).toHaveText('Report #22');
    const sent = await sentFiles(seen);
    expect(sent.files.includes('screenshot.webp')).toBe(arrives);
    expect(everything.files.leftOut).toEqual(sent.leftOut);
  });
}

test('the report carries the last console errors and unhandled errors, with their time', async ({
  page,
}) => {
  await withSiteKey(page);
  const seen = await backend(page, [{ status: 201, body: { issue: 11 } }]);
  await toMenu(page);
  const before = Date.now();
  await page.evaluate(() => {
    console.error('Profile upgrade failed.', new RangeError('bad version'));
    setTimeout(() => {
      throw new TypeError('a is undefined');
    }, 0);
    void Promise.reject(new Error('lost promise'));
  });
  await page.waitForTimeout(200);
  await page.getByRole('button', { name: 'Feedback', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Feedback', exact: true });
  await dialog.getByRole('textbox', { name: 'Your message' }).fill('Errors?');
  await dialog.getByRole('button', { name: 'SEND', exact: true }).click();
  await expect(dialog.getByTestId('feedback-report-number')).toHaveText('Report #11');
  const errors = JSON.parse(field(seen[0]!, 'details')!).errors as {
    time: string;
    kind: string;
    message: string;
  }[];
  // Others the page logged may be there too; these three are, the console error first.
  expect(errors.length).toBeLessThanOrEqual(20);
  const ours = errors.filter((entry) =>
    /bad version|a is undefined|lost promise/.test(entry.message),
  );
  expect(ours).toHaveLength(3);
  expect(ours[0]).toMatchObject({
    kind: 'console',
    message: 'Profile upgrade failed. RangeError: bad version',
  });
  expect(ours.map(({ kind, message }) => [kind, message])).toEqual(
    expect.arrayContaining([
      ['rejection', 'Error: lost promise'],
      ['error', 'TypeError: a is undefined'],
    ]),
  );
  for (const { time } of ours) expect(Date.parse(time)).toBeGreaterThanOrEqual(before - 1000);
});

test.describe('on an upright phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  /** The Send button and the part of the dialog that shows without scrolling. */
  async function sendAndView(page: Page) {
    return page.evaluate(() => {
      const dialog = document.querySelector<HTMLElement>('.dialog.feedback-dialog')!;
      const send = [...dialog.querySelectorAll('button')].find((b) => b.textContent === 'SEND')!;
      const box = dialog.getBoundingClientRect();
      const top = box.top + dialog.clientTop;
      return {
        send: send.getBoundingClientRect().toJSON() as DOMRect,
        view: { top, bottom: top + dialog.clientHeight },
        scrollTop: dialog.scrollTop,
      };
    });
  }

  test('the picture is a small thumbnail beside the "Screenshot" title (decision 128)', async ({
    page,
  }) => {
    await withSiteKey(page);
    const dialog = await openFromMenu(page);
    const row = dialog.locator('[data-feedback-item="screenshot"]');
    const title = row.locator('b');
    const picture = dialog.getByTestId('feedback-picture');
    await expect(picture).toBeVisible();
    const [titleBox, pictureBox, rowBox] = [
      (await title.boundingBox())!,
      (await picture.boundingBox())!,
      (await row.boundingBox())!,
    ];
    // Beside the title, on its line, not under it; the row is no taller than the picture.
    expect(pictureBox.x).toBeGreaterThan(titleBox.x + titleBox.width);
    expect(pictureBox.y).toBeLessThan(titleBox.y + titleBox.height);
    expect(pictureBox.y + pictureBox.height).toBeGreaterThan(titleBox.y);
    expect(pictureBox.height).toBeLessThanOrEqual(40);
    expect(rowBox.height).toBeLessThanOrEqual(40);
    // The picture is whole: its width follows the stage's shape (upright here), not cut.
    expect(pictureBox.width).toBeLessThan(pictureBox.height);
    const { scrollTop } = await sendAndView(page);
    expect(scrollTop).toBe(0);
  });

  test('the thumbnail stays and Send is reached by a small scroll (decision 131)', async ({
    page,
  }) => {
    await withSiteKey(page);
    const seen = await backend(page, [{ status: 201, body: { issue: 12 } }]);
    const dialog = await openFromMenu(page);
    // The phone layout: the 40 px thumbnail beside the "Screenshot" title.
    const row = dialog.locator('[data-feedback-item="screenshot"]');
    const picture = dialog.getByTestId('feedback-picture');
    await expect(picture).toBeVisible();
    const [titleBox, pictureBox] = [
      (await row.locator('b').boundingBox())!,
      (await picture.boundingBox())!,
    ];
    expect(pictureBox.x).toBeGreaterThan(titleBox.x + titleBox.width);
    expect(pictureBox.height).toBeLessThanOrEqual(40);
    await dialog.getByRole('textbox', { name: 'Your message' }).fill('From my phone.');
    // Send can be reached by scrolling the dialog, then is whole in view and works.
    const send = dialog.getByRole('button', { name: 'SEND', exact: true });
    await send.scrollIntoViewIfNeeded();
    const reached = await sendAndView(page);
    // Decision 131 accepts a small scroll (about 28 px at 390 x 844); decision 264 raised it to
    // about 93 px for the fourth category (a 2 x 2 grid of chips).
    expect(reached.scrollTop).toBeLessThanOrEqual(100);
    expect(reached.send.top).toBeGreaterThanOrEqual(reached.view.top);
    expect(reached.send.bottom).toBeLessThanOrEqual(reached.view.bottom);
    expect(reached.send.bottom).toBeLessThanOrEqual(844);
    await send.click();
    await expect(dialog.getByTestId('feedback-report-number')).toHaveText('Report #12');
    expect(seen).toHaveLength(1);
  });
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
  // The answer comes when the player has typed, however slow the machine is.
  let answer!: () => void;
  const typed = new Promise<void>((resolve) => (answer = resolve));
  await page.route('**/feedback-config', async (route) => {
    await typed;
    await route.fulfill({ json: { turnstileSiteKey: null } });
  });
  const dialog = await openFromMenu(page);
  const message = dialog.getByRole('textbox', { name: 'Your message' });
  await message.click();
  await page.keyboard.type('Half a sentence');
  await expect(message).toBeFocused();
  answer();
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
        render(container, options) { window.__turnstile = options; window.__turnstileStarted = true; return 'w1'; },
        reset() {}, remove() {},
      };`,
    }),
  );
  const seen = await backend(page, [{ status: 201, body: { issue: 1 } }]);
  const dialog = await openFromMenu(page);
  await dialog.getByRole('textbox', { name: 'Your message' }).fill('Dropped.');
  await dialog.getByRole('button', { name: 'SEND', exact: true }).click();
  // The send is waiting for the check (online, so Send did not take the offline shortcut).
  await expect(dialog.getByRole('button', { name: 'Sending', exact: true })).toBeDisabled();
  await expect
    .poll(() =>
      page.evaluate(() => (window as { __turnstileStarted?: boolean }).__turnstileStarted),
    )
    .toBe(true);
  await page.context().setOffline(true);
  // Only Turnstile's own `error-callback` can end the wait now: it is what this test fires.
  await page.evaluate(() =>
    (window as unknown as { __turnstile: { 'error-callback': () => void } }).__turnstile[
      'error-callback'
    ](),
  );
  await expectUnavailable(page, 'Dropped.');
  await page.context().setOffline(false);
  expect(seen).toHaveLength(0);
});

test('a check that fails while online is Error with Try again, and Try again resets the check', async ({
  page,
}) => {
  await page.route('**/feedback-config', (route) =>
    route.fulfill({ json: { turnstileSiteKey: 'test-site-key' } }),
  );
  await page.route(TURNSTILE, (route) =>
    route.fulfill({
      contentType: 'application/javascript',
      body: `window.__resets = 0;
      window.turnstile = {
        render(container, options) { window.__turnstile = options; return 'w1'; },
        reset() { window.__resets++; setTimeout(() => window.__turnstile.callback('after-retry'), 0); },
        remove() {},
      };`,
    }),
  );
  const seen = await backend(page, [{ status: 201, body: { issue: 4 } }]);
  const dialog = await openFromMenu(page);
  await expect
    .poll(() =>
      page.evaluate(() => (window as { __turnstile?: { retry?: string } }).__turnstile?.retry),
    )
    .toBe('never');
  await dialog.getByRole('textbox', { name: 'Your message' }).fill('Failing.');
  await dialog.getByRole('button', { name: 'SEND', exact: true }).click();
  await expect(dialog.getByRole('button', { name: 'Sending', exact: true })).toBeDisabled();
  await page.evaluate(() =>
    (window as unknown as { __turnstile: { 'error-callback': () => void } }).__turnstile[
      'error-callback'
    ](),
  );
  await expect(dialog.getByText('Your report was not sent.')).toBeVisible();
  expect(await page.evaluate(() => (window as { __resets?: number }).__resets)).toBe(0);
  await dialog.getByRole('button', { name: 'TRY AGAIN', exact: true }).click();
  await expect(dialog.getByTestId('feedback-report-number')).toHaveText('Report #4');
  expect(field(seen[0]!, 'turnstileToken')).toBe('after-retry');
});

test('on the Unavailable screen a check that then asks for a click shows no box and no note', async ({
  page,
}) => {
  test.setTimeout(90000);
  await page.route('**/feedback-config', (route) =>
    route.fulfill({ json: { turnstileSiteKey: 'test-site-key' } }),
  );
  // Turnstile loads and never answers, and asks for no click: the send ends in Unavailable.
  await page.route(TURNSTILE, (route) =>
    route.fulfill({
      contentType: 'application/javascript',
      body: `window.turnstile = {
        render(container, options) { window.__turnstile = options; return 'w1'; },
        reset() {}, remove() { window.__removed = true; },
      };`,
    }),
  );
  const dialog = await openFromMenu(page);
  await dialog.getByRole('textbox', { name: 'Your message' }).fill('Too late.');
  await dialog.getByRole('button', { name: 'SEND', exact: true }).click();
  await expect(dialog.getByText('Feedback cannot be sent right now.')).toBeVisible({
    timeout: 30000,
  });
  // The check is taken away with the form; a click it asks for afterwards shows nothing.
  await expect
    .poll(() => page.evaluate(() => (window as { __removed?: boolean }).__removed))
    .toBe(true);
  await page.evaluate(() =>
    (
      window as unknown as { __turnstile: { 'before-interactive-callback': () => void } }
    ).__turnstile['before-interactive-callback'](),
  );
  await page.waitForTimeout(300);
  await expect(dialog.getByText('Confirm you are not a robot to send.')).toHaveCount(0);
  await expect(dialog.locator('.feedback-check[data-needed]')).toHaveCount(0);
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

/** Answers the next send only when `release()` is called: the dialog stays in its sending state. */
async function stalledBackend(page: Page) {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => (release = resolve));
  await page.route(FEEDBACK_API, async (route) => {
    await gate;
    await route.fulfill({
      status: 201,
      json: { issue: 9 },
      headers: { 'Access-Control-Allow-Origin': '*' },
    });
  });
  return release;
}

test('the bot check starts when the dialog opens, and every send gets a fresh token', async ({
  page,
}) => {
  await withSiteKey(page);
  const seen = await backend(page, [
    { status: 502, body: { error: 'github_failed' } },
    { status: 201, body: { issue: 3 } },
  ]);
  const dialog = await openFromMenu(page);
  // Before anything is typed or sent, the check is rendered with the key, and nothing shows.
  await expect
    .poll(() => page.evaluate(() => (window as { __renders?: number }).__renders))
    .toBe(1);
  await expect(dialog.locator('.feedback-check')).toBeHidden();
  await dialog.getByRole('textbox', { name: 'Your message' }).fill('Fresh tokens.');
  await dialog.getByRole('button', { name: 'SEND', exact: true }).click();
  await expect(dialog.getByText('Your report was not sent.')).toBeVisible();
  await dialog.getByRole('button', { name: 'TRY AGAIN', exact: true }).click();
  await expect(dialog.getByTestId('feedback-report-number')).toHaveText('Report #3');
  // The first send used the token that was ready; Try again got a new one, not the spent one.
  expect(seen.map((request) => field(request, 'turnstileToken'))).toEqual([
    'test-token',
    'test-token-1',
  ]);
  // Closing the dialog takes the widget away.
  await dialog.getByRole('button', { name: 'CLOSE', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  expect(await page.evaluate(() => (window as { __removed?: number }).__removed)).toBe(1);
});

test('SEND shows a spinner while sending, and keeps its size and its place', async ({ page }) => {
  await withSiteKey(page);
  const release = await stalledBackend(page);
  const dialog = await openFromMenu(page);
  await dialog.getByRole('textbox', { name: 'Your message' }).fill('Spin.');
  const send = dialog.getByRole('button', { name: 'SEND', exact: true });
  await expect(send).toBeEnabled();
  const before = await send.boundingBox();
  await send.click();
  const busy = dialog.getByRole('button', { name: 'Sending', exact: true });
  await expect(busy).toBeDisabled();
  await expect(busy.locator('.feedback-spinner')).toBeVisible();
  expect(await busy.boundingBox()).toEqual(before);
  // The label is gone from the eye, the name says what it does, the spinner turns.
  await expect(busy.locator('.feedback-send-label')).toHaveCSS('visibility', 'hidden');
  await expect(busy.locator('.feedback-spinner')).toHaveCSS('animation-name', 'feedback-spin');
  release();
  await expect(dialog.getByTestId('feedback-report-number')).toHaveText('Report #9');
});

test('with reduced motion the spinner does not spin, but still shows', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await withSiteKey(page);
  const release = await stalledBackend(page);
  const dialog = await openFromMenu(page);
  await dialog.getByRole('textbox', { name: 'Your message' }).fill('Calm.');
  await dialog.getByRole('button', { name: 'SEND', exact: true }).click();
  await expect(dialog.locator('.feedback-spinner')).toBeVisible();
  await expect(dialog.locator('.feedback-spinner')).toHaveCSS('animation-name', 'none');
  release();
  await expect(dialog.getByTestId('feedback-report-number')).toBeVisible();
});

for (const [label, viewport] of [
  ['on a desktop window', { width: 1200, height: 1000 }],
  ['on a narrow phone window', { width: 390, height: 844 }],
] as const) {
  test(`a check that needs a click is seen on the form and keeps Send waiting, ${label}`, async ({
    page,
  }) => {
    test.setTimeout(90000);
    await page.setViewportSize(viewport);
    await page.route('**/feedback-config', (route) =>
      route.fulfill({ json: { turnstileSiteKey: 'test-site-key' } }),
    );
    await page.route(TURNSTILE, (route) =>
      route.fulfill({ contentType: 'application/javascript', body: CLICK_TURNSTILE }),
    );
    const seen = await backend(page, [{ status: 201, body: { issue: 12 } }]);
    const dialog = await openFromMenu(page);
    // The check box shows on the form as the dialog opens, above Cancel and SEND, in view
    // without scrolling.
    const box = dialog.locator('#fake-check-box');
    await expect(box).toBeVisible();
    await expect(dialog.getByText('Confirm you are not a robot to send.')).toBeVisible();
    await expect
      .poll(() =>
        page.evaluate(() => {
          const rect = (selector: string) =>
            document.querySelector(selector)!.getBoundingClientRect();
          const box = rect('#fake-check-box');
          const actions = rect('.dialog-actions');
          return (
            box.top >= 0 &&
            box.bottom <= actions.top &&
            actions.bottom <= innerHeight &&
            box.right <= innerWidth
          );
        }),
      )
      .toBe(true);
    await dialog.getByRole('textbox', { name: 'Your message' }).fill('Please click.');

    // Send with the check still open: Send waits, past the 20 s a missing answer gets.
    await dialog.getByRole('button', { name: 'SEND', exact: true }).click();
    await expect(dialog.getByRole('button', { name: 'Sending', exact: true })).toBeDisabled();
    // Still in view while the send waits for the click.
    await expect
      .poll(() =>
        box.evaluate((node) => {
          const rect = node.getBoundingClientRect();
          return rect.top >= 0 && rect.bottom <= innerHeight;
        }),
      )
      .toBe(true);
    await page.waitForTimeout(21000);
    await expect(dialog.getByRole('button', { name: 'Sending', exact: true })).toBeDisabled();
    await expect(dialog.getByText('Feedback cannot be sent right now.')).toHaveCount(0);
    await expect(box).toBeVisible();
    // The player can still cancel.
    await expect(dialog.getByRole('button', { name: 'Cancel', exact: true })).toBeEnabled();
    // The click: the waiting send goes with that token.
    await page.evaluate(() => (window as unknown as { __solve: () => void }).__solve());
    await expect(dialog.getByTestId('feedback-report-number')).toHaveText('Report #12');
    expect(field(seen[0]!, 'turnstileToken')).toBe('clicked-token');
  });
}

test('cancelling while the check waits for a click closes the dialog and removes the check', async ({
  page,
}) => {
  await page.route('**/feedback-config', (route) =>
    route.fulfill({ json: { turnstileSiteKey: 'test-site-key' } }),
  );
  await page.route(TURNSTILE, (route) =>
    route.fulfill({ contentType: 'application/javascript', body: CLICK_TURNSTILE }),
  );
  const seen = await backend(page, [{ status: 201, body: { issue: 1 } }]);
  const dialog = await openFromMenu(page);
  await dialog.getByRole('textbox', { name: 'Your message' }).fill('Never mind.');
  await dialog.getByRole('button', { name: 'SEND', exact: true }).click();
  await expect(dialog.getByRole('button', { name: 'Sending', exact: true })).toBeDisabled();
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  expect(await page.evaluate(() => (window as { __removed?: unknown }).__removed)).toBe(true);
  expect(seen).toHaveLength(0);
});
