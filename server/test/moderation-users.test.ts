import { describe, expect, test } from 'bun:test';
import { eq } from 'drizzle-orm';
import { softDeleteAccount } from '../src/accounts';
import { createApp } from '../src/app';
import { deriveKeys } from '../src/crypto';
import { readConfig } from '../src/config';
import { moderationLog, reports, tanks, users } from '../src/schema';
import { NOW, TEST_AUTH, addTank, addUser } from './helpers';
import { GAME, closeWorldsAfterEach, moderationWorld, type Who } from './moderation-world';

/**
 * The moderator's view of one user, "dismiss all open reports of this user", the report block
 * (decisions 136 and 138), what a ban takes away (15, 86), and the appeal link (15).
 */

closeWorldsAfterEach();

const world = () => {
  const w = moderationWorld();
  let n = 0;
  /** A tank by `publisher`, reported by each of `reporters` (an open report each). */
  const reportedTank = (publisher: string, name: string, reporters: string[]) => {
    const tank = addTank(w.connection, publisher, { name });
    for (const reporter of reporters)
      w.connection.sqlite.run(
        "insert into reports (id, tank_id, reporter_id, reason, created_at) values (?, ?, ?, 'spam_or_copy', ?)",
        [`r${++n}`, tank, reporter, NOW + n],
      );
    return tank;
  };
  const player = (handle: string) => addUser(w.connection, { handle, discordId: `d-${handle}` });
  const log = () => w.connection.db.select().from(moderationLog).orderBy(moderationLog.id).all();
  const view = async (as: Who, id: string) => ({
    status: (await w.get(as, `/moderation/users/${id}`)).status,
    body: (await (await w.get(as, `/moderation/users/${id}`)).json()) as any,
  });
  return { ...w, reportedTank, player, log, view };
};

