import { describe, expect, test } from 'bun:test';
import { ModerationAnswerError } from '../src/game/core/moderation-api';
import { writtenReasonProblem } from '../src/game/core/moderation-queue';
import { actionProblem } from '../src/game/core/moderation-text';
import {
  dismissedNote,
  longAgo,
  outcomeOf,
  readUserView,
  userChips,
  type UserView,
} from '../src/game/core/moderation-user';
import { createModerationClient } from '../src/game/services/moderation-client';
import { userCalls } from '../src/game/services/moderation-calls';

const DAY = 86_400_000;
const NOW = 1_800_000_000_000;
const person = (id = 'u-mod', handle: string | null = 'mod_squall') => ({ id, handle });

const rawView = (over: Record<string, unknown> = {}) => ({
  account: {
    id: 'u-suds',
    handle: 'suds_lord',
    deleted: false,
    createdAt: NOW - 90 * DAY,
    role: 'player',
    reportBlockedAt: null,
  },
  ban: null,
  chips: { removedTanks: 0, bannedBefore: null },
  bans: [],
  removedTanks: [],
  reports: { counts: { total: 0, open: 0, confirmed: 0, dismissed: 0 }, items: [] },
  ...over,
});

const view = (over: Record<string, unknown> = {}): UserView => readUserView(rawView(over));

describe('reading a user', () => {
  test('an empty history is read as it is', () => {
    const user = view();
    expect(user.account.handle).toBe('suds_lord');
    expect(user.ban).toBeNull();
    expect(user.chips).toEqual({ removedTanks: 0, bannedBefore: null });
    expect(user.removedTanks).toEqual([]);
    expect(user.reports.items).toEqual([]);
  });

  test('bans, removed tanks and reports are read with who and when', () => {
    const user = view({
      ban: { id: 4, givenAt: NOW - DAY, givenBy: person(), reason: 'Spam.' },
      chips: {
        removedTanks: 1,
        bannedBefore: { count: 2, lastGivenAt: NOW - 250 * DAY, lastEndedAt: NOW - 240 * DAY },
      },
      bans: [
        {
          id: 4,
          givenAt: NOW - DAY,
          givenBy: person(),
          reason: 'Spam.',
          endedAt: null,
          endedBy: null,
        },
        {
          id: 2,
          givenAt: NOW - 250 * DAY,
          givenBy: null,
          reason: null,
          endedAt: NOW - 240 * DAY,
          endedBy: person(),
        },
      ],
      removedTanks: [
        {
          entryId: 7,
          tankId: 'tank-old',
          name: 'Old Soap',
          removedAt: NOW - 100 * DAY,
          removedBy: person(),
          reason: 'Copied.',
        },
        {
          entryId: 8,
          tankId: 'tank-gone',
          name: null,
          removedAt: NOW - 90 * DAY,
          removedBy: person('u-x', null),
          reason: null,
        },
      ],
      reports: {
        counts: { total: 2, open: 1, confirmed: 1, dismissed: 0 },
        items: [
          {
            id: 'r1',
            tank: { id: 'tank-1', name: 'Drain Dragon', publisher: person('u-p', 'pat') },
            version: 2,
            reason: 'spam_or_copy',
            filedAt: NOW - DAY,
            outcome: null,
            handledAt: null,
          },
          {
            id: 'r2',
            tank: { id: 'tank-2', name: 'Sponge', publisher: person('u-q', null) },
            version: null,
            reason: 'broken_or_unfair',
            filedAt: NOW - 3 * DAY,
            outcome: 'confirmed',
            handledAt: NOW - 2 * DAY,
          },
        ],
      },
    });
    expect(user.ban?.reason).toBe('Spam.');
    expect(user.bans).toHaveLength(2);
    expect(user.bans[1].givenBy).toBeNull();
    expect(user.removedTanks[1].name).toBeNull();
    expect(user.reports.items.map(outcomeOf)).toEqual(['open', 'confirmed']);
  });

  test('an answer that is not a user is refused whole', () => {
    expect(() => readUserView(null)).toThrow(ModerationAnswerError);
    expect(() => readUserView(rawView({ account: { id: 'x y' } }))).toThrow(ModerationAnswerError);
    expect(() =>
      readUserView(rawView({ account: { ...rawView().account, role: 'owner' } })),
    ).toThrow(ModerationAnswerError);
    expect(() => readUserView(rawView({ bans: 'many' }))).toThrow(ModerationAnswerError);
    expect(() =>
      readUserView(
        rawView({
          reports: {
            counts: { total: 1, open: 1, confirmed: 0, dismissed: 0 },
            items: [
              {
                id: 'r1',
                tank: { id: 't', name: 'T', publisher: person() },
                version: 1,
                reason: 'a free text reason',
                filedAt: 1,
                outcome: null,
                handledAt: null,
              },
            ],
          },
        }),
      ),
    ).toThrow(ModerationAnswerError);
    expect(() =>
      readUserView(rawView({ ban: { id: 0, givenAt: 1, givenBy: null, reason: null } })),
    ).toThrow(ModerationAnswerError);
  });
});

