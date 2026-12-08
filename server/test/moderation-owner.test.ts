import { describe, expect, test } from 'bun:test';
import { and, eq } from 'drizzle-orm';
import { moderationLog, reports, sessions, tanks, users } from '../src/schema';
import { startSession } from '../src/sessions';
import { NOW, addTank, addUser } from './helpers';
import { closeWorldsAfterEach, moderationWorld, type Who } from './moderation-world';

closeWorldsAfterEach();

const world = () => {
  const w = moderationWorld();
  /** A tank with `n` open reports by new accounts. */
  const reportedTank = (publisher: string, name: string, n = 1) => {
    const tank = addTank(w.connection, publisher, { name });
    for (let i = 0; i < n; i++)
      w.connection.sqlite.run(
        "insert into reports (id, tank_id, reporter_id, reason, created_at) values (?, ?, ?, 'spam_or_copy', ?)",
        [`${name}-${i}`, tank, addUser(w.connection), NOW],
      );
    return tank;
  };
  const log = () => w.connection.db.select().from(moderationLog).orderBy(moderationLog.id).all();
  return { ...w, reportedTank, log };
};

type Items = { id: number; action: string; [key: string]: any }[];

describe('GET /moderation/log', () => {
  test('shows everything, newest first, with names, and who undid what', async () => {
    const { connection, moderator, owner, post, get, reportedTank, clock } = world();
    const publisher = addUser(connection, { handle: 'suds_lord', discordId: 'p' });
    const tank = reportedTank(publisher, 'Drain Dragon');
    const mod = moderator('mod_ripple');
    const boss = owner();
    clock.now = NOW + 1000;
    await post(mod, `/moderation/tanks/${tank}/remove`, { reason: 'Offensive.' });
    clock.now = NOW + 2000;
    await post(boss, `/moderation/tanks/${tank}/restore`, {});

    const response = await get(mod, '/moderation/log');
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    const body = (await response.json()) as { items: Items; nextBefore: number | null };
    expect(body.nextBefore).toBeNull();
    expect(body.items.map((i) => i.action)).toEqual([
      'tank_restored',
      'report_confirmed',
      'tank_removed',
    ]);
    const [restored, confirmed, removed] = body.items;
    expect(restored).toMatchObject({
      at: NOW + 2000,
      actor: { id: boss.userId, handle: 'the-owner' },
      target: { type: 'tank', id: tank },
      tank: { id: tank, name: 'Drain Dragon', version: null, publisher: { handle: 'suds_lord' } },
      user: null,
      note: null,
      undone: null,
    });
    expect(confirmed).toMatchObject({
      target: { type: 'report' },
      tank: { id: tank, name: 'Drain Dragon', version: null },
    });
    // The owner's restore put the undone mark on the removal.
    expect(removed).toMatchObject({
      actor: { handle: 'mod_ripple' },
      note: 'Offensive.',
      undone: { at: NOW + 2000, by: { id: boss.userId, handle: 'the-owner' } },
    });
  });

  test('a ban shows the account; a deleted account has no handle', async () => {
    const { connection, moderator, post, get } = world();
    const target = addUser(connection, { handle: 'lather_lad', discordId: 't' });
    const mod = moderator();
    await post(mod, `/moderation/accounts/${target}/ban`, { reason: 'Bulk reports.' });
    let body = (await (await get(mod, '/moderation/log')).json()) as { items: Items };
    expect(body.items[0]).toMatchObject({
      action: 'user_banned',
      user: { id: target, handle: 'lather_lad' },
      tank: null,
      note: 'Bulk reports.',
    });
    connection.db
      .update(users)
      .set({ deletedAt: NOW, handle: null, discordId: null })
      .where(eq(users.id, target))
      .run();
    body = (await (await get(mod, '/moderation/log')).json()) as { items: Items };
    expect(body.items[0]!.user).toEqual({ id: target, handle: null });
  });

  test('pages of a size, newest first, with the cursor to the next', async () => {
    const { connection, moderator, post, get } = world();
    const mod = moderator();
    for (let i = 0; i < 5; i++) {
      const target = addUser(connection, { discordId: `t${i}` });
      await post(mod, `/moderation/accounts/${target}/ban`, { reason: `ban ${i}` });
    }
    const first = (await (await get(mod, '/moderation/log?limit=2')).json()) as {
      items: Items;
      nextBefore: number;
    };
    expect(first.items.map((i) => i.note)).toEqual(['ban 4', 'ban 3']);
    const second = (await (
      await get(mod, `/moderation/log?limit=2&before=${first.nextBefore}`)
    ).json()) as { items: Items; nextBefore: number };
    expect(second.items.map((i) => i.note)).toEqual(['ban 2', 'ban 1']);
    const last = (await (
      await get(mod, `/moderation/log?limit=2&before=${second.nextBefore}`)
    ).json()) as { items: Items; nextBefore: number | null };
    expect(last.items.map((i) => i.note)).toEqual(['ban 0']);
    expect(last.nextBefore).toBeNull();
  });

  test('filters: a tank (and its reports), a publisher (account, tanks, reports), an actor', async () => {
    const { connection, moderator, post, get, reportedTank } = world();
    const maker = addUser(connection, { handle: 'maker', discordId: 'm' });
    const other = addUser(connection, { handle: 'other', discordId: 'o' });
    const tankA = reportedTank(maker, 'A');
    const tankB = reportedTank(other, 'B');
    const modA = moderator();
    const modB = moderator();
    await post(modA, `/moderation/tanks/${tankA}/remove`, { reason: 'a' });
    await post(modB, `/moderation/tanks/${tankB}/dismiss`, {});
    await post(modB, `/moderation/accounts/${maker}/ban`, { reason: 'b' });
    const actions = async (query: string) =>
      ((await (await get(modA, `/moderation/log?${query}`)).json()) as { items: Items }).items.map(
        (i) => i.action,
      );

    expect(await actions(`tank=${tankA}`)).toEqual(['report_confirmed', 'tank_removed']);
    expect(await actions(`tank=${tankB}`)).toEqual(['report_dismissed']);
    // The publisher: their account, their tanks and the reports on them.
    expect(await actions(`publisher=${maker}`)).toEqual([
      'user_banned',
      'report_confirmed',
      'tank_removed',
    ]);
    expect(await actions(`actor=${modB.userId}`)).toEqual(['user_banned', 'report_dismissed']);
    // A tank and a publisher together: either.
    expect(await actions(`tank=${tankB}&publisher=${maker}`)).toEqual([
      'user_banned',
      'report_dismissed',
      'report_confirmed',
      'tank_removed',
    ]);
    expect(await actions(`publisher=${maker}&actor=${modA.userId}`)).toEqual([
      'report_confirmed',
      'tank_removed',
    ]);
  });

  test('a wrong, unknown or repeated part of the address is refused', async () => {
    const { moderator, get } = world();
    const mod = moderator();
    for (const query of [
      'limit=0',
      'limit=101',
      'limit=x',
      'limit=2&limit=3',
      'before=0',
      'before=-1',
      'tank=a%20b',
      'publisher=',
      'nope=1',
    ])
      expect((await get(mod, `/moderation/log?${query}`)).status).toBe(400);
    expect((await get(mod, '/moderation/log?limit=100')).status).toBe(200);
  });

  test('moderators and the owner read it; players, banned accounts and visitors do not', async () => {
    const { login, moderator, owner, get } = world();
    expect((await get(moderator(), '/moderation/log')).status).toBe(200);
    expect((await get(owner(), '/moderation/log')).status).toBe(200);
    expect((await get(null, '/moderation/log')).status).toBe(401);
    expect((await get(login(), '/moderation/log')).status).toBe(403);
    expect((await get(login({ bannedAt: NOW }), '/moderation/log')).status).toBe(403);
  });
});

