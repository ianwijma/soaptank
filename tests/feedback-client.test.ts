import { afterEach, expect, test } from 'bun:test';
import {
  detailsJson,
  FEEDBACK_OLD_SERVER_BODY_MARGIN_BYTES,
  FEEDBACK_OLD_SERVER_BODY_MAX_BYTES,
  feedbackRequestBytes,
} from '../src/game/core/feedback-form';
import {
  browserFeedbackClient,
  createCheck,
  FEEDBACK_FILES_TIMEOUT_MS,
  FEEDBACK_TIMEOUT_MS,
  sendTimeoutMs,
  withTimeout,
  type TurnstileApi,
} from '../src/game/services/feedback-client';

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

/** A fetch that never answers, but stops when its request is aborted. */
function stalledFetch(seen: { aborted: boolean }) {
  return ((_input: unknown, init?: RequestInit) =>
    new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => {
        seen.aborted = true;
        reject(new DOMException('aborted', 'AbortError'));
      });
    })) as typeof fetch;
}

test('withTimeout gives the answer, or the fallback when the work fails or is too slow', async () => {
  expect(await withTimeout(Promise.resolve('key'), null, 50)).toBe('key');
  expect(await withTimeout(Promise.reject(new Error('x')), null, 50)).toBeNull();
  expect(await withTimeout(new Promise<string>(() => {}), null, 20)).toBeNull();
});

test('a stalled site key request ends in no key (Unavailable) and is aborted', async () => {
  const seen = { aborted: false };
  globalThis.fetch = stalledFetch(seen);
  const started = Date.now();
  expect(await browserFeedbackClient({ configTimeoutMs: 30 }).siteKey()).toBeNull();
  expect(Date.now() - started).toBeLessThan(1000);
  expect(seen.aborted).toBe(true);
});

test('the site key is read from the game server; a failed or empty answer is no key', async () => {
  const answer = (status: number, body: unknown) =>
    (async () => Response.json(body, { status })) as unknown as typeof fetch;
  globalThis.fetch = answer(200, { turnstileSiteKey: ' 0xkey ' });
  expect(await browserFeedbackClient().siteKey()).toBe('0xkey');
  globalThis.fetch = answer(200, { turnstileSiteKey: null });
  expect(await browserFeedbackClient().siteKey()).toBeNull();
  globalThis.fetch = answer(500, { turnstileSiteKey: '0xkey' });
  expect(await browserFeedbackClient().siteKey()).toBeNull();
  globalThis.fetch = (async () => {
    throw new TypeError('offline');
  }) as unknown as typeof fetch;
  expect(await browserFeedbackClient().siteKey()).toBeNull();
});

/** A Turnstile stand-in that keeps the options it was rendered with and counts resets/removes. */
function fakeTurnstile() {
  const seen = {
    renders: 0,
    resets: 0,
    removes: 0,
    options: null as null | Parameters<TurnstileApi['render']>[1],
  };
  const api: TurnstileApi = {
    render(_container, options) {
      seen.renders++;
      seen.options = options;
      return 'w1';
    },
    reset() {
      seen.resets++;
    },
    remove() {
      seen.removes++;
    },
  };
  return { api, seen };
}
const BOX = { replaceChildren() {} } as unknown as HTMLElement;
const noop = () => {};
const load = (api: TurnstileApi | null) => async () => api;
const tick = () => new Promise((resolve) => setTimeout(resolve, 5));

test('the check starts at once, with the interaction-only options, before any send', async () => {
  const { api, seen } = fakeTurnstile();
  createCheck(load(api), 'key', BOX, noop);
  await tick();
  expect(seen.renders).toBe(1);
  expect(seen.options).toMatchObject({
    sitekey: 'key',
    execution: 'render',
    appearance: 'interaction-only',
    'refresh-expired': 'never',
  });
});

