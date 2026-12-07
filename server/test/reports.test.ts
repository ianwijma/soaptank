import { describe, expect, test } from 'bun:test';
import { REPORT_REASONS, REPORT_REASON_LABELS } from '../../src/game/core/report-reasons';
import { REPORTS_PER_ACCOUNT_PER_DAY } from '../src/reports';
import { reports } from '../src/schema';
import { NOW, addTank, addUser } from './helpers';
import { closeWorldsAfterEach, moderationWorld } from './moderation-world';

closeWorldsAfterEach();

const report = (tankId: string, extra: Record<string, unknown> = {}) => ({
  tankId,
  reason: 'broken_or_unfair',
  ...extra,
});

describe('the four reasons (decision 132)', () => {
  test('there are exactly four, each with a label', () => {
    expect([...REPORT_REASONS]).toEqual([
      'offensive_name_or_note',
      'offensive_drawing',
      'broken_or_unfair',
      'spam_or_copy',
    ]);
    expect(Object.values(REPORT_REASON_LABELS)).toEqual([
      'Offensive name or note',
      'Offensive drawing',
      'Broken or unfair tank',
      'Spam or copy',
    ]);
  });
});

describe('POST /me/reports', () => {
  test('a player files a report; it is stored with the reason and nothing else', async () => {
    const { connection, login, post } = moderationWorld();
    const publisher = addUser(connection, { handle: 'maker' });
    const tank = addTank(connection, publisher);
    const reporter = login();
    const response = await post(reporter, '/me/reports', report(tank, { version: 1 }));
    expect(response.status).toBe(201);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    const body = (await response.json()) as { ok: boolean; id: string };
    expect(body.ok).toBe(true);
    const rows = connection.db.select().from(reports).all();
    expect(rows).toEqual([
      {
        id: body.id,
        tankId: tank,
        version: 1,
        reporterId: reporter.userId,
        reason: 'broken_or_unfair',
        createdAt: NOW,
        handledBy: null,
        handledAt: null,
        outcome: null,
      },
    ]);
  });

  test('each of the four reasons is accepted, with no version too', async () => {
    const { connection, login, post } = moderationWorld();
    const publisher = addUser(connection);
    for (const reason of REPORT_REASONS) {
      const tank = addTank(connection, publisher);
      const response = await post(login(), '/me/reports', { tankId: tank, reason });
      expect(response.status).toBe(201);
    }
    expect(
      connection.db
        .select()
        .from(reports)
        .all()
        .map((r) => r.reason),
    ).toEqual([...REPORT_REASONS]);
  });

  test('no other reason and no free text: nothing is stored', async () => {
    const { connection, login, post } = moderationWorld();
    const tank = addTank(connection, addUser(connection));
    const reporter = login();
    const attempts: unknown[] = [
      report(tank, { reason: 'other' }),
      report(tank, { reason: 'Offensive drawing' }),
      report(tank, { reason: '' }),
      report(tank, { reason: 3 }),
      { tankId: tank },
      report(tank, { note: 'it looks copied' }),
      report(tank, { comment: 'x' }),
      report(tank, { reporterId: 'someone-else' }),
      report(tank, { version: 0 }),
      report(tank, { version: 1.5 }),
      report(tank, { version: '1' }),
      { tankId: 5, reason: 'spam_or_copy' },
      { tankId: 'a b', reason: 'spam_or_copy' },
      [],
      'null',
      '{not json',
    ];
    for (const body of attempts) {
      const response = await post(reporter, '/me/reports', body);
      expect(response.status).toBe(400);
      expect(['bad_body', 'bad_json', 'unknown_field']).toContain(
        ((await response.json()) as { error: string }).error,
      );
    }
    expect(connection.db.select().from(reports).all()).toEqual([]);
  });

  test('a body over 4 KB is refused before it is read', async () => {
    const { connection, login, post } = moderationWorld();
    const tank = addTank(connection, addUser(connection));
    const response = await post(login(), '/me/reports', report(tank, { note: 'x'.repeat(5000) }));
    expect(response.status).toBe(413);
  });

  test('the database itself refuses a reason outside the four', () => {
    const { connection } = moderationWorld();
    const tank = addTank(connection, addUser(connection));
    const reporter = addUser(connection);
    expect(() =>
      connection.db
        .insert(reports)
        .values({ id: 'r1', tankId: tank, reporterId: reporter, reason: 'other', createdAt: NOW })
        .run(),
    ).toThrow(/four reasons/);
  });

  test('a report is kept for good and never changes; only its handling is filled in or put back', () => {
    const { connection } = moderationWorld();
    const tank = addTank(connection, addUser(connection));
    const reporter = addUser(connection);
    const handler = addUser(connection);
    connection.sqlite.run(
      "insert into reports (id, tank_id, reporter_id, reason, created_at) values ('r1', ?, ?, 'spam_or_copy', 1)",
      [tank, reporter],
    );
    const refused = (sql: string) => {
      try {
        connection.sqlite.run(sql);
      } catch (error) {
        return String(error);
      }
      return 'allowed';
    };
    expect(refused('delete from reports')).toMatch(/kept for good/);
    expect(refused("update reports set reason = 'other'")).toMatch(/never changes/);
    expect(refused("update reports set reason = 'broken_or_unfair'")).toMatch(/never changes/);
    expect(refused('update reports set created_at = 2')).toMatch(/never changes/);
    expect(refused("update reports set id = 'r2'")).toMatch(/never changes/);
    expect(
      refused(
        `update reports set handled_by = '${handler}', handled_at = 5, outcome = 'dismissed'`,
      ),
    ).toBe('allowed');
    expect(refused('update reports set handled_by = null, handled_at = null, outcome = null')).toBe(
      'allowed',
    );
  });

  test('no login is 401; a banned account is refused; a moderator and the owner may report', async () => {
    const { connection, login, post, moderator, owner } = moderationWorld();
    const tank = addTank(connection, addUser(connection));
    expect((await post(null, '/me/reports', report(tank))).status).toBe(401);

    const banned = login({ bannedAt: NOW });
    const refused = await post(banned, '/me/reports', report(tank));
    expect(refused.status).toBe(403);
    expect(await refused.json()).toEqual({ error: 'banned' });
    expect(connection.db.select().from(reports).all()).toEqual([]);

    expect((await post(moderator(), '/me/reports', report(tank))).status).toBe(201);
    expect((await post(owner(), '/me/reports', report(tank))).status).toBe(201);
  });

  test('a tank that is missing, removed or has no such version is 404; your own tank is 403', async () => {
    const { connection, login, post } = moderationWorld();
    const reporter = login();
    const own = addTank(connection, reporter.userId);
    const removed = addTank(connection, addUser(connection));
    const remover = addUser(connection);
    connection.sqlite.run('update tanks set removed_at = 1, removed_by = ? where id = ?', [
      remover,
      removed,
    ]);
    const other = addTank(connection, addUser(connection));

    for (const body of [report('no-such-tank'), report(removed), report(other, { version: 2 })]) {
      const response = await post(reporter, '/me/reports', body);
      expect(response.status).toBe(404);
      expect(await response.json()).toEqual({ error: 'not_found' });
    }
    const mine = await post(reporter, '/me/reports', report(own));
    expect(mine.status).toBe(403);
    expect(await mine.json()).toEqual({ error: 'own_tank' });
    expect(connection.db.select().from(reports).all()).toEqual([]);
  });

  test('a second open report on the same tank is refused; after it is handled a new one is fine', async () => {
    const { connection, login, post } = moderationWorld();
    const reporter = login();
    const tank = addTank(connection, addUser(connection));
    expect((await post(reporter, '/me/reports', report(tank))).status).toBe(201);
    const again = await post(reporter, '/me/reports', report(tank, { reason: 'spam_or_copy' }));
    expect(again.status).toBe(409);
    expect(await again.json()).toEqual({ error: 'already_reported' });

    connection.sqlite.run(
      "update reports set handled_by = ?, handled_at = 1, outcome = 'dismissed'",
      [addUser(connection)],
    );
    expect((await post(reporter, '/me/reports', report(tank))).status).toBe(201);
  });

  test('20 reports a day, counted over a rolling 24 hours, with the wait in Retry-After', async () => {
    const { connection, login, post, clock } = moderationWorld();
    const reporter = login();
    const publisher = addUser(connection);
    for (let i = 0; i < REPORTS_PER_ACCOUNT_PER_DAY; i++) {
      clock.now = NOW + i * 1000;
      const response = await post(reporter, '/me/reports', report(addTank(connection, publisher)));
      expect(response.status).toBe(201);
    }
    const extra = addTank(connection, publisher);
    clock.now = NOW + 60_000;
    const limited = await post(reporter, '/me/reports', report(extra));
    expect(limited.status).toBe(429);
    expect(await limited.json()).toEqual({ error: 'rate_limited' });
    // The first report was at NOW: it leaves the window 24 hours after that.
    expect(limited.headers.get('retry-after')).toBe(String(24 * 3600 - 60));

    clock.now = NOW + 24 * 3600 * 1000 - 1;
    expect((await post(reporter, '/me/reports', report(extra))).status).toBe(429);
    clock.now = NOW + 24 * 3600 * 1000;
    expect((await post(reporter, '/me/reports', report(extra))).status).toBe(201);
  });

  test('another account is not held back by the limit of this one', async () => {
    const { connection, login, post } = moderationWorld();
    const busy = login();
    const publisher = addUser(connection);
    for (let i = 0; i < REPORTS_PER_ACCOUNT_PER_DAY; i++)
      await post(busy, '/me/reports', report(addTank(connection, publisher)));
    const tank = addTank(connection, publisher);
    expect((await post(busy, '/me/reports', report(tank))).status).toBe(429);
    expect((await post(login(), '/me/reports', report(tank))).status).toBe(201);
  });

  test('the private checks apply: wrong origin and a body that is not JSON', async () => {
    const { connection, login, post } = moderationWorld();
    const tank = addTank(connection, addUser(connection));
    const reporter = login();
    const foreign = await post(reporter, '/me/reports', report(tank), {
      Origin: 'https://evil.example',
    });
    expect(foreign.status).toBe(403);
    const text = await post(reporter, '/me/reports', report(tank), {
      'Content-Type': 'text/plain',
    });
    expect(text.status).toBe(415);
    expect(connection.db.select().from(reports).all()).toEqual([]);
  });
});
