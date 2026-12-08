import { describe, expect, test } from 'bun:test';
import { eq } from 'drizzle-orm';
import { MAX_REASON_LENGTH } from '../src/moderation-actions';
import { purgeQuietly } from '../src/purge';
import { livePackEntries, purgePathsOfTank } from '../src/removal';
import { moderationLog, packEntries, packs, reports, tanks, users } from '../src/schema';
import { NOW, addTank, addUser } from './helpers';
import { closeWorldsAfterEach, moderationWorld } from './moderation-world';

closeWorldsAfterEach();

/** A world with a publisher, a tank of theirs and some reporters who reported it. */
function reported(reporters = 2) {
  const world = moderationWorld();
  const { connection } = world;
  const publisher = addUser(connection, { handle: 'suds_lord', discordId: 'p1' });
  const tank = addTank(connection, publisher, { name: 'Drain Dragon', tier: 5 });
  const ids: string[] = [];
  for (let i = 0; i < reporters; i++) {
    const id = addUser(connection, { handle: `reporter${i}`, discordId: `r${i}` });
    ids.push(id);
    connection.sqlite.run(
      'insert into reports (id, tank_id, version, reporter_id, reason, created_at) values (?, ?, 1, ?, ?, ?)',
      [`report-${i}`, tank, id, 'offensive_drawing', NOW + i * 1000],
    );
  }
  return { ...world, publisher, tank, reporters: ids };
}

const logOf = (connection: ReturnType<typeof moderationWorld>['connection']) =>
  connection.db.select().from(moderationLog).orderBy(moderationLog.id).all();

describe('GET /moderation/reports (the inbox)', () => {
  test('a moderator sees the tanks with open reports, the newest report first, with counts', async () => {
    const { connection, moderator, get, publisher, tank } = reported(2);
    const second = addTank(connection, addUser(connection, { handle: 'other' }), {
      name: 'Sponge',
    });
    connection.sqlite.run(
      "insert into reports (id, tank_id, reporter_id, reason, created_at) values ('late', ?, ?, 'spam_or_copy', ?)",
      [second, addUser(connection), NOW + 99_000],
    );
    // A handled report and a tank with only handled reports are not in it.
    const quiet = addTank(connection, publisher, { name: 'Quiet' });
    connection.sqlite.run(
      "insert into reports (id, tank_id, reporter_id, reason, created_at, handled_by, handled_at, outcome) values ('old', ?, ?, 'spam_or_copy', ?, ?, ?, 'dismissed')",
      [quiet, addUser(connection), NOW, publisher, NOW + 1],
    );

    const response = await get(moderator(), '/moderation/reports');
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(await response.json()).toEqual({
      total: 2,
      items: [
        {
          tankId: second,
          name: 'Sponge',
          latestVersion: 1,
          publisher: { id: expect.any(String), handle: 'other' },
          openReports: 1,
          newestReportAt: NOW + 99_000,
          oldestReportAt: NOW + 99_000,
        },
        {
          tankId: tank,
          name: 'Drain Dragon',
          latestVersion: 1,
          publisher: { id: publisher, handle: 'suds_lord' },
          openReports: 2,
          newestReportAt: NOW + 1000,
          oldestReportAt: NOW,
        },
      ],
    });
  });

  test('a deleted publisher has no handle ("deleted user"); an empty queue is empty', async () => {
    const { connection, moderator, get, publisher } = reported(1);
    connection.db
      .update(users)
      .set({ deletedAt: NOW, handle: null, discordId: null })
      .where(eq(users.id, publisher))
      .run();
    const body = (await (await get(moderator(), '/moderation/reports')).json()) as {
      items: { publisher: { handle: string | null } }[];
    };
    expect(body.items[0]!.publisher.handle).toBeNull();

    const empty = moderationWorld();
    expect(await (await empty.get(empty.moderator(), '/moderation/reports')).json()).toEqual({
      total: 0,
      items: [],
    });
  });

  test('players, banned accounts and visitors cannot read it; the owner can', async () => {
    const { login, get, owner } = reported();
    expect((await get(null, '/moderation/reports')).status).toBe(401);
    const player = await get(login(), '/moderation/reports');
    expect(player.status).toBe(403);
    expect(await player.json()).toEqual({ error: 'forbidden' });
    const banned = await get(login({ bannedAt: NOW }), '/moderation/reports');
    expect(await banned.json()).toEqual({ error: 'banned' });
    expect((await get(owner(), '/moderation/reports')).status).toBe(200);
  });

  test('a moderator without two-step login is refused with the reason', async () => {
    const { login, get } = reported();
    const response = await get(login({ role: 'moderator' }, false), '/moderation/reports');
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: 'powers_paused', because: 'two_step_off' });
  });
});