test('a token that is ready is given at once; every send after it gets a fresh one', async () => {
  const { api, seen } = fakeTurnstile();
  const check = createCheck(load(api), 'key', BOX, noop);
  await tick();
  seen.options!.callback('first');
  expect(await check.token()).toEqual({ token: 'first' });
  // The next send starts a new check (reset) and waits for its token.
  const next = check.token();
  await tick();
  expect(seen.resets).toBe(1);
  seen.options!.callback('second');
  expect(await next).toEqual({ token: 'second' });
});

test('a send that comes while the check runs waits for it', async () => {
  const { api, seen } = fakeTurnstile();
  const check = createCheck(load(api), 'key', BOX, noop);
  await tick();
  const waiting = check.token();
  seen.options!.callback('late');
  expect(await waiting).toEqual({ token: 'late' });
});

test('while the player is asked to click, the check does not time out', async () => {
  const { api, seen } = fakeTurnstile();
  const asked: boolean[] = [];
  const check = createCheck(load(api), 'key', BOX, (needed) => asked.push(needed), 30);
  await tick();
  seen.options!['before-interactive-callback']();
  const waiting = check.token();
  let ended = false;
  void waiting.then(() => (ended = true));
  await new Promise((resolve) => setTimeout(resolve, 100));
  expect(ended).toBe(false);
  expect(asked).toEqual([true]);
  seen.options!.callback('clicked');
  expect(await waiting).toEqual({ token: 'clicked' });
  expect(asked).toEqual([true, false]);
});

test('no answer and no click asked for: unavailable after the timeout', async () => {
  const { api } = fakeTurnstile();
  const check = createCheck(load(api), 'key', BOX, noop, 30);
  expect(await check.token()).toEqual({ failure: 'unavailable' });
});

test('the limit counts from the send, not from the open: a slow check is still good for a send', async () => {
  const { api, seen } = fakeTurnstile();
  const check = createCheck(load(api), 'key', BOX, noop, 30);
  // The check takes longer than the limit before anyone sends.
  await new Promise((resolve) => setTimeout(resolve, 80));
  const waiting = check.token();
  seen.options!.callback('slow');
  expect(await waiting).toEqual({ token: 'slow' });
});

test('a token that comes after a send timed out is kept for the next send', async () => {
  const { api, seen } = fakeTurnstile();
  const check = createCheck(load(api), 'key', BOX, noop, 30);
  expect(await check.token()).toEqual({ failure: 'unavailable' });
  seen.options!.callback('late');
  expect(await check.token()).toEqual({ token: 'late' });
});

test('the widget does not retry a failed check by itself', async () => {
  const { api, seen } = fakeTurnstile();
  createCheck(load(api), 'key', BOX, noop);
  await tick();
  expect(seen.options!.retry).toBe('never');
});

test('a click asked for while a send already waits stops its timer', async () => {
  const { api, seen } = fakeTurnstile();
  const check = createCheck(load(api), 'key', BOX, noop, 60);
  await tick();
  const waiting = check.token();
  let ended = false;
  void waiting.then(() => (ended = true));
  seen.options!['before-interactive-callback']();
  // Well past the 60 ms limit that was running when the click was asked for.
  await new Promise((resolve) => setTimeout(resolve, 150));
  expect(ended).toBe(false);
  seen.options!.callback('clicked');
  expect(await waiting).toEqual({ token: 'clicked' });
});

test('the timer is set again when the click is done, for the send that waits', async () => {
  const { api, seen } = fakeTurnstile();
  const check = createCheck(load(api), 'key', BOX, noop, 40);
  await tick();
  const waiting = check.token();
  seen.options!['before-interactive-callback']();
  await new Promise((resolve) => setTimeout(resolve, 100));
  const started = Date.now();
  seen.options!['after-interactive-callback']();
  expect(await waiting).toEqual({ failure: 'unavailable' });
  // Not at once: a fresh limit ran from the end of the click.
  expect(Date.now() - started).toBeGreaterThanOrEqual(30);
});

