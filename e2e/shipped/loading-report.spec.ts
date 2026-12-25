import { expect, test, type Page, type Request } from '@playwright/test';

// The report button of the loading screen (step 3 of "photoreal is the only look", decisions 279
// and 280): it shows when loading takes long and after a failed retry, opens the game's own
// feedback form pre-filled without a profile, shows what is sent, and sends only when the player
// presses Send. The feedback service (site key, Cloudflare Turnstile, `POST /api/feedback`) is
// answered here, at the network, so no report ever leaves the test.

const FEEDBACK_API = /^https:\/\/api-soaptank\.wijma\.cloud\/api\/feedback$/;
const TURNSTILE = /^https:\/\/challenges\.cloudflare\.com\/turnstile\//;
const FAKE_TURNSTILE = `window.turnstile = {
  render(container, options) { setTimeout(() => options.callback('test-token'), 0); return 'w1'; },
  reset() {}, remove() {},
};`;

const screen = (page: Page) => page.locator('.loading-screen');
const tryAgain = (page: Page) => page.getByRole('button', { name: 'Try again', exact: true });
const report = (page: Page) => page.getByRole('button', { name: 'Report a problem', exact: true });
const dialog = (page: Page) => page.getByRole('dialog', { name: 'Feedback', exact: true });
const message = (page: Page) => dialog(page).getByRole('textbox');

/**
 * The film shader of the device check is made to fail while `window.__failShader` is true: the
 * device has WebGL2 (and so a graphics chip name) but cannot start. Its log is a made-up line.
 */
async function failShader(page: Page) {
  await page.addInitScript(() => {
    const flag = window as unknown as { __failShader: boolean };
    flag.__failShader = true;
    const program = WebGL2RenderingContext.prototype.getProgramParameter;
    WebGL2RenderingContext.prototype.getProgramParameter = function (
      this: WebGL2RenderingContext,
      target: WebGLProgram,
      name: number,
    ) {
      if (flag.__failShader && name === this.LINK_STATUS) return false;
      return program.call(this, target, name);
    };
    const log = WebGL2RenderingContext.prototype.getShaderInfoLog;
    WebGL2RenderingContext.prototype.getShaderInfoLog = function (
      this: WebGL2RenderingContext,
      shader: WebGLShader,
    ) {
      return flag.__failShader ? 'ERROR: 0:12: made-up shader log' : log.call(this, shader);
    };
  });
}

/** The loading screen after one failed retry: "Try again" and the report button. */
async function failedRetry(page: Page) {
  await failShader(page);
  await page.goto('/');
  await expect(screen(page)).toHaveAttribute('data-loading-state', 'cannot-start');
  await expect(report(page)).toHaveCount(0);
  await tryAgain(page).click();
  await expect(screen(page)).toHaveAttribute('data-loading-state', 'cannot-start-retried');
  await expect(report(page)).toBeVisible();
}