describe('who sees reports on whose tank', () => {
  test("a moderator's inbox and tank view leave out the tanks of the owner, of moderators and their own; the owner sees all", async () => {
    const { connection, moderator, owner, get } = moderationWorld();
    const ownerAccount = owner();
    const modA = moderator();
    const modB = moderator();
    const player = addUser(connection, { handle: 'plain' });
    const tanksOf = new Map<string, string>();
    for (const [name, publisher] of [
      ['owner', ownerAccount.userId],
      ['modA', modA.userId],
      ['modB', modB.userId],
      ['player', player],
    ] as const) {
      const tank = addTank(connection, publisher, { name });
      tanksOf.set(name, tank);
      connection.sqlite.run(
        "insert into reports (id, tank_id, reporter_id, reason, created_at) values (?, ?, ?, 'spam_or_copy', ?)",
        [`r-${name}`, tank, addUser(connection), NOW],
      );
    }
    const names = async (as: typeof modA) =>
      (
        (await (await get(as, '/moderation/reports')).json()) as {
          total: number;
          items: { name: string }[];
        }
      ).items
        .map((i) => i.name)
        .sort();
    expect(await names(modA)).toEqual(['player']);
    expect(await names(modB)).toEqual(['player']);
    expect(await names(ownerAccount)).toEqual(['modA', 'modB', 'owner', 'player']);
    expect(
      (await (await get(modA, '/moderation/reports')).json()) as { total: number },
    ).toMatchObject({ total: 1 });

    for (const name of ['owner', 'modA', 'modB']) {
      const response = await get(modA, `/moderation/tanks/${tanksOf.get(name)}`);
      expect(response.status).toBe(403);
      expect(await response.json()).toEqual({ error: 'forbidden' });
    }
    expect((await get(modA, `/moderation/tanks/${tanksOf.get('player')}`)).status).toBe(200);
    expect((await get(ownerAccount, `/moderation/tanks/${tanksOf.get('modA')}`)).status).toBe(200);
  });
});

