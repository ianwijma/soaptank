import { afterEach, expect, test } from 'bun:test';
import {
  browserFeedbackClient,
  FEEDBACK_FILES_TIMEOUT_MS,
  FEEDBACK_TIMEOUT_MS,
  sendTimeoutMs,
  withTimeout,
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

test('a 400 about the files sends the text alone; a second 400 is the error', async () => {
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
  expect([...forms[1].keys()]).toEqual(['message', 'details', 'turnstileToken']);
  expect(leftOutOf(forms[1])).toEqual([
    { file: 'screenshot', reason: 'refused' },
    { file: 'profile', reason: 'refused' },
    { file: 'run', reason: 'refused' },
  ]);

  const again = backend([
    { status: 400, body: { error: 'bad_body' } },
    { status: 400, body: { error: 'bad_body' } },
  ]);
  expect(await browserFeedbackClient().send({ ...REPORT, files: FILES })).toEqual({
    kind: 'error',
  });
  expect(again).toHaveLength(2);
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
      { status: 400, body: { error: 'bad_body' } },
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
