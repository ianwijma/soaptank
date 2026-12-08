import { describe, expect, test } from 'bun:test';
import { ModerationAnswerError } from '../src/game/core/moderation-api';
import {
  WRITTEN_REASON_MAX,
  logLine,
  logPath,
  personName,
  readInbox,
  readLog,
  readTankView,
  stamp,
  timeAgo,
  writtenReasonProblem,
  type LogEntry,
} from '../src/game/core/moderation-queue';
import { actionProblem } from '../src/game/core/moderation-text';
import { REPORT_REASONS } from '../src/game/core/report-reasons';
import { createModerationClient } from '../src/game/services/moderation-client';
import { queueCalls } from '../src/game/services/moderation-calls';

const person = (id = 'u1', handle: string | null = 'suds_lord') => ({ id, handle });

const inboxItem = (over: Record<string, unknown> = {}) => ({
  tankId: 'tank-1',
  name: 'Drain Dragon',
  latestVersion: 2,
  publisher: person(),
  openReports: 3,
  newestReportAt: 2000,
  oldestReportAt: 1000,
  ...over,
});

const version = (over: Record<string, unknown> = {}) => ({
  version: 1,
  code: 'CODE',
  tier: 5,
  usableAsEnemy: true,
  usableByPlayer: false,
  changeNote: null,
  publishedAt: 1000,
  stats: { tier: 5 },
  statsVersion: 1,
  ...over,
});

const tankView = (over: Record<string, unknown> = {}) => ({
  tank: {
    id: 'tank-1',
    name: 'Drain Dragon',
    latestVersion: 2,
    publisher: person(),
    createdAt: 1,
    updatedAt: 2,
    removed: null,
  },
  versions: [version(), version({ version: 2 })],
  openReports: [
    {
      id: 'r1',
      version: 2,
      reason: 'broken_or_unfair',
      createdAt: 3000,
      reporter: person('u2', 'tubcaptain'),
    },
    {
      id: 'r2',
      version: null,
      reason: 'spam_or_copy',
      createdAt: 2000,
      reporter: person('u3', null),
    },
  ],
  handledReports: 4,
  ...over,
});

const logEntry = (over: Record<string, unknown> = {}) => ({
  id: 7,
  at: 5000,
  action: 'tank_removed',
  actor: person('m1', 'mod_ripple'),
  target: { type: 'tank', id: 'tank-1' },
  tank: { id: 'tank-1', name: 'Drain Dragon', version: null, publisher: person() },
  user: null,
  note: 'Copied from another tank.',
  undone: null,
  ...over,
});

describe('reading the inbox', () => {
  test('a good answer is read', () => {
    const inbox = readInbox({ total: 5, items: [inboxItem(), inboxItem({ tankId: 'tank-2' })] });
    expect(inbox.total).toBe(5);
    expect(inbox.items.map((i) => i.tankId)).toEqual(['tank-1', 'tank-2']);
    expect(inbox.items[0]).toMatchObject({ name: 'Drain Dragon', openReports: 3 });
  });

  test('a deleted publisher has no handle and is "deleted user"', () => {
    const inbox = readInbox({ total: 1, items: [inboxItem({ publisher: person('u9', null) })] });
    expect(personName(inbox.items[0]!.publisher)).toBe('deleted user');
  });

  test.each([
    ['not an object', []],
    ['no list', { total: 0 }],
    ['an item with a bad tank id', { total: 1, items: [inboxItem({ tankId: '../x' })] }],
    ['an item with no reports', { total: 1, items: [inboxItem({ openReports: 0 })] }],
    ['a text count', { total: '1', items: [] }],
    ['a publisher with no id', { total: 1, items: [inboxItem({ publisher: { handle: 'x' } })] }],
  ])('%s is refused', (_, answer) => {
    expect(() => readInbox(answer)).toThrow(ModerationAnswerError);
  });
});