describe('GET /moderation/tanks/:id', () => {
  test('everything about the tank: versions, the open reports and who filed them', async () => {
    const { connection, moderator, get, tank, reporters, publisher } = reported(2);
    connection.sqlite.run(
      "insert into reports (id, tank_id, reporter_id, reason, created_at, handled_by, handled_at, outcome) values ('old', ?, ?, 'spam_or_copy', ?, ?, ?, 'dismissed')",
      [tank, reporters[0], NOW - 5, publisher, NOW - 4],
    );
    const response = await get(moderator(), `/moderation/tanks/${tank}`);
    expect(response.status).toBe(200);
    const body = (await response.json()) as Record<string, any>;
    expect(body.tank).toMatchObject({
      id: tank,
      name: 'Drain Dragon',
      publisher: { id: publisher, handle: 'suds_lord' },
      removed: null,
    });
    expect(body.versions).toHaveLength(1);
    expect(body.versions[0]).toMatchObject({ version: 1, tier: 5, stats: {} });
    expect(body.openReports).toEqual([
      {
        id: 'report-1',
        version: 1,
        reason: 'offensive_drawing',
        createdAt: NOW + 1000,
        reporter: { id: reporters[1], handle: 'reporter1' },
      },
      {
        id: 'report-0',
        version: 1,
        reason: 'offensive_drawing',
        createdAt: NOW,
        reporter: { id: reporters[0], handle: 'reporter0' },
      },
    ]);
    expect(body.handledReports).toBe(1);
  });

  test('a reporter whose account was deleted has no handle', async () => {
    const { connection, moderator, get, tank, reporters } = reported(1);
    connection.db
      .update(users)
      .set({ deletedAt: NOW, handle: null, discordId: null })
      .where(eq(users.id, reporters[0]!))
      .run();
    const body = (await (await get(moderator(), `/moderation/tanks/${tank}`)).json()) as any;
    expect(body.openReports[0].reporter).toEqual({ id: reporters[0], handle: null });
  });

  test('a removed tank is seen by the owner alone; a moderator gets 404', async () => {
    const { connection, moderator, owner, get, tank, publisher } = reported(1);
    connection.sqlite.run('update tanks set removed_at = ?, removed_by = ? where id = ?', [
      NOW,
      publisher,
      tank,
    ]);
    expect((await get(moderator(), `/moderation/tanks/${tank}`)).status).toBe(404);
    const seen = await get(owner(), `/moderation/tanks/${tank}`);
    expect(seen.status).toBe(200);
    expect(((await seen.json()) as any).tank.removed).toEqual({ at: NOW, by: publisher });
    expect((await get(moderator(), '/moderation/tanks/no-such')).status).toBe(404);
  });
});