describe("the owner's end-sessions is in the log", () => {
  test('with the number of sessions in the note, also when none ended', async () => {
    const { connection, owner, login, post, log, clock } = world();
    const boss = owner();
    const player = login({ discordId: 'x1' });
    startSession(connection, player.userId, true, NOW);
    clock.now = NOW + 5;
    expect(
      (await post(boss, `/moderation/accounts/${player.userId}/end-sessions`, {})).status,
    ).toBe(200);
    expect(
      (await post(boss, `/moderation/accounts/${player.userId}/end-sessions`, {})).status,
    ).toBe(200);
    expect(log().map((e) => [e.action, e.targetType, e.targetId, e.note, e.createdAt])).toEqual([
      ['sessions_ended', 'user', player.userId, '2 sessions', NOW + 5],
      ['sessions_ended', 'user', player.userId, '0 sessions', NOW + 5],
    ]);
    expect(
      connection.db.select().from(sessions).where(eq(sessions.userId, player.userId)).all(),
    ).toEqual([]);
  });

  test('a refusal writes nothing', async () => {
    const { owner, moderator, login, post, log } = world();
    const target = login({ discordId: 'x2' });
    await post(moderator(), `/moderation/accounts/${target.userId}/end-sessions`, {});
    const boss = owner();
    await post(boss, `/moderation/accounts/${boss.userId}/end-sessions`, {});
    await post(boss, '/moderation/accounts/no-such/end-sessions', {});
    expect(log()).toEqual([]);
  });
});

