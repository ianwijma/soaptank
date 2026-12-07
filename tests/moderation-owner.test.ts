import { describe, expect, test } from 'bun:test';
import { ModerationAnswerError } from '../src/game/core/moderation-api';
import {
  discordIdProblem,
  localTime,
  periodOf,
  readFoundId,
  readModerators,
  readSettings,
  readUndone,
  settingLabel,
  settingValue,
} from '../src/game/core/moderation-owner';
import { actionProblem, failureNotice } from '../src/game/core/moderation-text';
import { createModerationClient } from '../src/game/services/moderation-client';
import { ownerCalls } from '../src/game/services/moderation-calls';

const rawSetting = (over: Record<string, unknown> = {}) => ({
  name: 'publishes-per-day',
  value: 10,
  default: 10,
  min: 1,
  max: 1000,
  description: 'How many times one account may publish.',
  updatedAt: null,
  ...over,
});

describe('reading the owner’s answers', () => {
  test('the moderators, with or without a known appointment', () => {
    expect(
      readModerators({
        items: [
          { id: 'u-1', handle: 'mod_squall', appointedAt: 1000 },
          { id: 'u-2', handle: null, appointedAt: null },
        ],
      }),
    ).toEqual([
      { id: 'u-1', handle: 'mod_squall', appointedAt: 1000 },
      { id: 'u-2', handle: null, appointedAt: null },
    ]);
    expect(readModerators({ items: [] })).toEqual([]);
  });

  test('a list that is not a list, or an id that is not an id, is refused', () => {
    expect(() => readModerators({ items: 'many' })).toThrow(ModerationAnswerError);
    expect(() => readModerators(null)).toThrow(ModerationAnswerError);
    expect(() => readModerators({ items: [{ id: 'a b', handle: 'x', appointedAt: 1 }] })).toThrow(
      ModerationAnswerError,
    );
  });

  test('the found account is an id and nothing more', () => {
    expect(readFoundId({ id: 'u-foam' })).toBe('u-foam');
    expect(() => readFoundId({ id: '../x' })).toThrow(ModerationAnswerError);
    expect(() => readFoundId({})).toThrow(ModerationAnswerError);
  });

  test('an undone period says how many entries and tanks', () => {
    expect(readUndone({ ok: true, undone: 3, restoredTanks: 1 })).toEqual({
      undone: 3,
      restoredTanks: 1,
    });
    expect(() => readUndone({ ok: false, undone: 3, restoredTanks: 1 })).toThrow(
      ModerationAnswerError,
    );
    expect(() => readUndone({ ok: true, undone: -1, restoredTanks: 0 })).toThrow(
      ModerationAnswerError,
    );
  });

  test('the settings are read with their bounds', () => {
    const [one] = readSettings({ settings: [rawSetting({ updatedAt: 5 })] });
    expect(one).toMatchObject({
      name: 'publishes-per-day',
      value: 10,
      min: 1,
      max: 1000,
      updatedAt: 5,
    });
    expect(() => readSettings({ settings: [rawSetting({ min: 5, max: 2 })] })).toThrow(
      ModerationAnswerError,
    );
    expect(() => readSettings({ settings: [rawSetting({ value: 'ten' })] })).toThrow(
      ModerationAnswerError,
    );
    expect(() => readSettings({})).toThrow(ModerationAnswerError);
  });

  test('a setting the page does not know shows its own name', () => {
    expect(settingLabel('publishes-per-day')).toBe('Publishes per day');
    expect(settingLabel('tanks-per-tier')).toContain('Tanks per tier');
    expect(settingLabel('something-new')).toBe('something-new');
  });
});

describe('a number typed for a setting', () => {
  const bounds = { min: 1, max: 50 };
  test('a whole number inside the bounds is taken, spaces cut', () => {
    expect(settingValue('12', bounds)).toEqual({ value: 12 });
    expect(settingValue('  7 ', bounds)).toEqual({ value: 7 });
    expect(settingValue('1', bounds)).toEqual({ value: 1 });
    expect(settingValue('50', bounds)).toEqual({ value: 50 });
  });

  test.each(['', 'abc', '1.5', '-3', '1e2', '０５', '12 3'])(
    '"%s" is not a whole number',
    (typed) => {
      expect(settingValue(typed, bounds)).toEqual({ problem: 'Write a whole number.' });
    },
  );

  test('outside the bounds says the bounds', () => {
    expect(settingValue('0', bounds)).toEqual({ problem: 'The number is from 1 to 50.' });
    expect(settingValue('51', bounds)).toEqual({ problem: 'The number is from 1 to 50.' });
  });
});

describe('a period', () => {
  test('a datetime-local value is a time in the owner’s zone', () => {
    expect(localTime('2026-12-08T10:30')).toBe(new Date(2026, 11, 8, 10, 30).getTime());
    expect(localTime('2026-12-08T10:30:15')).toBe(new Date(2026, 11, 8, 10, 30, 15).getTime());
    expect(localTime('')).toBeNull();
    expect(localTime('8 December')).toBeNull();
    expect(localTime('2026-13-45T10:30')).toBeNull();
    // Before 1970 is not a time the server takes.
    expect(localTime('1969-12-31T10:30')).toBeNull();
  });

  test('a period is two times, the start not after the end', () => {
    // Both ends are included: a time without seconds reaches the end of its minute.
    expect(periodOf('2026-12-07T10:00', '2026-12-08T10:00')).toEqual({
      from: new Date(2026, 11, 7, 10).getTime(),
      to: new Date(2026, 11, 8, 10).getTime() + 59_999,
    });
    // With seconds the time is exact.
    expect(periodOf('2026-12-07T10:00', '2026-12-08T10:00:30')).toEqual({
      from: new Date(2026, 11, 7, 10).getTime(),
      to: new Date(2026, 11, 8, 10, 0, 30).getTime(),
    });
    expect(periodOf('2026-12-08T10:00', '2026-12-08T10:00')).toMatchObject({
      from: expect.any(Number),
    });
    expect(periodOf('2026-12-09T10:00', '2026-12-08T10:00')).toEqual({
      problem: 'The start is after the end.',
    });
    expect(periodOf('', '2026-12-08T10:00')).toEqual({
      problem: 'Choose a start and an end time.',
    });
  });
});