describe('POST /moderation/tanks/:id/remove', () => {
  test('removes the tank, confirms its reports, logs it and purges its addresses', async () => {
    const { connection, moderator, post, get, tank, publisher, purged, clock } = reported(2);
    const mod = moderator('mod_ripple');
    clock.now = NOW + 5000;
    const response = await post(mod, `/moderation/tanks/${tank}/remove`, {
      reason: '  Looks copied from another tank.  ',
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true, confirmed: 2 });

    expect(connection.db.select().from(tanks).where(eq(tanks.id, tank)).get()).toMatchObject({
      removedAt: NOW + 5000,
      removedBy: mod.userId,
    });
    expect(connection.db.select().from(reports).all()).toEqual([
      expect.objectContaining({
        handledBy: mod.userId,
        handledAt: NOW + 5000,
        outcome: 'confirmed',
      }),
      expect.objectContaining({
        handledBy: mod.userId,
        handledAt: NOW + 5000,
        outcome: 'confirmed',
      }),
    ]);
    expect(logOf(connection).map((e) => [e.action, e.targetType, e.targetId, e.note])).toEqual([
      ['tank_removed', 'tank', tank, 'Looks copied from another tank.'],
      ['report_confirmed', 'report', 'report-0', null],
      ['report_confirmed', 'report', 'report-1', null],
    ]);
    expect(
      logOf(connection).every((e) => e.actorId === mod.userId && e.createdAt === NOW + 5000),
    ).toBe(true);
    expect(purged).toEqual([
      [`/tanks/${tank}`, `/tanks/${tank}/versions/1`, `/publishers/${publisher}`],
    ]);

    // The inbox no longer holds it, and the public does not know it.
    expect(await (await get(mod, '/moderation/reports')).json()).toEqual({ total: 0, items: [] });
  });

  test('the public answers leave a removed tank out: page, version, list', async () => {
    const { moderator, post, get, tank } = reported(1);
    expect((await get(null, `/tanks/${tank}`)).status).toBe(200);
    expect((await get(null, '/tanks?tier=5')).status).toBe(200);
    await post(moderator(), `/moderation/tanks/${tank}/remove`, { reason: 'Offensive.' });
    expect((await get(null, `/tanks/${tank}`)).status).toBe(404);
    expect((await get(null, `/tanks/${tank}/versions/1`)).status).toBe(404);
    const list = (await (await get(null, '/tanks?tier=5')).json()) as { items: unknown[] };
    expect(list.items).toEqual([]);
  });

  test('a written reason is required: none, empty, spaces, too long, control characters, not text', async () => {
    const { connection, moderator, post, tank } = reported(1);
    const mod = moderator();
    for (const body of [
      {},
      { reason: '' },
      { reason: '   ' },
      { reason: 'x'.repeat(MAX_REASON_LENGTH + 1) },
      { reason: 'bad\u0000text' },
      { reason: `reads ${String.fromCharCode(0x202e)}backwards` },
      { reason: `zero${String.fromCharCode(0x200b)}width` },
      { reason: `line${String.fromCharCode(0x2028)}separator` },
      { reason: 5 },
      { reason: null },
    ]) {
      const response = await post(mod, `/moderation/tanks/${tank}/remove`, body);
      expect(response.status).toBe(400);
      expect(((await response.json()) as { error: string }).error).toBe('reason_needed');
    }
    expect(
      (await post(mod, `/moderation/tanks/${tank}/remove`, { reason: 'ok', extra: 1 })).status,
    ).toBe(400);
    expect(
      (
        await post(mod, `/moderation/tanks/${tank}/remove`, {
          reason: 'x'.repeat(MAX_REASON_LENGTH),
        })
      ).status,
    ).toBe(200);
    expect(logOf(connection)[0]!.action).toBe('tank_removed');
  });

  test('a tank with no open report is not removed; nor is a removed one, or one that is not there', async () => {
    const { connection, moderator, owner, post, publisher } = reported(1);
    const clean = addTank(connection, publisher);
    const mod = moderator();
    const none = await post(mod, `/moderation/tanks/${clean}/remove`, { reason: 'because' });
    expect(none.status).toBe(409);
    expect(await none.json()).toEqual({ error: 'no_open_report' });
    expect((await post(mod, '/moderation/tanks/no-such/remove', { reason: 'x' })).status).toBe(404);

    // Already removed: the owner sees it and is told; a moderator is told it is not there.
    const own = owner();
    connection.sqlite.run('update tanks set removed_at = 1, removed_by = ? where id = ?', [
      publisher,
      clean,
    ]);
    const again = await post(own, `/moderation/tanks/${clean}/remove`, { reason: 'because' });
    expect(again.status).toBe(409);
    expect(await again.json()).toEqual({ error: 'already_removed' });
    expect((await post(mod, `/moderation/tanks/${clean}/remove`, { reason: 'x' })).status).toBe(
      404,
    );
    expect(logOf(connection)).toEqual([]);
    expect(connection.db.select().from(tanks).where(eq(tanks.id, clean)).get()!.removedAt).toBe(1);
  });

  test('players, banned accounts and visitors cannot remove; nothing changes', async () => {
    const { connection, login, post, tank } = reported(1);
    for (const [who, status] of [
      [null, 401],
      [login(), 403],
      [login({ bannedAt: NOW }), 403],
    ] as const) {
      expect((await post(who, `/moderation/tanks/${tank}/remove`, { reason: 'x' })).status).toBe(
        status,
      );
    }
    expect(
      connection.db.select().from(tanks).where(eq(tanks.id, tank)).get()!.removedAt,
    ).toBeNull();
    expect(logOf(connection)).toEqual([]);
  });

  test("a moderator cannot remove the owner's, another moderator's or their own tank; the owner can remove any", async () => {
    const world = moderationWorld();
    const { connection, post, moderator, owner } = world;
    const ownerAccount = owner();
    const modA = moderator('a');
    const modB = moderator('b');
    const make = (publisher: string) => {
      const tank = addTank(connection, publisher);
      connection.sqlite.run(
        "insert into reports (id, tank_id, reporter_id, reason, created_at) values (?, ?, ?, 'spam_or_copy', ?)",
        [`rep-${tank}`, tank, addUser(connection), NOW],
      );
      return tank;
    };
    for (const publisher of [ownerAccount.userId, modB.userId, modA.userId]) {
      const tank = make(publisher);
      const response = await post(modA, `/moderation/tanks/${tank}/remove`, { reason: 'x' });
      expect(response.status).toBe(403);
      expect(await response.json()).toEqual({ error: 'forbidden' });
      expect((await post(modA, `/moderation/tanks/${tank}/dismiss`, {})).status).toBe(403);
    }
    expect(logOf(connection)).toEqual([]);
    // The owner may handle all of them, their own tank included.
    for (const publisher of [ownerAccount.userId, modB.userId]) {
      const tank = make(publisher);
      expect(
        (await post(ownerAccount, `/moderation/tanks/${tank}/remove`, { reason: 'x' })).status,
      ).toBe(200);
    }
  });

  test('a purge that never answers is given up on', async () => {
    const original = console.error;
    console.error = () => {};
    try {
      const never = { purge: () => new Promise<void>(() => {}) };
      expect(await purgeQuietly(never, ['/tanks/x'], 20)).toBe(false);
      expect(await purgeQuietly({ purge: async () => {} }, ['/tanks/x'], 20)).toBe(true);
      expect(await purgeQuietly(never, [], 20)).toBe(true);
    } finally {
      console.error = original;
    }
  });

  test('a failing purge does not undo the removal or fail the request', async () => {
    const { connection, moderator, post, tank, purge } = reported(1);
    purge.failWith = new Error('cloudflare is down');
    const original = console.error;
    console.error = () => {};
    try {
      const response = await post(moderator(), `/moderation/tanks/${tank}/remove`, { reason: 'x' });
      expect(response.status).toBe(200);
    } finally {
      console.error = original;
    }
    expect(connection.db.select().from(tanks).where(eq(tanks.id, tank)).get()!.removedAt).toBe(NOW);
  });

  test('a removal is all or nothing: a failing log entry leaves the tank on show', async () => {
    const { connection, moderator, post, tank } = reported(1);
    connection.sqlite.run(
      "create trigger refuse_log before insert on moderation_log begin select raise(abort, 'no log'); end",
    );
    const original = console.error;
    console.error = () => {};
    try {
      const response = await post(moderator(), `/moderation/tanks/${tank}/remove`, { reason: 'x' });
      expect(response.status).toBe(500);
    } finally {
      console.error = original;
    }
    expect(
      connection.db.select().from(tanks).where(eq(tanks.id, tank)).get()!.removedAt,
    ).toBeNull();
    expect(
      connection.db
        .select()
        .from(reports)
        .all()
        .every((r) => r.handledAt === null),
    ).toBe(true);
  });
});