describe('GET /moderation/users/:id', () => {
  test('past removed tanks, past reports, the counts and the chips', async () => {
    const w = world();
    const { connection, clock, post, moderator, player, reportedTank, view } = w;
    const mod = moderator('mod');
    const maker = player('maker');
    const reporter = player('reporter');
    const t1 = reportedTank(maker, 'Bad tank', [reporter]);
    reportedTank(maker, 'Fine tank', [reporter]);
    const t3 = reportedTank(maker, 'Third', [reporter]);
    clock.now = NOW + 1000;
    await post(mod, `/moderation/tanks/${t1}/remove`, { reason: 'copied' });
    clock.now = NOW + 2000;
    await post(mod, `/moderation/tanks/${t3}/dismiss`, {});

    const makerView = await view(mod, maker);
    expect(makerView.status).toBe(200);
    expect(makerView.body.account).toMatchObject({ id: maker, handle: 'maker', role: 'player' });
    expect(makerView.body.chips).toEqual({ removedTanks: 1, bannedBefore: null });
    expect(makerView.body.ban).toBeNull();
    expect(makerView.body.removedTanks).toMatchObject([
      {
        tankId: t1,
        name: 'Bad tank',
        removedAt: NOW + 1000,
        removedBy: { id: mod.userId, handle: 'mod' },
        reason: 'copied',
      },
    ]);

    const reporterView = await view(mod, reporter);
    expect(reporterView.body.reports.counts).toEqual({
      total: 3,
      open: 1,
      confirmed: 1,
      dismissed: 1,
    });
    expect(reporterView.body.reports.items).toHaveLength(3);
    expect(reporterView.body.reports.items[0]).toMatchObject({
      tank: { publisher: { id: maker, handle: 'maker' } },
      reason: 'spam_or_copy',
    });
    // Nothing a moderator could not already see by name: no Discord id, no sessions.
    expect(JSON.stringify(reporterView.body)).not.toContain('d-reporter');
    expect(connection.db.select().from(users).where(eq(users.id, maker)).get()).toBeTruthy();
  });

  test('a tank that the owner restored is not counted as removed', async () => {
    const { clock, post, moderator, owner, player, reportedTank, view } = world();
    const mod = moderator('mod');
    const boss = owner();
    const maker = player('maker');
    const tank = reportedTank(maker, 'Oops', [player('r')]);
    clock.now = NOW + 1000;
    await post(mod, `/moderation/tanks/${tank}/remove`, { reason: 'wrong' });
    expect((await view(mod, maker)).body.chips.removedTanks).toBe(1);
    clock.now = NOW + 2000;
    await post(boss, `/moderation/tanks/${tank}/restore`, {});
    const after = await view(mod, maker);
    expect(after.body.chips.removedTanks).toBe(0);
    expect(after.body.removedTanks).toEqual([]);
  });

  test('bans: the one in force, the earlier ones, "banned before" and how long ago', async () => {
    const { clock, post, moderator, player, view } = world();
    const mod = moderator('mod');
    const victim = player('victim');
    clock.now = NOW + 100;
    await post(mod, `/moderation/accounts/${victim}/ban`, { reason: 'one' });
    clock.now = NOW + 200;
    await post(mod, `/moderation/accounts/${victim}/unban`, {});
    clock.now = NOW + 300;
    await post(mod, `/moderation/accounts/${victim}/ban`, { reason: 'two' });

    const now = (await view(mod, victim)).body;
    expect(now.ban).toMatchObject({
      givenAt: NOW + 300,
      reason: 'two',
      givenBy: { id: mod.userId },
    });
    expect(now.chips.bannedBefore).toEqual({
      count: 1,
      lastGivenAt: NOW + 100,
      lastEndedAt: NOW + 200,
    });
    expect(now.bans.map((b: { reason: string }) => b.reason)).toEqual(['two', 'one']);
    expect(now.bans[1]).toMatchObject({ endedAt: NOW + 200, endedBy: { id: mod.userId } });
  });

  test('a moderator does not see the reports on the tanks of the owner or of moderators; the owner sees all', async () => {
    const { moderator, owner, player, reportedTank, view } = world();
    const mod = moderator('mod');
    const other = moderator('other');
    const boss = owner();
    const reporter = player('reporter');
    reportedTank(boss.userId, 'Owners', [reporter]);
    reportedTank(other.userId, 'Others', [reporter]);
    reportedTank(mod.userId, 'Own', [reporter]);
    reportedTank(player('maker'), 'Plain', [reporter]);
    expect((await view(mod, reporter)).body.reports.counts.total).toBe(1);
    expect((await view(boss, reporter)).body.reports.counts.total).toBe(4);
  });

  test('a moderator sees players only; the owner sees all; unknown is 404; others are refused', async () => {
    const { moderator, owner, player, login, view, get } = world();
    const mod = moderator('mod');
    const other = moderator('other');
    const boss = owner();
    const maker = player('maker');
    expect((await view(mod, other.userId)).status).toBe(403);
    expect((await view(mod, boss.userId)).status).toBe(403);
    expect((await view(mod, mod.userId)).status).toBe(403);
    expect((await view(boss, other.userId)).body.account.role).toBe('moderator');
    expect((await view(boss, boss.userId)).status).toBe(200);
    expect((await view(boss, 'nobody')).status).toBe(404);
    expect((await view(boss, 'no/body')).status).toBe(404);
    for (const who of [login({ discordId: 'p' }), null])
      expect([401, 403]).toContain((await get(who, `/moderation/users/${maker}`)).status);
  });

  test('a deleted account shows as "deleted user" and nothing else of it', async () => {
    const { connection, moderator, player, view } = world();
    const mod = moderator('mod');
    const gone = player('gone');
    softDeleteAccount(connection, deriveKeys(TEST_AUTH.secret), gone, NOW);
    const shown = await view(mod, gone);
    expect(shown.body.account).toMatchObject({ handle: null, deleted: true });
  });
});