describe('reading one tank', () => {
  test('a good answer is read, reporters without a handle too', () => {
    const view = readTankView(tankView());
    expect(view.tank.name).toBe('Drain Dragon');
    expect(view.versions.map((v) => v.version)).toEqual([1, 2]);
    expect(view.openReports.map((r) => r.reason)).toEqual(['broken_or_unfair', 'spam_or_copy']);
    expect(view.openReports[1]!.version).toBeNull();
    expect(personName(view.openReports[1]!.reporter)).toBe('deleted user');
    expect(view.handledReports).toBe(4);
  });

  test('a removed tank (the owner sees it) says when', () => {
    const view = readTankView(
      tankView({ tank: { ...tankView().tank, removed: { at: 9, by: 'm1' } } }),
    );
    expect(view.tank.removed).toEqual({ at: 9, by: 'm1' });
  });

  test('every one of the four reasons is read, and nothing else', () => {
    for (const reason of REPORT_REASONS) {
      const report = tankView().openReports[0]!;
      expect(
        readTankView(tankView({ openReports: [{ ...report, reason }] })).openReports,
      ).toHaveLength(1);
    }
    const report = tankView().openReports[0]!;
    expect(() => readTankView(tankView({ openReports: [{ ...report, reason: 'other' }] }))).toThrow(
      ModerationAnswerError,
    );
  });

  test.each([
    ['no versions', { versions: 'x' }],
    ['a version with no code', { versions: [version({ code: 4 })] }],
    [
      'a report with a free-text reason',
      { openReports: [{ ...tankView().openReports[0], reason: 'He was rude to me.' }] },
    ],
    [
      'a report with no reporter',
      { openReports: [{ ...tankView().openReports[0], reporter: null }] },
    ],
    ['no handled count', { handledReports: null }],
  ])('an answer with %s is refused', (_, over) => {
    expect(() => readTankView(tankView(over))).toThrow(ModerationAnswerError);
  });
});

describe('reading the log', () => {
  test('a good page is read, with its cursor', () => {
    const page = readLog({ items: [logEntry(), logEntry({ id: 6 })], nextBefore: 6 });
    expect(page.items.map((e) => e.id)).toEqual([7, 6]);
    expect(page.nextBefore).toBe(6);
    expect(readLog({ items: [], nextBefore: null }).nextBefore).toBeNull();
  });

  test('an entry the owner undid says who and when', () => {
    const page = readLog({
      items: [logEntry({ undone: { at: 9000, by: person('o', 'owner') } })],
      nextBefore: null,
    });
    expect(page.items[0]!.undone).toEqual({ at: 9000, by: person('o', 'owner') });
  });

  test.each([
    ['no list', { nextBefore: null }],
    ['an entry with no actor', { items: [logEntry({ actor: undefined })], nextBefore: null }],
    ['a cursor that is no number', { items: [], nextBefore: 'x' }],
    ['an entry with a text time', { items: [logEntry({ at: 'soon' })], nextBefore: null }],
  ])('a page with %s is refused', (_, answer) => {
    expect(() => readLog(answer)).toThrow(ModerationAnswerError);
  });

  test('the address asks for the tank and its publisher, and older entries by the cursor', () => {
    expect(logPath({})).toBe('/moderation/log');
    expect(logPath({ tank: 't1', publisher: 'p1' })).toBe('/moderation/log?tank=t1&publisher=p1');
    expect(logPath({ tank: 't1', publisher: 'p1', before: 12 })).toBe(
      '/moderation/log?tank=t1&publisher=p1&before=12',
    );
    expect(logPath({ tank: 'a b/c' })).toBe('/moderation/log?tank=a%20b%2Fc');
  });
});

describe('what a log line says', () => {
  const sentence = (over: Record<string, unknown>) => {
    const line = logLine(
      readLog({ items: [logEntry(over)], nextBefore: null }).items[0] as LogEntry,
    );
    return `${line.actor} ${line.parts.map((p) => p.text).join('')}`;
  };

  test('removals, restores, reports and bans have a sentence each', () => {
    expect(sentence({})).toBe('mod_ripple removed Drain Dragon');
    expect(sentence({ action: 'tank_restored' })).toBe('mod_ripple restored Drain Dragon');
    expect(
      sentence({
        action: 'report_dismissed',
        tank: { id: 't', name: 'Foam Dart', version: 2, publisher: person() },
      }),
    ).toBe('mod_ripple dismissed a report on Foam Dart v2');
    expect(sentence({ action: 'report_confirmed' })).toBe(
      'mod_ripple confirmed a report on Drain Dragon',
    );
    const user = { user: person('u5', 'lather_lad'), tank: null };
    expect(sentence({ action: 'user_banned', ...user })).toBe('mod_ripple banned lather_lad');
    expect(sentence({ action: 'user_unbanned', ...user })).toBe(
      'mod_ripple lifted the ban on lather_lad',
    );
    expect(sentence({ action: 'ban_removed', ...user })).toBe(
      'mod_ripple removed a ban of lather_lad',
    );
    expect(sentence({ action: 'user_report_blocked', ...user })).toBe(
      'mod_ripple blocked reports from lather_lad',
    );
    expect(sentence({ action: 'user_report_unblocked', ...user })).toBe(
      'mod_ripple let lather_lad report again',
    );
    expect(sentence({ action: 'moderator_appointed', ...user })).toBe(
      'mod_ripple appointed lather_lad moderator',
    );
  });

  test('a deleted actor or account is "deleted user", an unknown kind is its own word', () => {
    expect(
      sentence({
        actor: person('m', null),
        action: 'user_banned',
        user: person('u', null),
        tank: null,
      }),
    ).toBe('deleted user banned deleted user');
    expect(sentence({ action: 'something_new' })).toBe('mod_ripple something new');
  });

  test('the tone marks removals, restores and the rest', () => {
    const tone = (action: string) =>
      logLine(readLog({ items: [logEntry({ action })], nextBefore: null }).items[0] as LogEntry)
        .tone;
    expect(tone('tank_removed')).toBe('removal');
    expect(tone('user_banned')).toBe('removal');
    expect(tone('tank_restored')).toBe('restore');
    expect(tone('report_dismissed')).toBe('neutral');
  });
});