describe('a removed tank leaves every pack', () => {
  test('the entries a pack route may show leave out removed tanks, and the rows stay', () => {
    const { connection, tank, publisher } = reported(1);
    const kept = addTank(connection, publisher, { name: 'Kept' });
    connection.db
      .insert(packs)
      .values({ id: 'pack1', kind: 'weekly-top', week: '2026-12-04', perTier: 10, builtAt: NOW })
      .run();
    for (const [rank, id, name] of [
      [1, tank, 'Drain Dragon'],
      [2, kept, 'Kept'],
    ] as const)
      connection.db
        .insert(packEntries)
        .values({
          packId: 'pack1',
          tier: 1,
          rank,
          tankId: id,
          version: 1,
          name,
          publisherHandle: 'suds_lord',
          code: 'ST2.example',
        })
        .run();
    expect(livePackEntries(connection, 'pack1').map((e) => e.name)).toEqual([
      'Drain Dragon',
      'Kept',
    ]);

    connection.sqlite.run('update tanks set removed_at = 1, removed_by = ? where id = ?', [
      publisher,
      tank,
    ]);
    expect(livePackEntries(connection, 'pack1').map((e) => e.name)).toEqual(['Kept']);
    expect(connection.db.select().from(packEntries).all()).toHaveLength(2);

    // Restored: back in the same place.
    connection.sqlite.run('update tanks set removed_at = null, removed_by = null where id = ?', [
      tank,
    ]);
    expect(livePackEntries(connection, 'pack1').map((e) => [e.rank, e.name])).toEqual([
      [1, 'Drain Dragon'],
      [2, 'Kept'],
    ]);
  });

  test('the purge paths of a tank are the tank and every version', () => {
    const { connection, tank, publisher } = reported(0);
    connection.sqlite.run(
      "insert into tank_versions (tank_id, version, code, usable_as_enemy, usable_by_player, published_at, tier, stats, stats_version) values (?, 2, 'ST2.b', 1, 0, ?, 1, '{}', 1)",
      [tank, NOW],
    );
    // The maker's page lists the tank, so it goes too.
    expect(purgePathsOfTank(connection, tank)).toEqual([
      `/tanks/${tank}`,
      `/tanks/${tank}/versions/1`,
      `/tanks/${tank}/versions/2`,
      `/publishers/${publisher}`,
    ]);
  });
});