describe('POST /moderation/accounts/:id/dismiss-reports', () => {
  test('closes every open report the user filed as dismissed, the tanks stay, one log entry each', async () => {
    const { connection, clock, post, moderator, player, reportedTank, log } = world();
    const mod = moderator('mod');
    const reporter = player('bulk');
    const other = player('other');
    const makers = [player('a'), player('b')];
    const t1 = reportedTank(makers[0]!, 'One', [reporter, other]);
    const t2 = reportedTank(makers[1]!, 'Two', [reporter]);
    clock.now = NOW + 1000;
    const response = await post(mod, `/moderation/accounts/${reporter}/dismiss-reports`, {});
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true, dismissed: 2, left: 0 });
    const state = connection.db.select().from(reports).all();
    expect(
      state.filter((r) => r.reporterId === reporter).map((r) => [r.outcome, r.handledBy]),
    ).toEqual([
      ['dismissed', mod.userId],
      ['dismissed', mod.userId],
    ]);
    // The other reporter's report on the same tank is not theirs to close.
    expect(state.find((r) => r.reporterId === other)).toMatchObject({
      outcome: null,
      handledAt: null,
    });
    expect(
      connection.db
        .select()
        .from(tanks)
        .all()
        .filter((t) => [t1, t2].includes(t.id) && t.removedAt),
    ).toEqual([]);
    expect(log().filter((e) => e.action === 'report_dismissed')).toHaveLength(2);
    // Nothing is open any more.
    expect((await post(mod, `/moderation/accounts/${reporter}/dismiss-reports`, {})).status).toBe(
      409,
    );
  });

  test('a moderator leaves open the reports on tanks they may not handle; the owner closes those', async () => {
    const { post, moderator, owner, player, reportedTank, connection } = world();
    const mod = moderator('mod');
    const boss = owner();
    const reporter = player('bulk');
    reportedTank(boss.userId, 'Owners', [reporter]);
    reportedTank(player('maker'), 'Plain', [reporter]);
    const first = await post(mod, `/moderation/accounts/${reporter}/dismiss-reports`, {});
    expect(await first.json()).toEqual({ ok: true, dismissed: 1, left: 1 });
    const second = await post(boss, `/moderation/accounts/${reporter}/dismiss-reports`, {});
    expect(await second.json()).toEqual({ ok: true, dismissed: 1, left: 0 });
    expect(
      connection.db
        .select()
        .from(reports)
        .all()
        .every((r) => r.outcome === 'dismissed'),
    ).toBe(true);
  });

  test('refused: a moderator or the owner or yourself as target, an unknown account, a player, a visitor; a body is not taken', async () => {
    const { post, moderator, owner, login, player } = world();
    const mod = moderator('mod');
    const other = moderator('other');
    const boss = owner();
    const plain = login({ discordId: 'p' });
    const path = (id: string) => `/moderation/accounts/${id}/dismiss-reports`;
    expect((await post(mod, path(other.userId))).status).toBe(403);
    expect((await post(mod, path(boss.userId))).status).toBe(403);
    expect((await post(mod, path(mod.userId))).status).toBe(403);
    expect((await post(boss, path(boss.userId))).status).toBe(403);
    expect((await post(boss, path('nobody'))).status).toBe(404);
    expect((await post(boss, path(player('x')), { extra: 1 })).status).toBe(400);
    for (const who of [plain, null])
      expect([401, 403]).toContain((await post(who, path(mod.userId))).status);
  });
});