async function withFeedbackService(page: Page, answers: { status: number; body: unknown }[] = []) {
  const seen: Request[] = [];
  await page.route('**/feedback-config', (route) =>
    route.fulfill({ json: { turnstileSiteKey: 'test-site-key' } }),
  );
  await page.route(TURNSTILE, (route) =>
    route.fulfill({ contentType: 'application/javascript', body: FAKE_TURNSTILE }),
  );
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

/** The multipart body as the backend parses it. */
function formOf(request: Request): Promise<FormData> {
  return new Response(new Uint8Array(request.postDataBuffer() ?? []), {
    headers: { 'Content-Type': request.headers()['content-type'] ?? '' },
  }).formData();
}

test('loading that takes long offers the report; it opens the form and the loading goes on', async ({
  page,
}) => {
  test.setTimeout(150000);
  await withFeedbackService(page);
  let release!: () => void;
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route('**/photoreal/reef-pieces.json*', async (route) => {
    await held;
    await route.continue();
  });
  await page.goto('/');
  await expect(screen(page)).toBeVisible();
  // Slow is not broken: for the first 15 s nothing but the bar.
  await expect(report(page)).toHaveCount(0);
  await expect(report(page)).toBeVisible({ timeout: 45000 });
  await expect(screen(page)).toHaveAttribute('data-loading-state', 'taking-long');
  await expect(tryAgain(page)).toHaveCount(0);
  // The report needs no profile and no game: the form opens, filled in, and sends nothing.
  await report(page).click();
  await expect(dialog(page)).toBeVisible();
  await expect(message(page)).toHaveValue('Loading issue');
  await expect(dialog(page).getByRole('button', { name: 'Bug', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  // Closing it gives the focus back to the button that opened it.
  await dialog(page).getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(dialog(page)).toHaveCount(0);
  await expect(report(page)).toBeFocused();
  // The loading goes on behind the form. When the last file comes in the game waits for the player,
  // who is still writing.
  await report(page).click();
  await message(page).fill('It takes long here.');
  release();
  await expect
    .poll(
      () =>
        screen(page)
          .locator('progress')
          .evaluate((bar) => (bar as HTMLProgressElement).value),
      { timeout: 90000 },
    )
    .toBe(1);
  await page.waitForTimeout(500);
  await expect(message(page)).toHaveValue('It takes long here.');
  await expect(page.locator('.main-menu')).toHaveCount(0);
  // Closed, the game opens.
  await dialog(page).getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeVisible({
    timeout: 60000,
  });
  await expect(report(page)).toHaveCount(0);
});

test('cannot start: first only Try again; after a failed retry Try again and the report', async ({
  page,
}) => {
  test.setTimeout(120000);
  await failShader(page);
  await page.goto('/');
  await expect(screen(page)).toHaveAttribute('data-loading-state', 'cannot-start');
  await expect(tryAgain(page)).toBeVisible();
  await expect(report(page)).toHaveCount(0);
  await tryAgain(page).click();
  await expect(screen(page)).toHaveAttribute('data-loading-state', 'cannot-start-retried');
  await expect(tryAgain(page)).toBeVisible();
  await expect(report(page)).toBeVisible();
  // Try again is above the report; the bar stays where it was and does not move.
  const [again, reportBox] = await Promise.all([
    tryAgain(page).boundingBox(),
    report(page).boundingBox(),
  ]);
  expect(again!.y).toBeLessThan(reportBox!.y);
  // A reload is a retry too: both buttons are there at once.
  await page.reload();
  await expect(screen(page)).toHaveAttribute('data-loading-state', 'cannot-start-retried');
  await expect(report(page)).toBeVisible();
});

for (const size of [
  { name: 'phone', width: 390, height: 844 },
  { name: 'small phone', width: 320, height: 568 },
  { name: 'phone on its side', width: 844, height: 390 },
  { name: 'desktop', width: 1440, height: 900 },
]) {
  test(`both buttons fit the window: ${size.name}`, async ({ page }) => {
    test.setTimeout(120000);
    await page.setViewportSize({ width: size.width, height: size.height });
    await withFeedbackService(page);
    await failedRetry(page);
    const boxes = await Promise.all(
      [
        screen(page).locator('.loading-words'),
        tryAgain(page),
        report(page),
        screen(page).locator('progress'),
      ].map((locator) => locator.boundingBox()),
    );
    for (const box of boxes) {
      expect(box!.x).toBeGreaterThanOrEqual(0);
      expect(box!.y).toBeGreaterThanOrEqual(0);
      expect(box!.x + box!.width).toBeLessThanOrEqual(size.width);
      expect(box!.y + box!.height).toBeLessThanOrEqual(size.height);
    }
    // Nothing sits on top of anything else.
    const [words, again, reportBox] = boxes;
    const overlap = (a: NonNullable<typeof again>, b: NonNullable<typeof again>) =>
      a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
    expect(overlap(words!, again!)).toBe(false);
    expect(overlap(words!, reportBox!)).toBe(false);
    expect(overlap(again!, reportBox!)).toBe(false);
    // The icon stays clear of the words and the buttons (a window on its side included).
    const icon = (await page.locator('.loading-icon').boundingBox())!;
    expect(icon.y + icon.height).toBeLessThanOrEqual(
      Math.min(words!.y, again!.y, reportBox!.y) + 1,
    );
    // The form opens in the same window and nothing in it is cut off at the sides.
    await report(page).click();
    const box = (await dialog(page).boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(size.width);
    await expect(dialog(page).getByRole('button', { name: 'SEND', exact: true })).toBeInViewport();
  });
}

test('the report form: pre-filled, shows what is sent, sends nothing until Send, then sends exactly that', async ({
  page,
}) => {
  test.setTimeout(150000);
  const seen = await withFeedbackService(page, [{ status: 201, body: { issue: 4242 } }]);
  await failedRetry(page);
  await report(page).click();
  await expect(dialog(page)).toBeVisible();
  await expect(message(page)).toHaveValue('Loading issue');
  const row = (id: string) => dialog(page).locator(`[data-feedback-item="${id}"]`);
  // What is sent is listed with its value: the error, the graphics chip, the browser, the version.
  await expect(row('graphics-chip')).toContainText('Graphics chip');
  await expect(row('graphics-chip')).not.toContainText('not available');
  await expect(row('error')).toContainText(
    'Error text is sent as it is. It can hold web addresses or file names.',
  );
  await expect(row('browser')).toContainText(/\w+/);
  await expect(row('version')).toContainText(/\d/);
  // No picture, save or run: they are not sent, and the list does not claim them.
  await expect(row('screenshot')).toHaveCount(0);
  await expect(row('save')).toHaveCount(0);

  // "Show everything" is the exact text of the details.
  await dialog(page).getByRole('button', { name: 'Show everything', exact: true }).click();
  const shown = JSON.parse(
    (await dialog(page).getByTestId('feedback-everything').textContent()) ?? 'null',
  );
  expect(shown.loading).toMatchObject({
    state: 'cannot-start-retried',
    reason: 'shader-failed',
    failedRetries: 1,
    webgl2: true,
    shader: false,
    // The vertex and the fragment shader each told it, joined.
    shaderLog: expect.stringContaining('ERROR: 0:12: made-up shader log'),
    online: true,
  });
  expect(shown.graphics.renderer).toBeTruthy();
  expect(shown.page).toMatchObject({ area: 'start' });
  expect(shown.page.address).not.toContain('?');
  expect(shown.files.leftOut.map((entry: { file: string }) => entry.file)).toEqual([
    'screenshot',
    'profile',
    'run',
  ]);
  expect(JSON.stringify(shown)).not.toMatch(/cookie|token|email|account/i);
  // Nothing has been sent so far.
  expect(seen).toHaveLength(0);

  await message(page).fill('The loading bar never moves on my phone');
  await dialog(page).getByRole('button', { name: 'SEND', exact: true }).click();
  await expect(dialog(page).getByTestId('feedback-report-number')).toHaveText('Report #4242');
  expect(seen).toHaveLength(1);
  const form = await formOf(seen[0]);
  expect(form.get('message')).toBe('The loading bar never moves on my phone');
  expect(form.get('category')).toBe('bug');
  // The details that went are the ones that were shown.
  expect(JSON.parse(form.get('details') as string)).toEqual(shown);
  expect(form.get('screenshot')).toBeNull();
  expect(form.get('profile')).toBeNull();
  expect(form.get('run')).toBeNull();
  await dialog(page).getByRole('button', { name: 'CLOSE', exact: true }).click();
  // Back on the loading screen, still in the same state, with the report button.
  await expect(report(page)).toBeFocused();
  await expect(screen(page)).toHaveAttribute('data-loading-state', 'cannot-start-retried');
});

test('without a connection the report says it cannot be sent now and keeps the text', async ({
  page,
  context,
}) => {
  test.setTimeout(120000);
  // The feedback service is not answered: offline it cannot be reached, as for a real player.
  const seen: Request[] = [];
  await page.route(FEEDBACK_API, (route) => {
    seen.push(route.request());
    return route.abort('internetdisconnected');
  });
  await page.route('**/photoreal/**', (route) => route.abort('internetdisconnected'));
  await page.goto('/');
  await expect(screen(page)).toBeVisible();
  await context.setOffline(true);
  await expect(screen(page)).toHaveAttribute('data-loading-state', 'no-connection');
  // The report is offered here too, and it opens although nothing has loaded.
  await report(page).click();
  await expect(dialog(page)).toBeVisible();
  await expect(dialog(page)).toContainText('Feedback cannot be sent right now.');
  await expect(dialog(page)).toContainText('copy your message and send it later');
  await message(page).fill('No connection on the train');
  await expect(message(page)).toHaveValue('No connection on the train');
  await expect(dialog(page).getByRole('button', { name: 'COPY TEXT', exact: true })).toBeVisible();
  expect(seen).toHaveLength(0);
});

test('a connection that goes while the player types is no silent failure: the text stays', async ({
  page,
  context,
}) => {
  test.setTimeout(150000);
  const seen = await withFeedbackService(page);
  await failedRetry(page);
  await report(page).click();
  await message(page).fill('My own words about the problem');
  await context.setOffline(true);
  await dialog(page).getByRole('button', { name: 'SEND', exact: true }).click();
  await expect(dialog(page)).toContainText('Feedback cannot be sent right now.');
  await expect(message(page)).toHaveValue('My own words about the problem');
  expect(seen).toHaveLength(0);
  // Nothing was lost on the screen behind: it still says the game cannot start.
  await dialog(page).getByRole('button', { name: 'Close', exact: true }).click();
  await expect(screen(page)).toHaveAttribute('data-loading-state', 'cannot-start-retried');
});

test('the server answers with an error: the report says so and keeps the text', async ({
  page,
}) => {
  test.setTimeout(150000);
  const seen = await withFeedbackService(page, [{ status: 500, body: { error: 'x' } }]);
  await failedRetry(page);
  await report(page).click();
  await message(page).fill('Please look at this');
  await dialog(page).getByRole('button', { name: 'SEND', exact: true }).click();
  await expect(dialog(page)).toContainText('Your report was not sent.');
  await expect(message(page)).toHaveValue('Please look at this');
  expect(seen).toHaveLength(1);
});