describe('POST /moderation/tanks/:id/dismiss', () => {
  test('closes the open reports as dismissed, keeps the tank, logs each one, purges nothing', async () => {
    const { connection, moderator, post, tank, purged } = reported(2);
    const mod = moderator();
    const response = await post(mod, `/moderation/tanks/${tank}/dismiss`, {});
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true, dismissed: 2 });
    expect(
      connection.db.select().from(tanks).where(eq(tanks.id, tank)).get()!.removedAt,
    ).toBeNull();
    expect(
      connection.db
        .select()
        .from(reports)
        .all()
        .map((r) => r.outcome),
    ).toEqual(['dismissed', 'dismissed']);
    expect(logOf(connection).map((e) => [e.action, e.targetId, e.reportId])).toEqual([
      ['report_dismissed', 'report-0', 'report-0'],
      ['report_dismissed', 'report-1', 'report-1'],
    ]);
    expect(purged).toEqual([]);

    const again = await post(mod, `/moderation/tanks/${tank}/dismiss`, {});
    expect(again.status).toBe(409);
    expect(await again.json()).toEqual({ error: 'no_open_report' });
  });

  test('a body with fields is refused; so are players and visitors', async () => {
    const { connection, login, moderator, post, tank } = reported(1);
    expect(
      (await post(moderator(), `/moderation/tanks/${tank}/dismiss`, { reason: 'x' })).status,
    ).toBe(400);
    expect((await post(login(), `/moderation/tanks/${tank}/dismiss`, {})).status).toBe(403);
    expect((await post(null, `/moderation/tanks/${tank}/dismiss`, {})).status).toBe(401);
    expect(logOf(connection)).toEqual([]);
  });
});