describe('the report block', () => {
  const FILE = (tankId: string) => ({ tankId, reason: 'spam_or_copy' });

  test('a blocked account cannot report, is not banned and may do everything else; unblocking gives it back', async () => {
    const w = world();
    const m = w.moderator('mod');
    const reporter = w.login({ discordId: 'bulk', handle: 'bulk' });
    const maker = w.player('maker');
    const tankId = addTank(w.connection, maker);
    w.clock.now = NOW + 1000;
    const blocked = await w.post(m, `/moderation/accounts/${reporter.userId}/block-reports`, {
      reason: 'reports everything',
    });
    expect(blocked.status).toBe(200);
    expect(w.log().at(-1)).toMatchObject({
      action: 'user_report_blocked',
      actorId: m.userId,
      targetId: reporter.userId,
      note: 'reports everything',
    });

    const refused = await w.post(reporter, '/me/reports', FILE(tankId));
    expect(refused.status).toBe(403);
    expect(await refused.json()).toEqual({ error: 'report_blocked' });
    const account = (await (await w.get(reporter, '/me/account')).json()) as any;
    expect(account.account.banned).toBe(false);
    expect((await w.get(reporter, '/tanks')).status).toBe(200);
    expect(
      ((await (await w.get(m, `/moderation/users/${reporter.userId}`)).json()) as any).account
        .reportBlockedAt,
    ).toBe(NOW + 1000);
    // Twice is 409.
    expect(
      (await w.post(m, `/moderation/accounts/${reporter.userId}/block-reports`, {})).status,
    ).toBe(409);

    w.clock.now = NOW + 2000;
    expect(
      (await w.post(m, `/moderation/accounts/${reporter.userId}/unblock-reports`, {})).status,
    ).toBe(200);
    expect(w.log().at(-1)).toMatchObject({ action: 'user_report_unblocked', note: null });
    expect((await w.post(reporter, '/me/reports', FILE(tankId))).status).toBe(201);
    expect(
      (await w.post(m, `/moderation/accounts/${reporter.userId}/unblock-reports`, {})).status,
    ).toBe(409);
  });

  test('a ban is still possible beside it, and the block stays when the ban ends', async () => {
    const w = world();
    const m = w.moderator('mod');
    const reporter = w.login({ discordId: 'bulk', handle: 'bulk' });
    await w.post(m, `/moderation/accounts/${reporter.userId}/block-reports`, {});
    expect(
      (await w.post(m, `/moderation/accounts/${reporter.userId}/ban`, { reason: 'got around it' }))
        .status,
    ).toBe(200);
    await w.post(m, `/moderation/accounts/${reporter.userId}/unban`, {});
    const tankId = addTank(w.connection, w.player('maker'));
    expect((await w.post(reporter, '/me/reports', FILE(tankId))).status).toBe(403);
  });

  test('refused: moderators, the owner and yourself as target; players and visitors; a bad reason', async () => {
    const w = world();
    const m = w.moderator('mod');
    const other = w.moderator('other');
    const boss = w.owner();
    const plain = w.login({ discordId: 'p' });
    const victim = w.player('victim');
    for (const verb of ['block-reports', 'unblock-reports']) {
      const path = (id: string) => `/moderation/accounts/${id}/${verb}`;
      expect((await w.post(m, path(other.userId))).status).toBe(403);
      expect((await w.post(m, path(boss.userId))).status).toBe(403);
      expect((await w.post(m, path(m.userId))).status).toBe(403);
      expect((await w.post(m, path('nobody'))).status).toBe(404);
      expect((await w.post(m, path(victim), { reason: 5 })).status).toBe(400);
      expect((await w.post(m, path(victim), { reason: 'x'.repeat(501) })).status).toBe(400);
      for (const who of [plain, null])
        expect([401, 403]).toContain((await w.post(who, path(victim))).status);
    }
    expect(w.log()).toEqual([]);
  });
});