test('the timer runs again once the click is done (a send that comes after it)', async () => {
  const { api, seen } = fakeTurnstile();
  const check = createCheck(load(api), 'key', BOX, noop, 30);
  await tick();
  seen.options!['before-interactive-callback']();
  seen.options!['after-interactive-callback']();
  expect(await check.token()).toEqual({ failure: 'unavailable' });
});

test('a script that cannot be loaded is unavailable; a failed check is failed, and Try again restarts', async () => {
  const none = createCheck(load(null), 'key', BOX, noop);
  expect(await none.token()).toEqual({ failure: 'unavailable' });

  const { api, seen } = fakeTurnstile();
  const check = createCheck(load(api), 'key', BOX, noop);
  await tick();
  seen.options!['error-callback']();
  expect(await check.token()).toEqual({ failure: 'failed' });
  const again = check.token();
  await tick();
  expect(seen.resets).toBe(1);
  seen.options!.callback('retry');
  expect(await again).toEqual({ token: 'retry' });
});

test('a token nobody used that expires is replaced by a new check', async () => {
  const { api, seen } = fakeTurnstile();
  const check = createCheck(load(api), 'key', BOX, noop);
  await tick();
  seen.options!.callback('old');
  seen.options!['expired-callback']();
  await tick();
  expect(seen.resets).toBe(1);
  seen.options!.callback('new');
  expect(await check.token()).toEqual({ token: 'new' });
});

test('remove takes the widget away and ends a waiting send', async () => {
  const { api, seen } = fakeTurnstile();
  const check = createCheck(load(api), 'key', BOX, noop);
  await tick();
  const waiting = check.token();
  check.remove();
  expect(await waiting).toEqual({ failure: 'unavailable' });
  expect(seen.removes).toBe(1);
  expect(await check.token()).toEqual({ failure: 'unavailable' });
});

/** A backend that answers each send with the next answer and keeps the forms it saw. */
function backend(answers: { status: number; body: unknown }[]) {
  const forms: FormData[] = [];
  globalThis.fetch = (async (_input: unknown, init?: RequestInit) => {
    forms.push(init!.body as FormData);
    const answer = answers.shift() ?? { status: 500, body: { error: 'x' } };
    return Response.json(answer.body, { status: answer.status });
  }) as unknown as typeof fetch;
  return forms;
}

const FILES = {
  screenshot: new Blob([new Uint8Array(10)], { type: 'image/webp' }),
  profile: new Blob([new Uint8Array(20)], { type: 'application/gzip' }),
  run: new Blob([new Uint8Array(30)], { type: 'application/gzip' }),
};
const REPORT = {
  message: 'Hi.',
  category: null,
  details: {
    build: { version: '1.0.0' },
    // Every file is sent at first.
    files: { leftOut: [] },
  },
  token: 't',
};
const leftOutOf = (form: FormData) => JSON.parse(String(form.get('details'))).files.leftOut;

test('the files go as multipart parts under the backend’s field names', async () => {
  const forms = backend([{ status: 201, body: { issue: 5 } }]);
  expect(await browserFeedbackClient().send({ ...REPORT, files: FILES })).toEqual({
    kind: 'sent',
    issue: 5,
  });
  const form = forms[0];
  expect([...form.keys()]).toEqual([
    'message',
    'details',
    'turnstileToken',
    'screenshot',
    'profile',
    'run',
  ]);
  expect((form.get('screenshot') as File).name).toBe('screenshot.webp');
  expect((form.get('profile') as File).name).toBe('profile.json.gz');
  expect((form.get('run') as File).size).toBe(30);
});

test('a text report (no files) is the level 1 form', async () => {
  const forms = backend([{ status: 201, body: { issue: 6 } }]);
  await browserFeedbackClient().send({ ...REPORT, category: 'bug' });
  expect([...forms[0].keys()]).toEqual(['message', 'details', 'turnstileToken', 'category']);
});