describe('appointing and removing moderators', () => {
  test('the owner appoints; the new moderator has powers at the next request; it is logged', async () => {
    const { connection, owner, login, post, get, log } = world();
    const boss = owner();
    const player = login({ discordId: 'p1', handle: 'newbie' });
    expect((await get(player, '/moderation/reports')).status).toBe(403);
    const response = await post(
      boss,
      `/moderation/accounts/${player.userId}/appoint-moderator`,
      {},
    );
    expect(response.status).toBe(200);
    expect(connection.db.select().from(users).where(eq(users.id, player.userId)).get()!.role).toBe(
      'moderator',
    );
    expect((await get(player, '/moderation/reports')).status).toBe(200);
    expect(log().map((e) => [e.actorId, e.action, e.targetType, e.targetId])).toEqual([
      [boss.userId, 'moderator_appointed', 'user', player.userId],
    ]);
    const list = (await (await get(boss, '/moderation/moderators')).json()) as { items: unknown[] };
    expect(list.items).toEqual([{ id: player.userId, handle: 'newbie', appointedAt: NOW }]);
  });

  test('the owner removes the role; the powers end at the next request; it is logged', async () => {
    const { connection, owner, moderator, post, get, log } = world();
    const boss = owner();
    const mod = moderator();
    expect((await get(mod, '/moderation/reports')).status).toBe(200);
    expect(
      (await post(boss, `/moderation/accounts/${mod.userId}/remove-moderator`, {})).status,
    ).toBe(200);
    expect(connection.db.select().from(users).where(eq(users.id, mod.userId)).get()!.role).toBe(
      'player',
    );
    expect((await get(mod, '/moderation/reports')).status).toBe(403);
    expect(log().map((e) => e.action)).toEqual(['moderator_removed']);
    expect(
      ((await (await get(boss, '/moderation/moderators')).json()) as { items: unknown[] }).items,
    ).toEqual([]);
  });

  test('refused: already a moderator, not a moderator, banned, deleted, the owner, yourself, unknown', async () => {
    const { connection, owner, moderator, login, post, log } = world();
    const boss = owner();
    const mod = moderator();
    const player = login({ discordId: 'p2' });
    const banned = addUser(connection, { discordId: 'p3', bannedAt: NOW });
    const deleted = addUser(connection, { deletedAt: NOW, keptDiscordId: 'p4' });
    const appoint = (id: string) => post(boss, `/moderation/accounts/${id}/appoint-moderator`, {});
    const remove = (id: string) => post(boss, `/moderation/accounts/${id}/remove-moderator`, {});

    const already = await appoint(mod.userId);
    expect([already.status, await already.json()]).toEqual([409, { error: 'already_moderator' }]);
    const notMod = await remove(player.userId);
    expect([notMod.status, await notMod.json()]).toEqual([409, { error: 'not_moderator' }]);
    for (const id of [banned, deleted]) {
      const response = await appoint(id);
      expect([response.status, await response.json()]).toEqual([409, { error: 'unavailable' }]);
    }
    expect((await appoint(boss.userId)).status).toBe(403);
    expect((await remove(boss.userId)).status).toBe(403);
    expect((await appoint('no-such')).status).toBe(404);
    expect((await appoint('x%20y')).status).toBe(404);
    expect(
      (
        await post(boss, `/moderation/accounts/${player.userId}/appoint-moderator`, {
          role: 'owner',
        })
      ).status,
    ).toBe(400);
    expect(log()).toEqual([]);
  });

  test('only the owner: moderators, players, banned accounts and visitors are refused, nothing changes', async () => {
    const { connection, owner, moderator, login, post, get, log } = world();
    owner();
    const target = login({ discordId: 'p5' });
    const mod = moderator();
    const other = moderator();
    for (const [who, status] of [
      [mod, 403],
      [login(), 403],
      [login({ bannedAt: NOW }), 403],
      [null, 401],
    ] as const) {
      expect(
        (await post(who, `/moderation/accounts/${target.userId}/appoint-moderator`, {})).status,
      ).toBe(status);
      expect(
        (await post(who, `/moderation/accounts/${other.userId}/remove-moderator`, {})).status,
      ).toBe(status);
      expect((await get(who, '/moderation/moderators')).status).toBe(status);
    }
    expect(connection.db.select().from(users).where(eq(users.id, target.userId)).get()!.role).toBe(
      'player',
    );
    expect(connection.db.select().from(users).where(eq(users.id, other.userId)).get()!.role).toBe(
      'moderator',
    );
    expect(log()).toEqual([]);
  });

  test("a stored 'owner' role is still no owner: it cannot appoint", async () => {
    const { login, post } = world();
    const fake = login({ discordId: 'f1', role: 'owner' });
    const target = login({ discordId: 'f2' });
    expect(
      (await post(fake, `/moderation/accounts/${target.userId}/appoint-moderator`, {})).status,
    ).toBe(403);
  });
});

