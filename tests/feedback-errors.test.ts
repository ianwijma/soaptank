import { afterEach, expect, test } from 'bun:test';
import { MAX_FEEDBACK_DETAILS_BYTES } from '../server/src/limits';
import { buildFeedbackDetails } from '../src/game/core/feedback-details';
import {
  clipErrorMessage,
  consoleText,
  ErrorLog,
  errorText,
  FEEDBACK_ERROR_MAX_CHARACTERS,
  FEEDBACK_ERRORS_KEPT,
  reportableErrors,
} from '../src/game/core/feedback-errors';
import { detailsJson, FEEDBACK_DETAILS_MAX_BYTES } from '../src/game/core/feedback-form';
import {
  capturedErrors,
  installErrorCapture,
  resetErrorCaptureForTests,
} from '../src/game/services/error-capture';

afterEach(() => resetErrorCaptureForTests());

test('the plan keeps the last 20 errors', () => {
  expect(FEEDBACK_ERRORS_KEPT).toBe(20);
});

test('the log keeps the last 20, oldest first, each with its time', () => {
  const log = new ErrorLog();
  for (let n = 0; n < 25; n++)
    log.add('console', `error ${n}`, new Date(Date.UTC(2026, 11, 12, 10, 0, n)));
  const list = log.list();
  expect(list).toHaveLength(20);
  expect(list[0]).toEqual({
    time: '2026-12-12T10:00:05.000Z',
    kind: 'console',
    message: 'error 5',
  });
  expect(list.at(-1)!.message).toBe('error 24');
  // A copy: changing it changes nothing in the log.
  list[0].message = 'changed';
  expect(log.list()[0].message).toBe('error 5');
});

test('values become text: an error by name and message, text as is, the rest as JSON', () => {
  expect(errorText(new TypeError('x is not a function'))).toBe('TypeError: x is not a function');
  expect(errorText('plain')).toBe('plain');
  expect(errorText({ code: 7 })).toBe('{"code":7}');
  expect(errorText(undefined)).toBe('undefined');
  expect(errorText(10n)).toBe('10');
  const loop: Record<string, unknown> = {};
  loop.self = loop;
  expect(errorText(loop)).toBe('[object Object]');
  expect(consoleText(['The run could not be saved.', new Error('quota')])).toBe(
    'The run could not be saved. Error: quota',
  );
});

test('the details keep only entries of the listed shape, at most 20', () => {
  const good = { time: '2026-12-12T10:00:00.000Z', kind: 'error' as const, message: 'Boom' };
  const out = buildFeedbackDetails({
    build: { version: '1' },
    errors: [
      good,
      { ...good, kind: 'warning' },
      { ...good, message: 3 },
      { ...good, extra: 'Ian' },
      null,
    ] as never,
  });
  expect(out.errors).toEqual([good, good]);
  expect(reportableErrors(Array.from({ length: 30 }, () => good))).toHaveLength(20);
  expect(reportableErrors('x')).toEqual([]);
});

test('each message is cut at 500 characters, never inside a character (decision 132)', () => {
  expect(FEEDBACK_ERROR_MAX_CHARACTERS).toBe(500);
  expect(clipErrorMessage('short')).toBe('short');
  expect(clipErrorMessage('x'.repeat(500))).toBe('x'.repeat(500));
  expect(clipErrorMessage('x'.repeat(10_000))).toBe('x'.repeat(500));
  // Counted by character: 500 emoji are 1,000 UTF-16 units, and none is split.
  const emoji = '😀'.repeat(600);
  expect(Array.from(clipErrorMessage(emoji))).toEqual(Array(500).fill('😀'));
  expect(clipErrorMessage('a' + '😀'.repeat(600), 2)).toBe('a😀');
  // At capture time, so the log holds no more than the cut message.
  const log = new ErrorLog();
  log.add('error', 'y'.repeat(1_000_000));
  expect(log.list()[0].message).toBe('y'.repeat(500));
  // A console call stops turning values into text once it has enough.
  let read = false;
  const late = {
    toJSON() {
      read = true;
      return 'late';
    },
  };
  expect(consoleText(['z'.repeat(600), late])).toBe('z'.repeat(500));
  expect(read).toBe(false);
  expect(consoleText(['a', 'b'], 3)).toBe('a b');
  // The stop counts characters too: 300 emoji are 600 units but 300 characters, so TAIL is read.
  expect(consoleText(['😀'.repeat(300), 'TAIL'])).toBe(`${'😀'.repeat(300)} TAIL`);
});