describe('what a ban takes away (decisions 15 and 86), and the appeal link', () => {
  test('a banned account cannot report or publish, can browse and ask who it is, can log out; an ended or a removed ban takes nothing', async () => {
    const w = world();
    const m = w.moderator('mod');
    const boss = w.owner();
    const victim = w.login({ discordId: 'v', handle: 'victim' });
    const tankId = addTank(w.connection, w.player('maker'));
    const report = () => w.post(victim, '/me/reports', { tankId, reason: 'spam_or_copy' });
    const publish = () => w.post(victim, '/me/tanks', { name: 'Mine', code: 'x' });

    await w.post(m, `/moderation/accounts/${victim.userId}/ban`, { reason: 'bad' });
    for (const attempt of [report, publish]) {
      const response = await attempt();
      expect(response.status).toBe(403);
      expect(await response.json()).toEqual({ error: 'banned' });
    }
    expect((await w.get(null, '/tanks')).status).toBe(200);
    expect(((await (await w.get(victim, '/me/account')).json()) as any).account.banned).toBe(true);
    expect((await w.post(victim, '/auth/logout', {})).status).toBeLessThan(400);

    // Ended: allowed again (a new session: logging out ended the first).
    const again = w.login({ discordId: 'v2', handle: 'victim2' });
    await w.post(m, `/moderation/accounts/${again.userId}/ban`, { reason: 'bad' });
    await w.post(m, `/moderation/accounts/${again.userId}/unban`, {});
    expect((await w.post(again, '/me/reports', { tankId, reason: 'spam_or_copy' })).status).toBe(
      201,
    );
    // Removed while in force: the same.
    const third = w.login({ discordId: 'v3', handle: 'victim3' });
    await w.post(m, `/moderation/accounts/${third.userId}/ban`, { reason: 'bad' });
    const banId = w.connection.sqlite
      .query<{ id: number }, [string]>('select id from bans where user_id = ?')
      .get(third.userId)!.id;
    await w.post(boss, `/moderation/bans/${banId}/remove`, {});
    expect((await w.post(third, '/me/reports', { tankId, reason: 'spam_or_copy' })).status).toBe(
      201,
    );
  });

  test('a banned account is told where to appeal, when a link is set up, and nobody else is', async () => {
    const w = world();
    const m = w.moderator('mod');
    const victim = w.login({ discordId: 'v', handle: 'victim' });
    const plain = w.login({ discordId: 'p', handle: 'plain' });
    await w.post(m, `/moderation/accounts/${victim.userId}/ban`, { reason: 'bad' });
    const me = async (app: ReturnType<typeof createApp>, who: NonNullable<Who>) =>
      (
        (await (
          await app.request('/me/account', { headers: { Cookie: who.cookie, Origin: GAME } })
        ).json()) as any
      ).account;

    // No link set up: the answer says so.
    expect((await me(w.app, victim)).appealUrl).toBeNull();
    const linked = createApp(w.connection, {
      now: () => w.clock.now,
      auth: { ...TEST_AUTH, appealUrl: 'https://discord.gg/soaptank' },
    });
    expect((await me(linked, victim)).appealUrl).toBe('https://discord.gg/soaptank');
    expect('appealUrl' in (await me(linked, plain))).toBe(false);
  });

  test('the link is read from SOAPTANK_APPEAL_URL: https only, optional, and not part of the all-or-none rule', () => {
    const env = {
      SOAPTANK_GAME_ORIGIN: TEST_AUTH.gameOrigin,
      SOAPTANK_API_ORIGIN: TEST_AUTH.apiOrigin,
      SOAPTANK_DISCORD_CLIENT_ID: '1',
      SOAPTANK_DISCORD_CLIENT_SECRET: 's',
      SOAPTANK_BAN_HASH_KEY: TEST_AUTH.secret,
      SOAPTANK_OWNER_DISCORD_ID: '123',
      SOAPTANK_BEHIND_CLOUDFLARE: 'false',
    };
    // Left out, it is the maintainer's Discord server (decision 162).
    expect(readConfig(env).auth!.appealUrl).toBe('https://discord.gg/TVqJdFJNE9');
    expect(
      readConfig({ ...env, SOAPTANK_APPEAL_URL: 'https://discord.gg/abc' }).auth!.appealUrl,
    ).toBe('https://discord.gg/abc');
    for (const bad of [
      'http://discord.gg/abc',
      'discord.gg/abc',
      'https://u:p@discord.gg/abc',
      // The game shows only a discord.gg link, so the server holds the setting to it too.
      'https://forms.example.com/appeal',
      'https://discord.gg.evil.example/abc',
      'https://discord.gg:8443/abc',
    ])
      expect(() => readConfig({ ...env, SOAPTANK_APPEAL_URL: bad })).toThrow(/SOAPTANK_APPEAL_URL/);
    // Alone it does not start a login.
    expect(readConfig({ SOAPTANK_APPEAL_URL: 'https://discord.gg/abc' }).auth).toBeNull();
  });
});