describe('POST /moderation/accounts/:id/ban and unban', () => {
  test('a ban needs a written reason, marks the account and is logged', async () => {
    const { connection, moderator, post, clock } = moderationWorld();
    const mod = moderator();
    const target = addUser(connection, { handle: 'lather_lad', discordId: 't1' });
    for (const body of [{}, { reason: '' }, { reason: 'x'.repeat(MAX_REASON_LENGTH + 1) }]) {
      const response = await post(mod, `/moderation/accounts/${target}/ban`, body);
      expect(response.status).toBe(400);
      expect(((await response.json()) as { error: string }).error).toBe('reason_needed');
    }
    expect(
      connection.db.select().from(users).where(eq(users.id, target)).get()!.bannedAt,
    ).toBeNull();

    clock.now = NOW + 1;
    const response = await post(mod, `/moderation/accounts/${target}/ban`, {
      reason: 'Reports in bulk for no reason.',
    });
    expect(response.status).toBe(200);
    expect(connection.db.select().from(users).where(eq(users.id, target)).get()!.bannedAt).toBe(
      NOW + 1,
    );
    expect(logOf(connection)).toEqual([
      expect.objectContaining({
        actorId: mod.userId,
        action: 'user_banned',
        targetType: 'user',
        targetId: target,
        note: 'Reports in bulk for no reason.',
        createdAt: NOW + 1,
      }),
    ]);
    const twice = await post(mod, `/moderation/accounts/${target}/ban`, { reason: 'again' });
    expect(twice.status).toBe(409);
    expect(logOf(connection)).toHaveLength(1);
  });

  test('unban: the reason is optional, the ban is lifted and logged; nothing to lift is 409', async () => {
    const { connection, moderator, post } = moderationWorld();
    const mod = moderator();
    const target = addUser(connection, { bannedAt: NOW, discordId: 't2' });
    const response = await post(mod, `/moderation/accounts/${target}/unban`, {});
    expect(response.status).toBe(200);
    expect(
      connection.db.select().from(users).where(eq(users.id, target)).get()!.bannedAt,
    ).toBeNull();
    expect(logOf(connection).map((e) => [e.action, e.note])).toEqual([['user_unbanned', null]]);

    const none = await post(mod, `/moderation/accounts/${target}/unban`, {});
    expect(none.status).toBe(409);
    expect(await none.json()).toEqual({ error: 'not_banned' });

    connection.db.update(users).set({ bannedAt: NOW }).where(eq(users.id, target)).run();
    expect(
      (await post(mod, `/moderation/accounts/${target}/unban`, { reason: 'Appeal heard.' })).status,
    ).toBe(200);
    expect(logOf(connection).at(-1)!.note).toBe('Appeal heard.');
    expect((await post(mod, `/moderation/accounts/${target}/unban`, { reason: 5 })).status).toBe(
      400,
    );
  });

  test('a moderator may not ban the owner, a moderator or themselves; the owner may ban moderators and players', async () => {
    const { connection, moderator, owner, post } = moderationWorld();
    const mod = moderator('a');
    const ownerAccount = owner();
    const other = moderator('b');
    for (const id of [ownerAccount.userId, other.userId, mod.userId]) {
      const response = await post(mod, `/moderation/accounts/${id}/ban`, { reason: 'x' });
      expect(response.status).toBe(403);
    }
    expect(
      (await post(ownerAccount, `/moderation/accounts/${ownerAccount.userId}/ban`, { reason: 'x' }))
        .status,
    ).toBe(403);
    expect(
      (await post(ownerAccount, `/moderation/accounts/${other.userId}/ban`, { reason: 'x' }))
        .status,
    ).toBe(200);
    expect(logOf(connection)).toHaveLength(1);
  });

  test('players, banned accounts and visitors cannot ban; an unknown or odd id is 404', async () => {
    const { connection, login, moderator, post } = moderationWorld();
    const target = addUser(connection, { discordId: 't3' });
    for (const [who, status] of [
      [null, 401],
      [login(), 403],
      [login({ bannedAt: NOW }), 403],
    ] as const)
      expect((await post(who, `/moderation/accounts/${target}/ban`, { reason: 'x' })).status).toBe(
        status,
      );
    const mod = moderator();
    for (const id of ['no-such-account', 'x%20y', 'a'.repeat(65)])
      expect((await post(mod, `/moderation/accounts/${id}/ban`, { reason: 'x' })).status).toBe(404);
    expect(
      connection.db.select().from(users).where(eq(users.id, target)).get()!.bannedAt,
    ).toBeNull();
  });

  test('a banned account can no longer report', async () => {
    const { connection, moderator, post, login } = moderationWorld();
    const as = login({ discordId: 't4' });
    const reporter = as.userId;
    const tank = addTank(connection, addUser(connection));
    expect((await post(as, '/me/reports', { tankId: tank, reason: 'spam_or_copy' })).status).toBe(
      201,
    );
    const other = addTank(connection, addUser(connection));
    await post(moderator(), `/moderation/accounts/${reporter}/ban`, { reason: 'Spam.' });
    const refused = await post(as, '/me/reports', { tankId: other, reason: 'spam_or_copy' });
    expect(refused.status).toBe(403);
    expect(await refused.json()).toEqual({ error: 'banned' });
  });
});