describe('POST /moderation/tanks/:id/restore', () => {
  test('the owner restores one tank: public again, purged, logged, removal marked undone, reports stay handled', async () => {
    const { connection, owner, moderator, post, get, reportedTank, purged, log, clock } = world();
    const maker = addUser(connection, { handle: 'maker' });
    const tank = reportedTank(maker, 'Pops', 2);
    const mod = moderator();
    await post(mod, `/moderation/tanks/${tank}/remove`, { reason: 'Copied.' });
    expect((await get(null, `/tanks/${tank}`)).status).toBe(404);
    purged.length = 0;

    const boss = owner();
    clock.now = NOW + 9000;
    const response = await post(boss, `/moderation/tanks/${tank}/restore`, {});
    expect(response.status).toBe(200);
    expect((await get(null, `/tanks/${tank}`)).status).toBe(200);
    expect(purged).toEqual([
      [`/tanks/${tank}`, `/tanks/${tank}/versions/1`, `/publishers/${maker}`],
    ]);
    expect(connection.db.select().from(tanks).where(eq(tanks.id, tank)).get()).toMatchObject({
      removedAt: null,
      removedBy: null,
    });
    expect(
      connection.db
        .select()
        .from(reports)
        .all()
        .map((r) => r.outcome),
    ).toEqual(['confirmed', 'confirmed']);
    const entries = log();
    expect(entries.find((e) => e.action === 'tank_removed')).toMatchObject({
      undoneAt: NOW + 9000,
      undoneBy: boss.userId,
    });
    expect(entries.at(-1)).toMatchObject({
      actorId: boss.userId,
      action: 'tank_restored',
      targetId: tank,
      createdAt: NOW + 9000,
    });
    // Removed again later, restored again: the second removal is the one marked.
    connection.sqlite.run(
      "insert into reports (id, tank_id, reporter_id, reason, created_at) values ('again', ?, ?, 'spam_or_copy', 1)",
      [tank, addUser(connection)],
    );
    await post(mod, `/moderation/tanks/${tank}/remove`, { reason: 'Again.' });
    await post(boss, `/moderation/tanks/${tank}/restore`, {});
    const removals = log().filter((e) => e.action === 'tank_removed');
    expect(removals.map((e) => e.undoneAt !== null)).toEqual([true, true]);
  });

  test('a tank that is not removed is 409, an unknown one 404; nothing is logged', async () => {
    const { connection, owner, post, log, purged } = world();
    const tank = addTank(connection, addUser(connection));
    const boss = owner();
    const response = await post(boss, `/moderation/tanks/${tank}/restore`, {});
    expect([response.status, await response.json()]).toEqual([409, { error: 'not_removed' }]);
    expect((await post(boss, '/moderation/tanks/no-such/restore', {})).status).toBe(404);
    expect((await post(boss, '/moderation/tanks/x%20y/restore', {})).status).toBe(404);
    expect(log()).toEqual([]);
    expect(purged).toEqual([]);
  });

  test('only the owner restores: a moderator, a player and a visitor are refused', async () => {
    const { connection, moderator, login, post, reportedTank } = world();
    const tank = reportedTank(addUser(connection), 'T');
    await post(moderator(), `/moderation/tanks/${tank}/remove`, { reason: 'x' });
    for (const [who, status] of [
      [moderator(), 403],
      [login(), 403],
      [null, 401],
    ] as const)
      expect((await post(who as Who, `/moderation/tanks/${tank}/restore`, {})).status).toBe(status);
    expect(
      connection.db.select().from(tanks).where(eq(tanks.id, tank)).get()!.removedAt,
    ).not.toBeNull();
  });
});

