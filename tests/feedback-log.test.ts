import { expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createFeedbackLog, MAX_DETAIL, REDACTED } from '../src/game/services/feedback-log';
import { createFrameTimes } from '../src/game/services/frame-times';

const clock = () => {
  let t = 0;
  return () => (t += 5);
};

test('the log keeps events oldest first and drops the oldest past its capacity', () => {
  const log = createFeedbackLog(3, clock());
  expect(log.snapshot()).toEqual([]);
  log.record('a');
  log.record('b', 'x', 7);
  expect(log.snapshot()).toEqual([
    { t: 5, kind: 'a' },
    { t: 10, kind: 'b', detail: 'x', frame: 7 },
  ]);
  log.record('c');
  log.record('d');
  log.record('e');
  expect(log.snapshot().map((event) => event.kind)).toEqual(['c', 'd', 'e']);
});

test('the default capacity is 300', () => {
  const log = createFeedbackLog();
  for (let i = 0; i < 450; i++) log.record('k', String(i));
  const events = log.snapshot();
  expect(events).toHaveLength(300);
  expect(events[0]!.detail).toBe('150');
  expect(events[299]!.detail).toBe('449');
});

test('a snapshot is a copy', () => {
  const log = createFeedbackLog(3, clock());
  log.record('a', 'one');
  const first = log.snapshot();
  first[0]!.detail = 'changed';
  first.push({ t: 0, kind: 'extra' });
  expect(log.snapshot()).toEqual([{ t: 5, kind: 'a', detail: 'one' }]);
  log.record('b');
  expect(first).toHaveLength(2);
});

test('clear empties the log and it works again', () => {
  const log = createFeedbackLog(2, clock());
  log.record('a');
  log.record('b');
  log.record('c');
  log.clear();
  expect(log.snapshot()).toEqual([]);
  log.record('d');
  expect(log.snapshot().map((event) => event.kind)).toEqual(['d']);
});

test('no email, account id, handle or token reaches a snapshot', () => {
  const log = createFeedbackLog(20, clock());
  const accountId = 'acct-sentinel-7781';
  const handle = 'handle-sentinel';
  const token = 'tok_0123456789abcdefghijklmnopqrstuv';
  log.protect([accountId, handle]);
  log.record('email', 'someone@example.com');
  log.record('account', `id ${accountId}`);
  log.record('handle', `by ${handle}`);
  log.record('token', token);
  log.record('long', 'x'.repeat(MAX_DETAIL + 1));
  log.record('fine', 'level 3 offers t-12,t-40');
  const events = log.snapshot();
  const text = JSON.stringify(events);
  for (const secret of ['someone', 'example.com', accountId, handle, token]) {
    expect(text).not.toContain(secret);
  }
  expect(events.slice(0, 5).every((event) => event.detail === REDACTED)).toBe(true);
  expect(events[5]!.detail).toBe('level 3 offers t-12,t-40');
});

test('frame times keep the last samples and summarise them', () => {
  const times = createFrameTimes(4);
  expect(times.summary()).toBeNull();
  for (const ms of [10, 20, 30, 40, 50, 60]) times.push(ms);
  expect(times.samples()).toEqual([30, 40, 50, 60]);
  expect(times.summary()).toEqual({ fps: 22, frameMsP95: 60, frameMsMax: 60, samples: 4 });
});

test('frame time samples are rounded to 0.1 ms and bad values are ignored', () => {
  const times = createFrameTimes(5);
  times.push(16.66);
  times.push(Number.NaN);
  times.push(-3);
  expect(times.samples()).toEqual([16.7]);
});

test('the p95 of 600 samples is the 570th smallest', () => {
  const times = createFrameTimes();
  for (let i = 1; i <= 600; i++) times.push(i);
  expect(times.summary()).toMatchObject({ frameMsP95: 570, frameMsMax: 600, samples: 600 });
  times.push(1000);
  expect(times.samples()).toHaveLength(600);
  expect(times.summary()!.frameMsMax).toBe(1000);
});

test('nothing in the simulation imports the feedback rings', () => {
  const folder = resolve(import.meta.dir, '../src/game/simulation');
  const files = (readdirSync(folder, { recursive: true }) as string[]).filter((name) =>
    /\.tsx?$/.test(name),
  );
  expect(files.length).toBeGreaterThan(0);
  for (const name of files) {
    const text = readFileSync(join(folder, name), 'utf8');
    expect(text).not.toMatch(/feedback-log|frame-times/);
  }
});