describe('how long ago', () => {
  test.each([
    [0, 'today'],
    [1, 'yesterday'],
    [5, '5 days ago'],
    [13, '13 days ago'],
    [14, '2 weeks ago'],
    [59, '8 weeks ago'],
    [60, '2 months ago'],
    [240, '8 months ago'],
    [729, '24 months ago'],
    [730, '2 years ago'],
  ])('%d days is "%s"', (days, words) => {
    expect(longAgo(NOW, NOW - days * DAY)).toBe(words);
  });

  test('a time in the future is "today"', () => {
    expect(longAgo(NOW, NOW + DAY)).toBe('today');
  });
});

describe('the chips (decision 117)', () => {
  test('a clean user has two quiet chips', () => {
    expect(userChips(view(), NOW)).toEqual([
      { key: 'removed', text: '0 tanks removed', tone: 'quiet' },
      { key: 'earlier', text: 'Never banned', tone: 'quiet' },
    ]);
  });

  test('removed tanks are gold, one is singular', () => {
    expect(userChips(view({ chips: { removedTanks: 1, bannedBefore: null } }), NOW)[0]).toEqual({
      key: 'removed',
      text: '1 tank removed',
      tone: 'warn',
    });
    expect(userChips(view({ chips: { removedTanks: 3, bannedBefore: null } }), NOW)[0].text).toBe(
      '3 tanks removed',
    );
  });

  test('an earlier ban says how long ago, red; several say how many', () => {
    const before = { count: 1, lastGivenAt: NOW - 240 * DAY, lastEndedAt: NOW - 230 * DAY };
    const [, chip] = userChips(view({ chips: { removedTanks: 0, bannedBefore: before } }), NOW);
    expect(chip).toEqual({ key: 'earlier', text: 'Banned 8 months ago', tone: 'danger' });
    const [, many] = userChips(
      view({ chips: { removedTanks: 0, bannedBefore: { ...before, count: 3 } } }),
      NOW,
    );
    expect(many.text).toBe('Banned 8 months ago · 3 times');
  });

  test('a ban in force is a chip of its own, and not a "never banned"', () => {
    const banned = view({ ban: { id: 1, givenAt: NOW, givenBy: null, reason: null } });
    expect(userChips(banned, NOW).map((c) => c.text)).toEqual(['0 tanks removed', 'Banned now']);
    const again = view({
      ban: { id: 2, givenAt: NOW, givenBy: null, reason: null },
      chips: {
        removedTanks: 0,
        bannedBefore: { count: 1, lastGivenAt: NOW - 30 * DAY, lastEndedAt: NOW - 20 * DAY },
      },
    });
    expect(userChips(again, NOW).map((c) => c.text)).toEqual([
      '0 tanks removed',
      'Banned now',
      'Banned before 4 weeks ago',
    ]);
  });
});