test('a file the backend refuses is left out and the same report goes again', async () => {
  const forms = backend([
    { status: 413, body: { error: 'attachment_too_large', field: 'run' } },
    { status: 201, body: { issue: 7 } },
  ]);
  expect(await browserFeedbackClient().send({ ...REPORT, files: FILES })).toEqual({
    kind: 'sent',
    issue: 7,
  });
  expect(forms).toHaveLength(2);
  expect(forms[1].has('run')).toBe(false);
  expect(forms[1].has('screenshot')).toBe(true);
  expect(forms[1].get('turnstileToken')).toBe('t');
  // The resend's details say the backend refused it as too large (decision 130); the first
  // send's details do not.
  expect(leftOutOf(forms[0])).toEqual([]);
  expect(leftOutOf(forms[1])).toEqual([{ file: 'run', reason: 'refused-too-large' }]);
});

test('a 400 that names a file leaves that file out; any other 400 is the error', async () => {
  const forms = backend([
    {
      status: 400,
      body: { error: 'bad_body', message: '"screenshot" is a WebP or JPEG picture.' },
    },
    { status: 201, body: { issue: 8 } },
  ]);
  expect(await browserFeedbackClient().send({ ...REPORT, files: FILES })).toEqual({
    kind: 'sent',
    issue: 8,
  });
  expect([...forms[1].keys()]).toEqual(['message', 'details', 'turnstileToken', 'profile', 'run']);
  expect(leftOutOf(forms[1])).toEqual([{ file: 'screenshot', reason: 'refused' }]);

  // An invalid message (or any answer a file did not cause) is the outcome, with no resend.
  const again = backend([
    {
      status: 400,
      body: { error: 'bad_body', message: '"message" is 1 to 2000 characters.' },
    },
    { status: 201, body: { issue: 99 } },
  ]);
  expect(await browserFeedbackClient().send({ ...REPORT, files: FILES })).toEqual({
    kind: 'error',
  });
  expect(again).toHaveLength(1);
});

test('an old backend refuses the diagnostics field: it goes again without it, the other files stay', async () => {
  const withDiagnostics = {
    ...FILES,
    diagnostics: new Blob([new Uint8Array(40)], { type: 'application/gzip' }),
  };
  const forms = backend([
    {
      status: 400,
      body: {
        error: 'bad_body',
        message: 'Files go only in "screenshot", "profile" and "run".',
      },
    },
    { status: 201, body: { issue: 9 } },
  ]);
  expect(await browserFeedbackClient().send({ ...REPORT, files: withDiagnostics })).toEqual({
    kind: 'sent',
    issue: 9,
  });
  expect(forms).toHaveLength(2);
  expect((forms[0].get('diagnostics') as File).name).toBe('diagnostics.json.gz');
  expect([...forms[1].keys()]).toEqual([
    'message',
    'details',
    'turnstileToken',
    'screenshot',
    'profile',
    'run',
  ]);
  expect(leftOutOf(forms[0])).toEqual([]);
  expect(leftOutOf(forms[1])).toEqual([{ file: 'diagnostics', reason: 'refused' }]);

  // A second refusal, this time naming the screenshot, leaves only that file out as well.
  const again = backend([
    { status: 400, body: { error: 'bad_body', message: '"diagnostics" is gzipped JSON.' } },
    {
      status: 400,
      body: { error: 'bad_body', message: '"screenshot" is a WebP or JPEG picture.' },
    },
    { status: 201, body: { issue: 10 } },
  ]);
  expect(await browserFeedbackClient().send({ ...REPORT, files: withDiagnostics })).toEqual({
    kind: 'sent',
    issue: 10,
  });
  expect(again).toHaveLength(3);
  expect([...again[2].keys()]).toEqual(['message', 'details', 'turnstileToken', 'profile', 'run']);
  expect(leftOutOf(again[2])).toEqual([
    { file: 'diagnostics', reason: 'refused' },
    { file: 'screenshot', reason: 'refused' },
  ]);
});