describe('POST /moderation/accounts/:id/undo-period (undo what one moderator did)', () => {
  /** A moderator who removed one tank, dismissed another's reports and banned a player. */
  function busyModerator() {
    const w = world();
    const { connection, moderator, post, reportedTank, clock } = w;
    const maker = addUser(connection, { handle: 'maker' });
    const modA = moderator('mod_a');
    const modB = moderator('mod_b');
    const removed = reportedTank(maker, 'Removed', 2);
    const dismissed = reportedTank(maker, 'Dismissed', 1);
    const others = reportedTank(maker, 'Others', 1);
    const victim = addUser(connection, { handle: 'victim', discordId: 'v' });
    const otherVictim = addUser(connection, { handle: 'other_victim', discordId: 'ov' });
    return {
      ...w,
      maker,
      modA,
      modB,
      removed,
      dismissed,
      others,
      victim,
      otherVictim,
      async act() {
        clock.now = NOW + 1000;
        await post(modA, `/moderation/tanks/${removed}/remove`, { reason: 'a1' });
        clock.now = NOW + 2000;
        await post(modA, `/moderation/tanks/${dismissed}/dismiss`, {});
        clock.now = NOW + 3000;
        await post(modA, `/moderation/accounts/${victim}/ban`, { reason: 'a3' });
        clock.now = NOW + 4000;
        await post(modB, `/moderation/tanks/${others}/remove`, { reason: 'b1' });
        clock.now = NOW + 5000;
        await post(modB, `/moderation/accounts/${otherVictim}/ban`, { reason: 'b2' });
      },
    };
  }

  test('puts back what the moderator did in the period, and only that; logs and marks it', async () => {
    const w = busyModerator();
    const {
      connection,
      owner,
      post,
      get,
      modA,
      removed,
      dismissed,
      others,
      victim,
      otherVictim,
      purged,
      log,
      clock,
    } = w;
    await w.act();
    purged.length = 0;
    const boss = owner();
    clock.now = NOW + 10_000;

    const response = await post(boss, `/moderation/accounts/${modA.userId}/undo-period`, {
      from: NOW,
      to: NOW + 3500,
    });
    expect(response.status).toBe(200);
    // 1 removal + 2 confirmed reports + 1 dismissal + 1 ban = 5 entries.
    expect(await response.json()).toEqual({ ok: true, undone: 5, restoredTanks: 1 });

    const tankRow = (id: string) =>
      connection.db.select().from(tanks).where(eq(tanks.id, id)).get()!;
    expect(tankRow(removed).removedAt).toBeNull();
    expect(tankRow(others).removedAt).toBe(NOW + 4000);
    expect(
      connection.db.select().from(users).where(eq(users.id, victim)).get()!.bannedAt,
    ).toBeNull();
    expect(
      connection.db.select().from(users).where(eq(users.id, otherVictim)).get()!.bannedAt,
    ).toBe(NOW + 5000);
    const reportsOf = (tank: string) =>
      connection.db.select().from(reports).where(eq(reports.tankId, tank)).all();
    for (const r of [...reportsOf(removed), ...reportsOf(dismissed)])
      expect(r).toMatchObject({ handledBy: null, handledAt: null, outcome: null });
    expect(reportsOf(others)[0]!.outcome).toBe('confirmed');
    // The restored tank is public again and its addresses were purged; the reopened reports are
    // in the queue again.
    expect((await get(null, `/tanks/${removed}`)).status).toBe(200);
    expect((await get(null, `/tanks/${others}`)).status).toBe(404);
    expect(purged).toEqual([
      [`/tanks/${removed}`, `/tanks/${removed}/versions/1`, `/publishers/${w.maker}`],
    ]);
    const inbox = (await (await get(boss, '/moderation/reports')).json()) as {
      items: { tankId: string }[];
    };
    expect(inbox.items.map((i) => i.tankId).sort()).toEqual([removed, dismissed].sort());

    const entries = log();
    const byActor = (id: string) =>
      entries.filter((e) => e.actorId === id && e.action !== 'period_undone');
    expect(
      byActor(modA.userId).every((e) => e.undoneBy === boss.userId && e.undoneAt === NOW + 10_000),
    ).toBe(true);
    expect(byActor(w.modB.userId).every((e) => e.undoneAt === null)).toBe(true);
    expect(entries.at(-1)).toMatchObject({
      actorId: boss.userId,
      action: 'period_undone',
      targetType: 'user',
      targetId: modA.userId,
      createdAt: NOW + 10_000,
      note: `${new Date(NOW).toISOString()} to ${new Date(NOW + 3500).toISOString()}: 5 undone`,
    });
  });

  test('both ends of the period are inside it; a period with nothing in it changes nothing', async () => {
    const w = busyModerator();
    const { connection, owner, post, modA, removed, log } = w;
    await w.act();
    const boss = owner();
    const before = log().length;
    // Before everything, and between actions: nothing.
    for (const [from, to] of [
      [NOW, NOW + 999],
      [NOW + 1001, NOW + 1999],
      [NOW + 3001, NOW + 9000],
    ]) {
      const response = await post(boss, `/moderation/accounts/${modA.userId}/undo-period`, {
        from,
        to,
      });
      expect(await response.json()).toEqual({ ok: true, undone: 0, restoredTanks: 0 });
    }
    expect(log().length).toBe(before);
    // Exactly the time of the removal, both ends.
    const exact = await post(boss, `/moderation/accounts/${modA.userId}/undo-period`, {
      from: NOW + 1000,
      to: NOW + 1000,
    });
    expect(await exact.json()).toEqual({ ok: true, undone: 3, restoredTanks: 1 });
    expect(
      connection.db.select().from(tanks).where(eq(tanks.id, removed)).get()!.removedAt,
    ).toBeNull();
  });

  test('an entry is undone once: the same period again does nothing', async () => {
    const w = busyModerator();
    const { owner, post, modA, log } = w;
    await w.act();
    const boss = owner();
    const body = { from: NOW, to: NOW + 9000 };
    const first = await post(boss, `/moderation/accounts/${modA.userId}/undo-period`, body);
    expect(((await first.json()) as { undone: number }).undone).toBe(5);
    const count = log().length;
    const second = await post(boss, `/moderation/accounts/${modA.userId}/undo-period`, body);
    expect(await second.json()).toEqual({ ok: true, undone: 0, restoredTanks: 0 });
    expect(log().length).toBe(count);
  });

  test("a ban and its later lifting cancel out in the right order; the owner's own restore is not undone again", async () => {
    const w = busyModerator();
    const { connection, owner, post, modA, victim, removed, log, clock } = w;
    const boss = owner();
    clock.now = NOW + 1000;
    await post(modA, `/moderation/accounts/${victim}/ban`, { reason: 'first' });
    clock.now = NOW + 2000;
    await post(modA, `/moderation/accounts/${victim}/unban`, {});
    clock.now = NOW + 3000;
    await post(modA, `/moderation/accounts/${victim}/ban`, { reason: 'second' });
    clock.now = NOW + 4000;
    await post(modA, `/moderation/tanks/${removed}/remove`, { reason: 'r' });
    clock.now = NOW + 5000;
    await post(boss, `/moderation/tanks/${removed}/restore`, {});
    expect(connection.db.select().from(users).where(eq(users.id, victim)).get()!.bannedAt).toBe(
      NOW + 3000,
    );

    clock.now = NOW + 6000;
    const response = await post(boss, `/moderation/accounts/${modA.userId}/undo-period`, {
      from: NOW,
      to: NOW + 6000,
    });
    // Not the removal (the restore already marked it): 3 bans/unbans and 2 reports of that removal? The
    // reports are still confirmed, so they open again.
    expect(((await response.json()) as { restoredTanks: number }).restoredTanks).toBe(0);
    // Newest first: lift "second", put back "first"'s lifting reversed, lift "first": no ban in the end.
    expect(
      connection.db.select().from(users).where(eq(users.id, victim)).get()!.bannedAt,
    ).toBeNull();
    expect(
      log()
        .filter((e) => e.action === 'tank_removed')
        .every((e) => e.undoneBy === boss.userId),
    ).toBe(true);
  });

  test('a removal that is not by that moderator any more is left alone', async () => {
    const w = busyModerator();
    const { connection, owner, post, modA, modB, removed, clock } = w;
    await w.act();
    // The owner restored the tank, and another moderator removed it again.
    const boss = owner();
    clock.now = NOW + 6000;
    await post(boss, `/moderation/tanks/${removed}/restore`, {});
    connection.sqlite.run(
      "insert into reports (id, tank_id, reporter_id, reason, created_at) values ('late', ?, ?, 'spam_or_copy', 1)",
      [removed, addUser(connection)],
    );
    clock.now = NOW + 7000;
    await post(modB, `/moderation/tanks/${removed}/remove`, { reason: 'b' });
    clock.now = NOW + 8000;
    const response = await post(boss, `/moderation/accounts/${modA.userId}/undo-period`, {
      from: NOW,
      to: NOW + 5000,
    });
    expect(((await response.json()) as { restoredTanks: number }).restoredTanks).toBe(0);
    expect(connection.db.select().from(tanks).where(eq(tanks.id, removed)).get()).toMatchObject({
      removedAt: NOW + 7000,
      removedBy: modB.userId,
    });
  });

  test("a moderator's ban that someone else replaced is not lifted; nothing is marked or counted", async () => {
    const w = busyModerator();
    const { connection, owner, post, modA, victim, log, clock } = w;
    const boss = owner();
    clock.now = NOW + 1000;
    await post(modA, `/moderation/accounts/${victim}/ban`, { reason: 'first' });
    clock.now = NOW + 2000;
    await post(boss, `/moderation/accounts/${victim}/unban`, {});
    clock.now = NOW + 3000;
    await post(boss, `/moderation/accounts/${victim}/ban`, { reason: "the owner's own" });
    clock.now = NOW + 4000;
    const response = await post(boss, `/moderation/accounts/${modA.userId}/undo-period`, {
      from: NOW,
      to: NOW + 1500,
    });
    expect(await response.json()).toMatchObject({ ok: true, undone: 0 });
    expect(connection.db.select().from(users).where(eq(users.id, victim)).get()!.bannedAt).toBe(
      NOW + 3000,
    );
    expect(log().some((e) => e.action === 'period_undone')).toBe(false);
    expect(log().every((e) => e.undoneAt === null)).toBe(true);
  });

  test('a lifted ban is not put back on an account that became a moderator since', async () => {
    const w = busyModerator();
    const { connection, owner, post, modA, victim, clock } = w;
    const boss = owner();
    clock.now = NOW + 500;
    await post(boss, `/moderation/accounts/${victim}/ban`, { reason: 'x' });
    clock.now = NOW + 1000;
    await post(modA, `/moderation/accounts/${victim}/unban`, {});
    clock.now = NOW + 2000;
    await post(boss, `/moderation/accounts/${victim}/appoint-moderator`, {});
    clock.now = NOW + 3000;
    const response = await post(boss, `/moderation/accounts/${modA.userId}/undo-period`, {
      from: NOW + 900,
      to: NOW + 1100,
    });
    expect(await response.json()).toMatchObject({ undone: 0 });
    expect(
      connection.db.select().from(users).where(eq(users.id, victim)).get()!.bannedAt,
    ).toBeNull();
  });

  test('reports stay handled while their tank stays removed by someone else', async () => {
    const w = busyModerator();
    const { connection, owner, post, modA, modB, removed, clock } = w;
    await w.act();
    const boss = owner();
    clock.now = NOW + 6000;
    await post(boss, `/moderation/tanks/${removed}/restore`, {});
    connection.sqlite.run(
      "insert into reports (id, tank_id, reporter_id, reason, created_at) values ('late', ?, ?, 'spam_or_copy', 1)",
      [removed, addUser(connection)],
    );
    clock.now = NOW + 7000;
    await post(modB, `/moderation/tanks/${removed}/remove`, { reason: 'b' });
    clock.now = NOW + 8000;
    await post(boss, `/moderation/accounts/${modA.userId}/undo-period`, {
      from: NOW,
      to: NOW + 5000,
    });
    const handled = connection.db
      .select()
      .from(reports)
      .where(and(eq(reports.tankId, removed), eq(reports.handledBy, modA.userId)))
      .all();
    expect(handled.length).toBeGreaterThan(0);
    expect(handled.every((r) => r.outcome === 'confirmed')).toBe(true);
  });

  test('a moderator who was removed from the role can still be undone', async () => {
    const w = busyModerator();
    const { connection, owner, post, modA, victim } = w;
    await w.act();
    const boss = owner();
    await post(boss, `/moderation/accounts/${modA.userId}/remove-moderator`, {});
    const response = await post(boss, `/moderation/accounts/${modA.userId}/undo-period`, {
      from: 0,
      to: NOW + 9999,
    });
    expect(((await response.json()) as { undone: number }).undone).toBe(5);
    expect(
      connection.db.select().from(users).where(eq(users.id, victim)).get()!.bannedAt,
    ).toBeNull();
  });

  test('refused: not the owner, the owner or yourself as target, an unknown account, a bad period', async () => {
    const w = busyModerator();
    const { connection, owner, login, post, modA, modB, log } = w;
    await w.act();
    const boss = owner();
    const stamp = log().length;
    const body = { from: NOW, to: NOW + 9000 };
    for (const [who, status] of [
      [modB, 403],
      [modA, 403],
      [login(), 403],
      [login({ bannedAt: NOW }), 403],
      [null, 401],
    ] as const)
      expect(
        (await post(who as Who, `/moderation/accounts/${modA.userId}/undo-period`, body)).status,
      ).toBe(status);
    expect((await post(boss, `/moderation/accounts/${boss.userId}/undo-period`, body)).status).toBe(
      403,
    );
    expect((await post(boss, '/moderation/accounts/no-such/undo-period', body)).status).toBe(404);
    for (const bad of [
      {},
      { from: NOW },
      { from: NOW + 1, to: NOW },
      { from: -1, to: 5 },
      { from: 1.5, to: 5 },
      { from: '1', to: '2' },
      { from: NOW, to: 1e300 },
      { ...body, extra: 1 },
    ])
      expect(
        (await post(boss, `/moderation/accounts/${modA.userId}/undo-period`, bad)).status,
      ).toBe(400);
    expect(log().length).toBe(stamp);
    expect(connection.db.select().from(tanks).where(eq(tanks.id, w.removed)).get()!.removedAt).toBe(
      NOW + 1000,
    );
  });

  test('all or nothing: a failing log entry leaves everything as it was', async () => {
    const w = busyModerator();
    const { connection, owner, post, modA, removed } = w;
    await w.act();
    const boss = owner();
    connection.sqlite.run(
      "create trigger refuse_undo before insert on moderation_log when new.action = 'period_undone' begin select raise(abort, 'no log'); end",
    );
    const original = console.error;
    console.error = () => {};
    try {
      const response = await post(boss, `/moderation/accounts/${modA.userId}/undo-period`, {
        from: 0,
        to: NOW + 9999,
      });
      expect(response.status).toBe(500);
    } finally {
      console.error = original;
    }
    expect(connection.db.select().from(tanks).where(eq(tanks.id, removed)).get()!.removedAt).toBe(
      NOW + 1000,
    );
    expect(
      connection.db
        .select()
        .from(moderationLog)
        .all()
        .every((e) => e.undoneAt === null),
    ).toBe(true);
  });
});
