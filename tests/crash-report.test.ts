import { describe, expect, test } from 'bun:test';
import {
  buildCrashReport,
  crashGroup,
  CRASH_GROUP_MAX_BYTES,
  markRepaired,
  type CrashFacts,
} from '../src/game/core/crash-report';
import { buildFeedbackDetails } from '../src/game/core/feedback-details';
import {
  addLeftOut,
  detailsJson,
  FEEDBACK_ERROR_NOTE,
  feedbackSentItems,
} from '../src/game/core/feedback-form';
import {
  MAX_FEEDBACK_DETAILS_BYTES,
  MAX_FEEDBACK_DETAILS_DEPTH,
  MAX_FEEDBACK_DETAILS_VALUES,
} from '../server/src/limits';
import { feedbackIssue, GITHUB_BODY_LIMIT } from '../server/src/routes/feedback';

const bytes = (text: string) => new TextEncoder().encode(text).length;

const error = Object.assign(new TypeError('x is not a function at https://a.test/app.js'), {
  stack: `TypeError: x is not a function\n${'    at step (https://a.test/_next/chunk.js:1:2)\n'.repeat(200)}`,
});

/** Everything at its largest. */
const full: CrashFacts = {
  kind: 'repair',
  error,
  componentStack: '\n    at GameShell (chunk.js:1:2)'.repeat(300),
  repair: {
    tries: Array.from({ length: 30 }, (_, n) => ({
      step: n ? 'B' : 'A',
      start: n * 1234,
      duration: 456,
      ended: 'timeout',
    })),
    lost: Array.from({ length: 30 }, (_, n) => n * 1000),
    restored: Array.from({ length: 30 }, (_, n) => n * 1100),
    losses: 30,
  },
  sinceStart: 61234,
  sinceHidden: 2500,
  visible: true,
  randomState: 4123456789,
  log: Array.from({ length: 80 }, (_, n) => `line ${n} ${'é'.repeat(300)}`),
};

const game = {
  build: { version: '2.0.0', commit: 'abc1234' },
  tank: { code: 'c'.repeat(600) },
  run: { level: 7, growth: 3, health: 50, kills: 9, frames: 800, paused: false },
  errors: Array.from({ length: 20 }, (_, n) => ({
    time: '2026-12-24T10:00:00.000Z',
    kind: 'console' as const,
    message: `error ${n} ${'é'.repeat(490)}`,
  })),
};

/** The server's bounds (`withinBounds` there): levels and values in all. */
function measure(value: unknown, depth = 0): { values: number; depth: number } {
  if (typeof value !== 'object' || value === null) return { values: 1, depth };
  const inner = Object.values(value).map((child) => measure(child, depth + 1));
  return {
    values: 1 + inner.reduce((sum, one) => sum + one.values, 0),
    depth: Math.max(depth, ...inner.map((one) => one.depth)),
  };
}

describe('the crash report', () => {
  test('holds the fault, the repair and what happened just before, in seconds', () => {
    const group = crashGroup({ ...full, log: ['one'], componentStack: undefined });
    expect(group).toMatchObject({
      kind: 'repair',
      name: 'TypeError',
      message: 'x is not a function at https://a.test/app.js',
      secondsSinceStart: 61.2,
      secondsSinceHidden: 2.5,
      visible: true,
      randomState: 4123456789,
      log: ['one'],
    });
    expect(group.repairSteps).toHaveLength(20);
    expect(group.repairSteps![19]).toEqual({
      step: 'B',
      start: 35.8,
      duration: 0.5,
      ended: 'timeout',
    });
    expect(group.contextLost).toHaveLength(20);
    expect(crashGroup({ ...full, error: undefined }).name).toBe('PictureRepair');
  });

  test('keeps the group under 12 KB: log lines go first, then the ends of the stacks', () => {
    const group = crashGroup(full);
    expect(bytes(JSON.stringify(group))).toBeLessThanOrEqual(CRASH_GROUP_MAX_BYTES);
    expect(group.stack!.startsWith('TypeError: x is not a function')).toBe(true);
    // The newest lines are the ones that stay.
    if (group.log!.length) expect(group.log!.at(-1)).toContain('line 79');
    expect(group.log!.length).toBeLessThan(50);
  });

  test('over 32 KB it cuts log lines, then old errors, then the ends of the stacks', () => {
    const details = buildFeedbackDetails(
      buildCrashReport({ ...full, log: ['a', 'b'], componentStack: undefined }, game, 'Chip'),
    );
    const whole = bytes(JSON.stringify(details));
    const cut = (max: number) => JSON.parse(detailsJson(details, max)) as typeof details;
    const oneLine = cut(whole - 1);
    expect(oneLine.crash!.log).toEqual(['b']);
    expect(oneLine.errors).toHaveLength(20);
    const fewer = cut(whole - 2000);
    expect(fewer.crash!.log).toEqual([]);
    expect(fewer.errors!.length).toBeLessThan(20);
    expect(fewer.errors!.at(-1)!.message).toStartWith('error 19');
    expect(fewer.crash!.stack).toBe(details.crash!.stack);
    const least = cut(3000);
    expect(least.errors).toEqual([]);
    expect(least.crash!.stack!.length).toBeLessThan(details.crash!.stack!.length);
  });

  test("a full report passes the server's limits and fits its issue", () => {
    const details = buildFeedbackDetails(buildCrashReport(full, game, 'ANGLE (Chip)'));
    expect(details.graphics).toEqual({ renderer: 'ANGLE (Chip)', contextLostCount: 30 });
    const json = detailsJson(addLeftOut(markRepaired(details), []));
    expect(bytes(json)).toBeLessThanOrEqual(MAX_FEEDBACK_DETAILS_BYTES);
    const sent = JSON.parse(json) as Record<string, unknown>;
    const size = measure(sent);
    expect(size.values).toBeLessThanOrEqual(MAX_FEEDBACK_DETAILS_VALUES);
    expect(size.depth).toBeLessThanOrEqual(MAX_FEEDBACK_DETAILS_DEPTH);
    const issue = feedbackIssue('Game crash', sent, 'https://soaptank.wijma.cloud', null, '2.0.0', {
      names: ['screenshot.webp', 'profile.json.gz', 'run.json.gz'],
      state: 'pending',
    });
    expect(issue.body.length).toBeLessThanOrEqual(GITHUB_BODY_LIMIT);
  });

  test('lists the error, chip, browser, version, level and tank, each with its value', () => {
    const details = buildFeedbackDetails(buildCrashReport(full, game, 'Chip'));
    const items = feedbackSentItems(details, { screenshot: true, profile: true, run: true });
    expect(items.map((item) => item.title)).toEqual([
      'Screenshot',
      'Save',
      'Error',
      'Graphics chip',
      'Browser',
      'Game version',
      'Level',
      'Tank',
      'Game details',
    ]);
    expect(items[2]).toMatchObject({
      text: 'TypeError: x is not a function at https://a.test/app.js',
      note: FEEDBACK_ERROR_NOTE,
    });
    expect(items[6]!.text).toBe('7');
    expect(JSON.stringify(items)).not.toContain('Wave');
  });

  test('says that the repair succeeded only once it did', () => {
    const details = buildCrashReport(full, game);
    expect(details.crash!.repairSucceeded).toBeUndefined();
    expect(buildFeedbackDetails(markRepaired(details)).crash!.repairSucceeded).toBe(true);
  });
});