describe('a Discord id', () => {
  test('digits only', () => {
    expect(discordIdProblem('123456789012345678')).toBeNull();
    expect(discordIdProblem(' 42 ')).toBeNull();
    expect(discordIdProblem('')).toBe('Write the Discord id.');
    expect(discordIdProblem('   ')).toBe('Write the Discord id.');
    expect(discordIdProblem('alice#1234')).toBe('A Discord id is digits only.');
    expect(discordIdProblem('1'.repeat(33))).toBe('A Discord id is digits only.');
  });
});

describe('the words for what can go wrong', () => {
  test('owner conflicts are told in words', () => {
    expect(actionProblem('conflict', 'already_moderator')).toContain('moderator already');
    expect(actionProblem('conflict', 'not_moderator')).toContain('not a moderator');
    expect(actionProblem('conflict', 'unavailable')).toContain('deleted or banned');
    expect(actionProblem('conflict', 'not_removed')).toContain('not removed');
    expect(actionProblem('conflict', 'already_erased')).toContain('erased already');
  });

  test('"forbidden" has its own notice', () => {
    expect(failureNotice('forbidden').title).toBe('You may not open this');
  });
});

describe('the calls only the owner makes', () => {
  function recorder(answer: unknown = { ok: true }) {
    const seen: { method: string; path: string; body: unknown }[] = [];
    const client = createModerationClient({
      baseUrl: 'https://api.example.test',
      fetch: (async (url: string, init: RequestInit) => {
        seen.push({
          method: init.method ?? 'GET',
          path: url.replace('https://api.example.test', ''),
          body: init.body === undefined ? undefined : JSON.parse(String(init.body)),
        });
        return new Response(JSON.stringify(answer), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }) as unknown as typeof fetch,
    });
    return { seen, calls: ownerCalls(client) };
  }

  test('appoint, remove and restore send an empty body to the account or tank', async () => {
    const { seen, calls } = recorder();
    await calls.appoint('u-foam');
    await calls.removeModerator('u-squall');
    await calls.restoreTank('tank-old');
    expect(seen).toEqual([
      { method: 'POST', path: '/moderation/accounts/u-foam/appoint-moderator', body: {} },
      { method: 'POST', path: '/moderation/accounts/u-squall/remove-moderator', body: {} },
      { method: 'POST', path: '/moderation/tanks/tank-old/restore', body: {} },
    ]);
  });

  test('the moderators and the settings are plain reads', async () => {
    const mods = recorder({ items: [] });
    expect(await mods.calls.moderators()).toEqual([]);
    expect(mods.seen[0]).toEqual({
      method: 'GET',
      path: '/moderation/moderators',
      body: undefined,
    });
    const sets = recorder({ settings: [rawSetting()] });
    expect((await sets.calls.settings())[0].name).toBe('publishes-per-day');
    expect(sets.seen[0].path).toBe('/moderation/settings');
  });

  test('the Discord id goes in the body, never in the address, cut at its ends', async () => {
    const { seen, calls } = recorder({ id: 'u-foam' });
    expect(await calls.findByDiscordId('  123456789012345678 ')).toBe('u-foam');
    expect(seen[0]).toEqual({
      method: 'POST',
      path: '/moderation/accounts/find-by-discord-id',
      body: { discordId: '123456789012345678' },
    });
    expect(seen[0].path).not.toContain('1234');
  });

  test('an undone period sends the two times and reads the counts', async () => {
    const { seen, calls } = recorder({ ok: true, undone: 2, restoredTanks: 1 });
    expect(await calls.undoPeriod('u-squall', 1000, 2000)).toEqual({ undone: 2, restoredTanks: 1 });
    expect(seen[0]).toEqual({
      method: 'POST',
      path: '/moderation/accounts/u-squall/undo-period',
      body: { from: 1000, to: 2000 },
    });
  });

  test('an erasure sends a reason only when written', async () => {
    const { seen, calls } = recorder();
    await calls.erase('u-foam');
    await calls.erase('u-foam', '  Asked on Discord.  ');
    expect(seen.map((s) => s.body)).toEqual([{}, { reason: 'Asked on Discord.' }]);
  });

  test('a setting is changed with PUT and a whole number', async () => {
    const { seen, calls } = recorder({ name: 'tanks-per-tier', value: 12 });
    await calls.setSetting('tanks-per-tier', 12);
    expect(seen[0]).toEqual({
      method: 'PUT',
      path: '/moderation/settings/tanks-per-tier',
      body: { value: 12 },
    });
  });

  test('an answer that is not "ok" is not taken for success', async () => {
    const { calls } = recorder({ fine: true });
    await expect(calls.appoint('u-foam')).rejects.toMatchObject({ kind: 'bad-answer' });
  });
});