test('the newest error alone can no longer push out all the others (decision 132)', () => {
  const errors = Array.from({ length: 20 }, (_, n) => ({
    time: '2026-12-12T10:00:00.000Z',
    kind: 'console' as const,
    message: n === 19 ? 'x'.repeat(100_000) : `error ${n}`,
  }));
  const sent = JSON.parse(detailsJson(buildFeedbackDetails({ build: { version: '1' }, errors })))
    .errors as { message: string }[];
  expect(sent).toHaveLength(20);
  expect(sent[0].message).toBe('error 0');
  expect(sent.at(-1)!.message).toBe('x'.repeat(500));
});

test("the details stay within the backend's limit: the oldest errors go first", () => {
  expect(FEEDBACK_DETAILS_MAX_BYTES).toBe(MAX_FEEDBACK_DETAILS_BYTES);
  // Cut at 500 characters, a message of characters JSON writes as `\u0001` is still 3,000 bytes,
  // so 20 of them pass the limit.
  const errors = Array.from({ length: 20 }, (_, n) => ({
    time: '2026-12-12T10:00:00.000Z',
    kind: 'console' as const,
    message: `${n} ${'\u0001'.repeat(3000)}`,
  }));
  const details = buildFeedbackDetails({ build: { version: '1' }, errors });
  const json = detailsJson(details);
  expect(new TextEncoder().encode(json).length).toBeLessThanOrEqual(MAX_FEEDBACK_DETAILS_BYTES);
  const sent = JSON.parse(json).errors as { message: string }[];
  expect(sent.length).toBeGreaterThan(0);
  expect(sent.length).toBeLessThan(20);
  expect(sent.every(({ message }) => message.length <= 500)).toBe(true);
  // The newest are kept.
  expect(sent.at(-1)!.message.startsWith('19 ')).toBe(true);
  // Within the limit nothing is dropped.
  const small = buildFeedbackDetails({ build: { version: '1' }, errors: errors.slice(0, 2) });
  expect(detailsJson(small)).toBe(JSON.stringify(small));
});

/** A window and console stand-in. */
function stage() {
  const target = new EventTarget();
  const printed: unknown[][] = [];
  const sink = { error: (...values: unknown[]) => void printed.push(values) };
  return { target, sink, printed };
}

test('the capture takes console errors, uncaught errors and unhandled rejections', () => {
  const { target, sink, printed } = stage();
  expect(capturedErrors()).toEqual([]);
  installErrorCapture(target, sink);
  sink.error('Profile upgrade failed.', new RangeError('bad version'));
  target.dispatchEvent(
    Object.assign(new Event('error'), { error: new TypeError('a is undefined'), message: 'x' }),
  );
  target.dispatchEvent(
    Object.assign(new Event('error'), { error: null, message: 'Script error.' }),
  );
  target.dispatchEvent(Object.assign(new Event('unhandledrejection'), { reason: 'lost' }));
  // The console still prints it.
  expect(printed).toEqual([['Profile upgrade failed.', new RangeError('bad version')]]);
  const list = capturedErrors();
  expect(list.map(({ kind, message }) => [kind, message])).toEqual([
    ['console', 'Profile upgrade failed. RangeError: bad version'],
    ['error', 'TypeError: a is undefined'],
    ['error', 'Script error.'],
    ['rejection', 'lost'],
  ]);
  for (const { time } of list) expect(new Date(time).toISOString()).toBe(time);
});

test('the capture is installed once; a second call keeps the first', () => {
  const first = stage();
  const log = installErrorCapture(first.target, first.sink);
  const second = stage();
  expect(installErrorCapture(second.target, second.sink)).toBe(log);
  second.sink.error('not captured');
  first.sink.error('captured');
  expect(capturedErrors().map(({ message }) => message)).toEqual(['captured']);
});