test('a request over the old backend’s whole-body cap is sent without diagnostics, and noted too-large', async () => {
  // The old backend's native limit answers an empty 413 the browser may not even see, so the
  // game decides beforehand. A request exactly at the cap minus the safety margin keeps the file;
  // one byte more drops it.
  expect(FEEDBACK_OLD_SERVER_BODY_MAX_BYTES).toBe(250 * 1024 + 2 * 500 * 1024 + 2000 + 64 * 1024);
  expect(FEEDBACK_OLD_SERVER_BODY_MARGIN_BYTES).toBe(8 * 1024);
  const blob = (bytes: number, type = 'application/gzip') =>
    new Blob([new Uint8Array(bytes)], { type });
  const base = {
    screenshot: blob(250 * 1024, 'image/webp'),
    profile: blob(500 * 1024),
    run: blob(500 * 1024),
  };
  const texts = [REPORT.message, detailsJson(REPORT.details), REPORT.token];
  const room =
    FEEDBACK_OLD_SERVER_BODY_MAX_BYTES -
    FEEDBACK_OLD_SERVER_BODY_MARGIN_BYTES -
    feedbackRequestBytes(texts, [base.screenshot.size, base.profile.size, base.run.size, 0]);
  // Real report sizes keep it with room to spare (a 40 KB file here; the exact room is in `room`).
  expect(room).toBeGreaterThan(40_000);

  const at = backend([{ status: 201, body: { issue: 11 } }]);
  await browserFeedbackClient().send({ ...REPORT, files: { ...base, diagnostics: blob(room) } });
  expect(at).toHaveLength(1);
  expect(at[0].get('diagnostics')).not.toBeNull();
  expect(leftOutOf(at[0])).toEqual([]);

  const over = backend([{ status: 201, body: { issue: 12 } }]);
  expect(
    await browserFeedbackClient().send({
      ...REPORT,
      files: { ...base, diagnostics: blob(room + 1) },
    }),
  ).toEqual({ kind: 'sent', issue: 12 });
  expect(over).toHaveLength(1);
  expect(over[0].get('diagnostics')).toBeNull();
  expect(over[0].get('run')).not.toBeNull();
  expect(leftOutOf(over[0])).toEqual([{ file: 'diagnostics', reason: 'too-large' }]);

  // A normal report keeps its diagnostics.
  const normal = backend([{ status: 201, body: { issue: 13 } }]);
  await browserFeedbackClient().send({
    ...REPORT,
    files: { ...FILES, diagnostics: blob(300 * 1024) },
  });
  expect(normal[0].get('diagnostics')).not.toBeNull();

  // An old backend's nameless 413 that does come through still sends again without diagnostics.
  const small = backend([
    { status: 413, body: { error: 'too_large' } },
    { status: 201, body: { issue: 14 } },
  ]);
  await browserFeedbackClient().send({ ...REPORT, files: { ...FILES, diagnostics: blob(40) } });
  expect(small).toHaveLength(2);
  expect(leftOutOf(small[1])).toEqual([{ file: 'diagnostics', reason: 'refused' }]);
});

test('a message of only line breaks counts 2 bytes a break, so it drops diagnostics at the boundary', async () => {
  // Multipart encoding turns each LF into CRLF: 2,000 breaks weigh 4,000 bytes, not 2,000.
  const message = '\n'.repeat(2000);
  const blob = (bytes: number, type = 'application/gzip') =>
    new Blob([new Uint8Array(bytes)], { type });
  const base = {
    screenshot: blob(250 * 1024, 'image/webp'),
    profile: blob(500 * 1024),
    run: blob(500 * 1024),
  };
  const texts = [message, detailsJson(REPORT.details), REPORT.token];
  const sizes = [base.screenshot.size, base.profile.size, base.run.size, 0];
  const counted = feedbackRequestBytes(texts, sizes);
  // Lone LF, lone CR and CRLF all weigh the same, 2 bytes a break.
  expect(feedbackRequestBytes(['\r'.repeat(2000)], [])).toBe(
    feedbackRequestBytes(['\r\n'.repeat(2000)], []),
  );
  expect(feedbackRequestBytes([message], [])).toBe(feedbackRequestBytes(['x'.repeat(4000)], []));
  const room = FEEDBACK_OLD_SERVER_BODY_MAX_BYTES - FEEDBACK_OLD_SERVER_BODY_MARGIN_BYTES - counted;
  expect(room).toBeGreaterThan(0);

  const at = backend([{ status: 201, body: { issue: 21 } }]);
  await browserFeedbackClient().send({
    ...REPORT,
    message,
    files: { ...base, diagnostics: blob(room) },
  });
  expect(at[0].get('diagnostics')).not.toBeNull();

  // Counted as raw LF it would still fit (2,000 bytes of room more); counted right it does not.
  const over = backend([{ status: 201, body: { issue: 22 } }]);
  await browserFeedbackClient().send({
    ...REPORT,
    message,
    files: { ...base, diagnostics: blob(room + 1) },
  });
  expect(over[0].get('diagnostics')).toBeNull();
  expect(leftOutOf(over[0])).toEqual([{ file: 'diagnostics', reason: 'too-large' }]);
});