describe('times', () => {
  const now = Date.UTC(2026, 11, 8, 12, 0, 0);
  test.each([
    [30_000, 'just now'],
    [5 * 60_000, '5 min ago'],
    [2 * 3_600_000, '2 h ago'],
    [30 * 3_600_000, 'yesterday'],
    [9 * 24 * 3_600_000, '29 Nov'],
  ])('%p ms ago reads "%s"', (age, text) => {
    expect(timeAgo(now, now - age, 'UTC')).toBe(text);
  });

  test('a log time is the day, the month and the time of day', () => {
    expect(stamp(Date.UTC(2026, 11, 3, 9, 40), 'UTC')).toBe('3 Dec, 09:40');
  });
});

describe('the written reason (decision 133)', () => {
  test('it is needed, and plain text of 1 to 500 characters', () => {
    expect(writtenReasonProblem('')).toBe('Write a reason.');
    expect(writtenReasonProblem('   \n ')).toBe('Write a reason.');
    expect(writtenReasonProblem('Copied from another tank.')).toBeNull();
    expect(writtenReasonProblem('a'.repeat(WRITTEN_REASON_MAX))).toBeNull();
    expect(writtenReasonProblem('a'.repeat(WRITTEN_REASON_MAX + 1))).toContain('at most 500');
    // Space around it is cut, as the call cuts it.
    expect(writtenReasonProblem(`  ${'a'.repeat(WRITTEN_REASON_MAX)}  `)).toBeNull();
    expect(writtenReasonProblem('two\nlines')).toBeNull();
    expect(writtenReasonProblem('bell\u0007')).toBe('A reason is plain text.');
    expect(writtenReasonProblem('hidden​mark')).toBe('A reason is plain text.');
  });

  test('what to say when the server refuses an action', () => {
    expect(actionProblem('conflict', 'no_open_report')).toContain('someone handled it');
    expect(actionProblem('conflict', 'already_banned')).toContain('already banned');
    expect(actionProblem('conflict', null)).toContain('refreshed');
    expect(actionProblem('forbidden', null)).toContain('may not act');
    expect(actionProblem('bad-request', 'reason_needed')).toContain('1 to 500');
    expect(actionProblem('unreachable', null)).toContain('cannot be reached');
  });
});

describe('the calls of the queue', () => {
  const seen: { url: string; init: RequestInit }[] = [];
  const fetchFn = (async (input: string | URL | Request, init: RequestInit = {}) => {
    seen.push({ url: String(input), init });
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  }) as typeof fetch;
  const calls = queueCalls(
    createModerationClient({ baseUrl: 'https://api.example', fetch: fetchFn }),
  );

  test('remove, dismiss and ban send the right address and the cut reason', async () => {
    seen.length = 0;
    await calls.remove('tank-1', '  Copied.  ');
    await calls.dismiss('tank-1');
    await calls.ban('u/1', ' Spam. ');
    expect(seen.map((s) => `${s.init.method} ${s.url}`)).toEqual([
      'POST https://api.example/moderation/tanks/tank-1/remove',
      'POST https://api.example/moderation/tanks/tank-1/dismiss',
      'POST https://api.example/moderation/accounts/u%2F1/ban',
    ]);
    expect(seen.map((s) => s.init.body)).toEqual([
      '{"reason":"Copied."}',
      '{}',
      '{"reason":"Spam."}',
    ]);
  });

  test('an answer that is not ok is not taken for success', async () => {
    const odd = queueCalls(
      createModerationClient({
        baseUrl: 'https://api.example',
        fetch: (async () =>
          new Response('{"ok":false}', { status: 200 })) as unknown as typeof fetch,
      }),
    );
    await expect(odd.dismiss('t')).rejects.toMatchObject({ kind: 'bad-answer' });
  });
});