describe('a reason that may be left out', () => {
  test('empty is fine when optional, written it is still checked', () => {
    expect(writtenReasonProblem('', true)).toBeNull();
    expect(writtenReasonProblem('   ', true)).toBeNull();
    expect(writtenReasonProblem('', false)).toBe('Write a reason.');
    expect(writtenReasonProblem('x'.repeat(501), true)).toContain('500');
    expect(writtenReasonProblem('bad​text', true)).toBe('A reason is plain text.');
    expect(writtenReasonProblem('A good reason.', true)).toBeNull();
  });

  test('the new conflicts are told in words', () => {
    expect(actionProblem('conflict', 'not_banned')).toContain('not banned');
    expect(actionProblem('conflict', 'already_blocked')).toContain('already');
    expect(actionProblem('conflict', 'not_blocked')).toContain('already');
  });
});

describe('the calls about one user', () => {
  function recorder(answer: unknown = { ok: true }) {
    const seen: { method: string; url: string; body: unknown }[] = [];
    const client = createModerationClient({
      baseUrl: 'https://api.example.test',
      fetch: (async (url: string, init: RequestInit) => {
        seen.push({
          method: init.method ?? 'GET',
          url,
          body: init.body === undefined ? undefined : JSON.parse(String(init.body)),
        });
        return new Response(JSON.stringify(answer), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }) as unknown as typeof fetch,
    });
    return { seen, calls: userCalls(client) };
  }

  test('the view is asked for by the id, encoded', async () => {
    const { seen, calls } = recorder(rawView());
    const user = await calls.user('u-suds');
    expect(user.account.handle).toBe('suds_lord');
    expect(seen[0].url).toBe('https://api.example.test/moderation/users/u-suds');
    expect(seen[0].method).toBe('GET');
  });

  test('dismissing all sends an empty body and reads how many were closed', async () => {
    const { seen, calls } = recorder({ ok: true, dismissed: 3, left: 1 });
    expect(await calls.dismissReports('u-suds')).toEqual({ dismissed: 3, left: 1 });
    expect(seen[0]).toEqual({
      method: 'POST',
      url: 'https://api.example.test/moderation/accounts/u-suds/dismiss-reports',
      body: {},
    });
  });

  test('a reason that may be left out is sent only when written, cut at its ends', async () => {
    const { seen, calls } = recorder();
    await calls.blockReports('u-suds');
    await calls.blockReports('u-suds', '   ');
    await calls.unblockReports('u-suds', '  Mistake.  ');
    await calls.unban('u-suds', 'Served it.');
    await calls.unban('u-suds');
    await calls.removeBan(12, 'Unjustified.');
    expect(seen.map((s) => [s.url.replace('https://api.example.test', ''), s.body])).toEqual([
      ['/moderation/accounts/u-suds/block-reports', {}],
      ['/moderation/accounts/u-suds/block-reports', {}],
      ['/moderation/accounts/u-suds/unblock-reports', { reason: 'Mistake.' }],
      ['/moderation/accounts/u-suds/unban', { reason: 'Served it.' }],
      ['/moderation/accounts/u-suds/unban', {}],
      ['/moderation/bans/12/remove', { reason: 'Unjustified.' }],
    ]);
  });

  test('a dismiss answer without its counts is refused', async () => {
    const { calls } = recorder({ ok: true });
    await expect(calls.dismissReports('u-suds')).rejects.toMatchObject({ kind: 'bad-answer' });
  });

  test('the line after dismissing says how many, and how many were left', () => {
    expect(dismissedNote('suds', { dismissed: 1, left: 0 })).toBe(
      'Dismissed 1 open report of suds.',
    );
    expect(dismissedNote('suds', { dismissed: 2, left: 0 })).toBe(
      'Dismissed 2 open reports of suds.',
    );
    expect(dismissedNote('suds', { dismissed: 2, left: 1 })).toBe(
      'Dismissed 2 open reports of suds. 1 more is on tanks you may not handle.',
    );
    expect(dismissedNote('suds', { dismissed: 2, left: 3 })).toContain('3 more are on tanks');
  });

  test('an answer that is not "ok" is refused', async () => {
    const { calls } = recorder({ fine: true });
    await expect(calls.unban('u-suds')).rejects.toMatchObject({ kind: 'bad-answer' });
  });
});