test('an answer that may follow an issue is never sent again', async () => {
  const withDiagnostics = {
    ...FILES,
    diagnostics: new Blob([new Uint8Array(40)], { type: 'application/gzip' }),
  };
  for (const status of [201, 500, 502, 504]) {
    const forms = backend([
      { status, body: status === 201 ? { issue: 12 } : { error: 'x' } },
      { status: 201, body: { issue: 13 } },
    ]);
    await browserFeedbackClient().send({ ...REPORT, files: withDiagnostics });
    expect(forms).toHaveLength(1);
  }
});

/** The delays of the send timers, in the order the sends set them. */
function watchTimers() {
  const realSetTimeout = globalThis.setTimeout;
  const delays: number[] = [];
  globalThis.setTimeout = ((handler: () => void, ms?: number) => {
    delays.push(ms ?? 0);
    return realSetTimeout(handler, ms);
  }) as typeof setTimeout;
  return { delays, restore: () => (globalThis.setTimeout = realSetTimeout) };
}

test('a send with files waits 60 s, a text-only send 20 s (decision 134)', async () => {
  expect(FEEDBACK_FILES_TIMEOUT_MS).toBe(60_000);
  expect(FEEDBACK_TIMEOUT_MS).toBe(20_000);
  expect(sendTimeoutMs(3)).toBe(60_000);
  expect(sendTimeoutMs(1)).toBe(60_000);
  expect(sendTimeoutMs(0)).toBe(20_000);
  const timers = watchTimers();
  try {
    backend([{ status: 201, body: { issue: 5 } }]);
    await browserFeedbackClient().send({ ...REPORT, files: FILES });
    backend([{ status: 201, body: { issue: 6 } }]);
    await browserFeedbackClient().send(REPORT);
  } finally {
    timers.restore();
  }
  expect(timers.delays).toEqual([60_000, 20_000]);
});

test('a resend waits as long as what it sends needs (decision 134)', async () => {
  const timers = watchTimers();
  try {
    // A refused file: the resend still carries the others, so it waits 60 s.
    backend([
      { status: 413, body: { error: 'attachment_too_large', field: 'run' } },
      // Then the files are refused: the text goes alone, with 20 s.
      { status: 400, body: { error: 'bad_body', message: 'At most 7 parts.' } },
      { status: 201, body: { issue: 9 } },
    ]);
    expect(await browserFeedbackClient().send({ ...REPORT, files: FILES })).toEqual({
      kind: 'sent',
      issue: 9,
    });
  } finally {
    timers.restore();
  }
  expect(timers.delays).toEqual([60_000, 60_000, 20_000]);
});

test('other answers are not sent again, whatever files the report carries', async () => {
  for (const [status, kind] of [
    [403, 'error'],
    [429, 'error'],
    [502, 'error'],
    [503, 'unavailable'],
  ] as const) {
    const forms = backend([{ status, body: { error: 'x' } }]);
    expect(await browserFeedbackClient().send({ ...REPORT, files: FILES })).toEqual({ kind });
    expect(forms).toHaveLength(1);
  }
});
