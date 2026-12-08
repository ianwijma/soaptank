import { fakeCards } from './workshop-fake';

/**
 * The moderation server's data and rules for the browser tests, as `server/src/routes/
 * moderation.ts`, `reports.ts` and `moderation-log.ts` answer them: the inbox, one tank, the log,
 * and remove, dismiss and ban with a written reason. A plain object with a handler, so a test can
 * read what the page changed. The real rules are tested on the server itself.
 */

export type Reason =
  'offensive_name_or_note' | 'offensive_drawing' | 'broken_or_unfair' | 'spam_or_copy';

export interface WorldUser {
  id: string;
  handle: string | null;
  /** The owner or another moderator: a moderator may not handle their tanks (the server's rule). */
  protected?: boolean;
  banned?: boolean;
  /** A moderator (also `protected` for the other moderators' purposes). */
  role?: 'moderator';
  /** For finding an account by it (decision 152); wiped when the account is erased. */
  discordId?: string;
  /** The ban rows of this account, oldest first (`removed` ones are hidden from every view). */
  bans?: WorldBan[];
  /** May not report (decision 136). */
  reportBlocked?: boolean;
}

export interface WorldBan {
  id: number;
  givenAt: number;
  givenBy: { id: string; handle: string | null } | null;
  reason: string | null;
  endedAt: number | null;
  endedBy: { id: string; handle: string | null } | null;
  removed?: boolean;
}

export interface WorldReport {
  id: string;
  reporter: WorldUser;
  reason: Reason;
  version: number | null;
  createdAt: number;
  handled: 'confirmed' | 'dismissed' | null;
}

export interface WorldVersion {
  version: number;
  code: string;
  tier: number;
  usableAsEnemy: boolean;
  usableByPlayer: boolean;
  changeNote: string | null;
  publishedAt: number;
}

export interface WorldTank {
  id: string;
  name: string;
  publisher: WorldUser;
  versions: WorldVersion[];
  reports: WorldReport[];
  removed: { at: number; by: string } | null;
  uses: { total: number; recent: number };
  fromLevel: number | null;
}

export interface WorldLogEntry {
  id: number;
  at: number;
  action: string;
  actor: { id: string; handle: string | null };
  target: { type: 'tank' | 'user' | 'report'; id: string };
  tank: {
    id: string;
    name: string;
    version: number | null;
    publisher: { id: string; handle: string | null };
  } | null;
  user: { id: string; handle: string | null } | null;
  note: string | null;
  undone: { at: number; by: { id: string; handle: string | null } } | null;
}

export interface WorldSetting {
  name: string;
  value: number;
  default: number;
  min: number;
  max: number;
  description: string;
  updatedAt: number | null;
}

export interface World {
  tanks: WorldTank[];
  log: WorldLogEntry[];
  /** Entries to a log page. */
  logPageSize: number;
  /** Accounts that have no tank and filed no report, but exist (moderators, a person to find). */
  extraUsers?: WorldUser[];
  settings?: WorldSetting[];
}

export interface Actor {
  id: string;
  handle: string | null;
  role: 'moderator' | 'owner';
}

export interface Answer {
  status: number;
  json: unknown;
}

const HOUR = 3_600_000;

export const USERS = {
  suds: { id: 'u-suds', handle: 'suds_lord' },
  tub: { id: 'u-tub', handle: 'tubcaptain' },
  bubble: { id: 'u-bubble', handle: 'bubblesmith' },
  lather: { id: 'u-lather', handle: 'lather_lad' },
  gone: { id: 'u-gone', handle: null },
  boss: { id: 'u-boss', handle: 'owner', protected: true },
} satisfies Record<string, WorldUser>;

/**
 * Three reported tanks, built from the game's own tanks so they draw: Drain Dragon (3 reports, two
 * versions) by suds_lord, Sponge Siege by a deleted account, Foam Dart by the owner (a moderator
 * may not handle it). One earlier log entry about Drain Dragon's publisher.
 */
export function sampleWorld(now = Date.now()): World {
  // Each world has its own accounts: a test that bans one must not ban it for the next test.
  const users: typeof USERS = structuredClone(USERS);
  const cards = fakeCards(4);
  const version = (card: (typeof cards)[number], n: number, note: string | null): WorldVersion => ({
    version: n,
    code: card.code,
    tier: card.tier,
    usableAsEnemy: card.usableAsEnemy,
    usableByPlayer: card.usableByPlayer,
    changeNote: note,
    publishedAt: now - (10 - n) * 24 * HOUR,
  });
  const report = (
    id: string,
    reporter: WorldUser,
    reason: Reason,
    ago: number,
    version: number | null = null,
  ): WorldReport => ({
    id,
    reporter,
    reason,
    version,
    createdAt: now - ago,
    handled: null,
  });
  return {
    logPageSize: 50,
    tanks: [
      {
        id: 'tank-dragon',
        name: 'Drain Dragon',
        publisher: users.suds,
        versions: [version(cards[0], 1, null), version(cards[1], 2, 'Bigger guns')],
        reports: [
          report('r1', users.tub, 'offensive_name_or_note', 2 * HOUR, 2),
          report('r2', users.bubble, 'broken_or_unfair', 5 * HOUR, 2),
          report('r3', users.lather, 'spam_or_copy', 26 * HOUR, 1),
        ],
        removed: null,
        uses: { total: 9420, recent: 640 },
        fromLevel: 9,
      },
      {
        id: 'tank-siege',
        name: 'Sponge Siege',
        publisher: users.gone,
        versions: [version(cards[2], 1, null)],
        reports: [report('r4', users.tub, 'offensive_drawing', 5 * HOUR, 1)],
        removed: null,
        uses: { total: 120, recent: 9 },
        fromLevel: null,
      },
      {
        id: 'tank-dart',
        name: 'Foam Dart',
        publisher: users.boss,
        versions: [version(cards[3], 1, null)],
        reports: [report('r5', users.lather, 'broken_or_unfair', 30 * HOUR, 1)],
        removed: null,
        uses: { total: 15, recent: 1 },
        fromLevel: 2,
      },
    ],
    log: [
      {
        id: 1,
        at: now - 9 * 24 * HOUR,
        action: 'report_dismissed',
        actor: { id: 'u-squall', handle: 'mod_squall' },
        target: { type: 'report', id: 'old-report' },
        tank: {
          id: 'tank-dragon',
          name: 'Drain Dragon',
          version: 1,
          publisher: { id: users.suds.id, handle: users.suds.handle },
        },
        user: null,
        note: null,
        undone: null,
      },
    ],
  };
}

/** The same as the server's written-reason rule: 1 to 500 characters, plain text. */
function validReason(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const text = value.trim();
  if (text.length === 0 || text.length > 500) return null;
  return /[^\P{Cc}\n\t]|[\p{Cf}\p{Zl}\p{Zp}]/u.test(text) ? null : text;
}

const open = (tank: WorldTank) => tank.reports.filter((r) => r.handled === null);
const person = (user: WorldUser) => ({ id: user.id, handle: user.handle });

/** What a moderator may handle: not the tanks of the owner or another moderator (UNCONFIRMED rule). */
const mayHandle = (actor: Actor, tank: WorldTank) =>
  actor.role === 'owner' || tank.publisher.protected !== true;

function addLog(world: World, entry: Omit<WorldLogEntry, 'id' | 'undone'>) {
  const id = world.log.reduce((n, e) => Math.max(n, e.id), 0) + 1;
  world.log.push({ ...entry, id, undone: null });
}

/**
 * The server's answer to a call under `/moderation/`, or undefined for an address this world does
 * not have. `actor` is who asks; the access check (login, powers) is the caller's.
 */
export function moderationAnswer(
  world: World,
  actor: Actor,
  method: string,
  url: URL,
  body: unknown,
  now = Date.now(),
): Answer | undefined {
  const path = url.pathname;
  const tankOf = (id: string) => world.tanks.find((t) => t.id === id);

  if (method === 'GET' && path === '/moderation/reports') {
    const items = world.tanks
      .filter((t) => t.removed === null && open(t).length > 0 && mayHandle(actor, t))
      .map((t) => ({
        tankId: t.id,
        name: t.name,
        latestVersion: Math.max(...t.versions.map((v) => v.version)),
        publisher: person(t.publisher),
        openReports: open(t).length,
        newestReportAt: Math.max(...open(t).map((r) => r.createdAt)),
        oldestReportAt: Math.min(...open(t).map((r) => r.createdAt)),
      }))
      .sort((a, b) => b.newestReportAt - a.newestReportAt);
    return { status: 200, json: { total: items.length, items } };
  }

  const view = path.match(/^\/moderation\/tanks\/([^/]+)$/);
  if (method === 'GET' && view) {
    const tank = tankOf(decodeURIComponent(view[1]));
    if (!tank || (tank.removed && actor.role !== 'owner'))
      return { status: 404, json: { error: 'not_found' } };
    if (!mayHandle(actor, tank)) return { status: 403, json: { error: 'forbidden' } };
    return {
      status: 200,
      json: {
        tank: {
          id: tank.id,
          name: tank.name,
          latestVersion: Math.max(...tank.versions.map((v) => v.version)),
          publisher: person(tank.publisher),
          createdAt: now - 20 * 24 * HOUR,
          updatedAt: now - 2 * 24 * HOUR,
          removed: tank.removed,
        },
        versions: tank.versions,
        openReports: open(tank)
          .sort((a, b) => b.createdAt - a.createdAt)
          .map((r) => ({
            id: r.id,
            version: r.version,
            reason: r.reason,
            createdAt: r.createdAt,
            reporter: person(r.reporter),
          })),
        handledReports: tank.reports.length - open(tank).length,
      },
    };
  }

  const action = path.match(/^\/moderation\/tanks\/([^/]+)\/(remove|dismiss)$/);
  if (method === 'POST' && action) {
    const tank = tankOf(decodeURIComponent(action[1]));
    const remove = action[2] === 'remove';
    const record = (body ?? {}) as Record<string, unknown>;
    const reason = remove ? validReason(record.reason) : null;
    if (remove && reason === null)
      return {
        status: 400,
        json: { error: 'reason_needed', message: 'A removal needs a written reason.' },
      };
    if (!tank) return { status: 404, json: { error: 'not_found' } };
    if (!mayHandle(actor, tank)) return { status: 403, json: { error: 'forbidden' } };
    if (tank.removed) return { status: 409, json: { error: 'already_removed' } };
    const reports = open(tank);
    if (reports.length === 0) return { status: 409, json: { error: 'no_open_report' } };
    const logTank = {
      id: tank.id,
      name: tank.name,
      version: null,
      publisher: person(tank.publisher),
    };
    for (const r of reports) {
      r.handled = remove ? 'confirmed' : 'dismissed';
      addLog(world, {
        at: now,
        action: remove ? 'report_confirmed' : 'report_dismissed',
        actor: { id: actor.id, handle: actor.handle },
        target: { type: 'report', id: r.id },
        tank: { ...logTank, version: r.version },
        user: null,
        note: null,
      });
    }
    if (remove) {
      tank.removed = { at: now, by: actor.id };
      addLog(world, {
        at: now,
        action: 'tank_removed',
        actor: { id: actor.id, handle: actor.handle },
        target: { type: 'tank', id: tank.id },
        tank: logTank,
        user: null,
        note: reason,
      });
    }
    return {
      status: 200,
      json: remove
        ? { ok: true, confirmed: reports.length }
        : { ok: true, dismissed: reports.length },
    };
  }

  const ban = path.match(/^\/moderation\/accounts\/([^/]+)\/ban$/);
  if (method === 'POST' && ban) {
    const record = (body ?? {}) as Record<string, unknown>;
    const reason = validReason(record.reason);
    if (reason === null)
      return {
        status: 400,
        json: { error: 'reason_needed', message: 'A ban needs a written reason.' },
      };
    const id = decodeURIComponent(ban[1]);
    const user = usersOf(world).find((u) => u.id === id);
    if (!user) return { status: 404, json: { error: 'not_found' } };
    if (user.protected && actor.role !== 'owner')
      return { status: 403, json: { error: 'forbidden' } };
    if (user.banned) return { status: 409, json: { error: 'already_banned' } };
    user.banned = true;
    (user.bans ??= []).push({
      id: nextBanId(world),
      givenAt: now,
      givenBy: { id: actor.id, handle: actor.handle },
      reason,
      endedAt: null,
      endedBy: null,
    });
    addLog(world, {
      at: now,
      action: 'user_banned',
      actor: { id: actor.id, handle: actor.handle },
      target: { type: 'user', id: user.id },
      tank: null,
      user: person(user),
      note: reason,
    });
    return { status: 200, json: { ok: true } };
  }

  const answered =
    userAnswer(world, actor, method, path, body, now) ??
    ownerAnswer(world, actor, method, path, body, now);
  if (answered) return answered;

  if (method === 'GET' && path === '/moderation/log') {
    const tank = url.searchParams.get('tank');
    const publisher = url.searchParams.get('publisher');
    const before = url.searchParams.get('before');
    const matches = world.log
      .filter((e) => {
        if (tank === null && publisher === null) return true;
        return (
          (tank !== null &&
            (e.tank?.id === tank || (e.target.type === 'tank' && e.target.id === tank))) ||
          (publisher !== null &&
            (e.tank?.publisher.id === publisher ||
              (e.target.type === 'user' && e.target.id === publisher)))
        );
      })
      .filter((e) => before === null || e.id < Number(before))
      .sort((a, b) => b.id - a.id);
    const items = matches.slice(0, world.logPageSize);
    return {
      status: 200,
      json: {
        items,
        nextBefore: matches.length > items.length ? items[items.length - 1].id : null,
      },
    };
  }

  return undefined;
}

// ---- One user: the view, and what moderators do besides banning -------------------------------

/** Every account the world knows: the publishers and the reporters, once each. */
export function usersOf(world: World): WorldUser[] {
  const known = new Map<string, WorldUser>();
  for (const tank of world.tanks) {
    known.set(tank.publisher.id, tank.publisher);
    for (const report of tank.reports)
      if (!known.has(report.reporter.id)) known.set(report.reporter.id, report.reporter);
  }
  for (const user of world.extraUsers ?? []) if (!known.has(user.id)) known.set(user.id, user);
  return [...known.values()];
}

const nextBanId = (world: World) =>
  usersOf(world).reduce((n, u) => (u.bans ?? []).reduce((m, b) => Math.max(m, b.id), n), 0) + 1;

/** An optional written reason: absent is fine, written it is plain text (else the server's 400). */
function optionalReason(body: unknown): { reason: string | null } | 'bad' {
  const given = ((body ?? {}) as Record<string, unknown>).reason;
  if (given === undefined || given === null) return { reason: null };
  const reason = validReason(given);
  return reason === null ? 'bad' : { reason };
}
const badBody = {
  status: 400,
  json: { error: 'bad_body', message: '"reason" is a short plain text.' },
};

/** `GET /moderation/users/<id>` and the calls of `routes/moderation-users.ts`, as the server answers. */
function userAnswer(
  world: World,
  actor: Actor,
  method: string,
  path: string,
  body: unknown,
  now: number,
): Answer | undefined {
  const find = (id: string) => usersOf(world).find((u) => u.id === decodeURIComponent(id));
  const by = { id: actor.id, handle: actor.handle };
  const log = (action: string, user: WorldUser, note: string | null) =>
    addLog(world, {
      at: now,
      action,
      actor: by,
      target: { type: 'user', id: user.id },
      tank: null,
      user: person(user),
      note,
    });

  const view = path.match(/^\/moderation\/users\/([^/]+)$/);
  if (method === 'GET' && view) {
    const user = find(view[1]);
    if (!user) return { status: 404, json: { error: 'not_found' } };
    // A moderator sees players only.
    if (user.protected && actor.role !== 'owner')
      return { status: 403, json: { error: 'forbidden' } };
    const rows = (user.bans ?? []).filter((b) => !b.removed).sort((a, b) => b.givenAt - a.givenAt);
    const inForce = rows.find((b) => b.endedAt === null);
    const earlier = rows.filter((b) => b.endedAt !== null);
    const removed = world.tanks.filter((t) => t.publisher.id === user.id && t.removed !== null);
    const reports = world.tanks
      .filter((t) => mayHandle(actor, t))
      .flatMap((t) => t.reports.filter((r) => r.reporter.id === user.id).map((r) => ({ t, r })))
      .sort((a, b) => b.r.createdAt - a.r.createdAt);
    const count = (outcome: 'confirmed' | 'dismissed' | null) =>
      reports.filter(({ r }) => r.handled === outcome).length;
    return {
      status: 200,
      json: {
        account: {
          id: user.id,
          handle: user.handle,
          deleted: user.handle === null,
          createdAt: now - 90 * 24 * HOUR,
          role: user.role === 'moderator' ? 'moderator' : 'player',
          reportBlockedAt: user.reportBlocked ? now - 3 * HOUR : null,
        },
        ban: inForce
          ? {
              id: inForce.id,
              givenAt: inForce.givenAt,
              givenBy: inForce.givenBy,
              reason: inForce.reason,
            }
          : null,
        chips: {
          removedTanks: removed.length,
          bannedBefore: earlier[0]
            ? {
                count: earlier.length,
                lastGivenAt: earlier[0].givenAt,
                lastEndedAt: earlier[0].endedAt,
              }
            : null,
        },
        bans: rows.map((b) => ({
          id: b.id,
          givenAt: b.givenAt,
          givenBy: b.givenBy,
          reason: b.reason,
          endedAt: b.endedAt,
          endedBy: b.endedBy,
        })),
        removedTanks: removed.map((t, i) => {
          const entry = world.log.find((e) => e.action === 'tank_removed' && e.target.id === t.id);
          return {
            entryId: entry?.id ?? 1000 + i,
            tankId: t.id,
            name: t.name,
            removedAt: t.removed!.at,
            removedBy: entry ? entry.actor : { id: t.removed!.by, handle: null },
            reason: entry?.note ?? null,
          };
        }),
        reports: {
          counts: {
            total: reports.length,
            open: count(null),
            confirmed: count('confirmed'),
            dismissed: count('dismissed'),
          },
          items: reports.map(({ t, r }) => ({
            id: r.id,
            tank: { id: t.id, name: t.name, publisher: person(t.publisher) },
            version: r.version,
            reason: r.reason,
            filedAt: r.createdAt,
            outcome: r.handled,
            handledAt: r.handled ? r.createdAt + HOUR : null,
          })),
        },
      },
    };
  }

  const account = path.match(
    /^\/moderation\/accounts\/([^/]+)\/(dismiss-reports|block-reports|unblock-reports|unban)$/,
  );
  if (method === 'POST' && account) {
    const user = find(account[1]);
    const kind = account[2];
    const asked = kind === 'dismiss-reports' ? { reason: null } : optionalReason(body);
    if (asked === 'bad') return badBody;
    if (!user) return { status: 404, json: { error: 'not_found' } };
    if (user.protected && actor.role !== 'owner')
      return { status: 403, json: { error: 'forbidden' } };
    if (kind === 'dismiss-reports') {
      const mine = world.tanks.flatMap((t) =>
        t.reports
          .filter((r) => r.reporter.id === user.id && r.handled === null)
          .map((r) => ({ t, r })),
      );
      const mayDo = mine.filter(({ t }) => mayHandle(actor, t));
      if (mayDo.length === 0) return { status: 409, json: { error: 'no_open_report' } };
      for (const { t, r } of mayDo) {
        r.handled = 'dismissed';
        addLog(world, {
          at: now,
          action: 'report_dismissed',
          actor: by,
          target: { type: 'report', id: r.id },
          tank: { id: t.id, name: t.name, version: r.version, publisher: person(t.publisher) },
          user: null,
          note: 'with all open reports of this user',
        });
      }
      return {
        status: 200,
        json: { ok: true, dismissed: mayDo.length, left: mine.length - mayDo.length },
      };
    }
    if (kind === 'block-reports' || kind === 'unblock-reports') {
      const block = kind === 'block-reports';
      if ((user.reportBlocked === true) === block)
        return { status: 409, json: { error: block ? 'already_blocked' : 'not_blocked' } };
      user.reportBlocked = block;
      log(block ? 'user_report_blocked' : 'user_report_unblocked', user, asked.reason);
      return { status: 200, json: { ok: true } };
    }
    // unban
    const inForce = (user.bans ?? []).find((b) => b.endedAt === null && !b.removed);
    if (!user.banned && !inForce) return { status: 409, json: { error: 'not_banned' } };
    user.banned = false;
    if (inForce) {
      inForce.endedAt = now;
      inForce.endedBy = by;
    }
    log('user_unbanned', user, asked.reason);
    return { status: 200, json: { ok: true } };
  }

  const removeBan = path.match(/^\/moderation\/bans\/(\d+)\/remove$/);
  if (method === 'POST' && removeBan) {
    // Only the owner takes a ban away (the matrix's restore-and-undo).
    if (actor.role !== 'owner') return { status: 403, json: { error: 'forbidden' } };
    const asked = optionalReason(body);
    if (asked === 'bad') return badBody;
    const id = Number(removeBan[1]);
    const owner = usersOf(world).find((u) => (u.bans ?? []).some((b) => b.id === id));
    const row = owner?.bans?.find((b) => b.id === id);
    if (!owner || !row) return { status: 404, json: { error: 'not_found' } };
    if (row.removed) return { status: 409, json: { error: 'already_removed' } };
    row.removed = true;
    const lifted = row.endedAt === null;
    if (lifted) {
      row.endedAt = now;
      row.endedBy = by;
      owner.banned = false;
    }
    log('ban_removed', owner, asked.reason);
    return { status: 200, json: { ok: true, lifted } };
  }
  return undefined;
}

// ---- What only the owner does ---------------------------------------------------------------

const UNDOABLE = ['tank_removed', 'report_confirmed', 'report_dismissed', 'user_banned'];

/** The calls of `routes/moderation-owner.ts` and `routes/settings.ts`, as the server answers them. */
function ownerAnswer(
  world: World,
  actor: Actor,
  method: string,
  path: string,
  body: unknown,
  now: number,
): Answer | undefined {
  const mine =
    (method === 'GET' && (path === '/moderation/moderators' || path === '/moderation/settings')) ||
    (method === 'PUT' && /^\/moderation\/settings\/[^/]+$/.test(path)) ||
    (method === 'POST' &&
      (/^\/moderation\/tanks\/[^/]+\/restore$/.test(path) ||
        /^\/moderation\/accounts\/(find-by-discord-id|[^/]+\/(appoint-moderator|remove-moderator|erase|undo-period))$/.test(
          path,
        )));
  if (!mine) return undefined;
  // Everything here is the owner's alone (the matrix's appoint, restore, erase and settings).
  if (actor.role !== 'owner') return { status: 403, json: { error: 'forbidden' } };

  const by = { id: actor.id, handle: actor.handle };
  const find = (id: string) => usersOf(world).find((u) => u.id === decodeURIComponent(id));
  const record = (body ?? {}) as Record<string, unknown>;
  const logUser = (action: string, user: WorldUser, note: string | null = null) =>
    addLog(world, {
      at: now,
      action,
      actor: by,
      target: { type: 'user', id: user.id },
      tank: null,
      user: person(user),
      note,
    });

  if (method === 'GET' && path === '/moderation/moderators') {
    const items = usersOf(world)
      .filter((u) => u.role === 'moderator')
      .map((u) => {
        const appointed = world.log
          .filter((e) => e.action === 'moderator_appointed' && e.target.id === u.id && !e.undone)
          .sort((a, b) => b.id - a.id)[0];
        return { id: u.id, handle: u.handle, appointedAt: appointed?.at ?? null };
      })
      .sort((a, b) => (a.appointedAt ?? 0) - (b.appointedAt ?? 0) || a.id.localeCompare(b.id));
    return { status: 200, json: { items } };
  }

  if (method === 'GET' && path === '/moderation/settings')
    return { status: 200, json: { settings: world.settings ?? [] } };

  const setting = path.match(/^\/moderation\/settings\/([^/]+)$/);
  if (method === 'PUT' && setting) {
    const row = (world.settings ?? []).find((s) => s.name === decodeURIComponent(setting[1]));
    if (!row) return { status: 404, json: { error: 'not_found' } };
    const value = record.value;
    if (!Number.isSafeInteger(value) || (value as number) < row.min || (value as number) > row.max)
      return {
        status: 400,
        json: {
          error: 'bad_value',
          message: `The value is a whole number from ${row.min} to ${row.max}.`,
        },
      };
    row.value = value as number;
    row.updatedAt = now;
    return { status: 200, json: { name: row.name, value: row.value } };
  }

  const restore = path.match(/^\/moderation\/tanks\/([^/]+)\/restore$/);
  if (method === 'POST' && restore) {
    const tank = world.tanks.find((t) => t.id === decodeURIComponent(restore[1]));
    if (!tank) return { status: 404, json: { error: 'not_found' } };
    if (!tank.removed) return { status: 409, json: { error: 'not_removed' } };
    tank.removed = null;
    addLog(world, {
      at: now,
      action: 'tank_restored',
      actor: by,
      target: { type: 'tank', id: tank.id },
      tank: { id: tank.id, name: tank.name, version: null, publisher: person(tank.publisher) },
      user: null,
      note: null,
    });
    return { status: 200, json: { ok: true } };
  }

  if (method === 'POST' && path === '/moderation/accounts/find-by-discord-id') {
    const given = record.discordId;
    if (typeof given !== 'string' || !/^\d{1,32}$/.test(given))
      return {
        status: 400,
        json: { error: 'bad_body', message: '"discordId" is the Discord user id: digits only.' },
      };
    const user = usersOf(world).find((u) => u.discordId === given);
    return user
      ? { status: 200, json: { id: user.id } }
      : { status: 404, json: { error: 'not_found' } };
  }

  const account = path.match(
    /^\/moderation\/accounts\/([^/]+)\/(appoint-moderator|remove-moderator|erase|undo-period)$/,
  );
  if (method === 'POST' && account) {
    const user = find(account[1]);
    if (!user) return { status: 404, json: { error: 'not_found' } };
    // The owner may act on any account but their own.
    if (user.id === actor.id) return { status: 403, json: { error: 'forbidden' } };
    const kind = account[2];
    if (kind === 'appoint-moderator') {
      if (user.handle === null || user.banned)
        return { status: 409, json: { error: 'unavailable' } };
      if (user.role === 'moderator') return { status: 409, json: { error: 'already_moderator' } };
      user.role = 'moderator';
      user.protected = true;
      logUser('moderator_appointed', user);
      return { status: 200, json: { ok: true } };
    }
    if (kind === 'remove-moderator') {
      if (user.role !== 'moderator') return { status: 409, json: { error: 'not_moderator' } };
      user.role = undefined;
      user.protected = false;
      logUser('moderator_removed', user);
      return { status: 200, json: { ok: true } };
    }
    if (kind === 'erase') {
      const asked = optionalReason(body);
      if (asked === 'bad') return badBody;
      if (user.handle === null && user.discordId === undefined)
        return { status: 409, json: { error: 'already_erased' } };
      user.handle = null;
      user.discordId = undefined;
      logUser('account_erased', user, asked.reason);
      return { status: 200, json: { ok: true } };
    }
    // undo-period
    const { from, to } = record;
    if (
      !Number.isSafeInteger(from) ||
      !Number.isSafeInteger(to) ||
      (from as number) > (to as number)
    )
      return {
        status: 400,
        json: {
          error: 'bad_body',
          message:
            'The period is a start and an end time in milliseconds, the start not after the end.',
        },
      };
    const entries = world.log
      .filter(
        (e) =>
          e.actor.id === user.id &&
          !e.undone &&
          e.at >= (from as number) &&
          e.at <= (to as number) &&
          UNDOABLE.includes(e.action),
      )
      .sort((a, b) => b.id - a.id);
    let undone = 0;
    let restored = 0;
    for (const entry of entries) {
      let worked = false;
      if (entry.action === 'tank_removed') {
        const tank = world.tanks.find((t) => t.id === entry.target.id);
        if (tank?.removed && tank.removed.by === user.id) {
          tank.removed = null;
          restored += 1;
          worked = true;
        }
      } else if (entry.action === 'user_banned') {
        const banned = usersOf(world).find((u) => u.id === entry.target.id);
        const row = banned?.bans?.find((b) => b.endedAt === null && !b.removed);
        if (banned && row) {
          row.endedAt = now;
          row.endedBy = by;
          banned.banned = false;
          worked = true;
        }
      } else {
        const report = world.tanks.flatMap((t) => t.reports).find((r) => r.id === entry.target.id);
        if (report && report.handled !== null) {
          report.handled = null;
          worked = true;
        }
      }
      if (!worked) continue;
      entry.undone = { at: now, by };
      undone += 1;
    }
    if (undone > 0) logUser('period_undone', user, `${undone} undone`);
    return { status: 200, json: { ok: true, undone, restoredTanks: restored } };
  }
  return undefined;
}

/** The server's settings as they are on a fresh database (decisions 112 and 125). */
export const DEFAULT_SETTINGS = (): WorldSetting[] => [
  {
    name: 'publishes-per-day',
    value: 10,
    default: 10,
    min: 1,
    max: 1000,
    description: 'How many times one account may publish a tank or a new version in a UTC day.',
    updatedAt: null,
  },
  {
    name: 'tanks-per-tier',
    value: 10,
    default: 10,
    min: 1,
    max: 50,
    description:
      'How many tanks of each tier the weekly pack takes (decision 112). Read when a pack is built.',
    updatedAt: null,
  },
];

/**
 * The history world for the owner: a moderator (mod_squall, who removed Old Soap), a player with a
 * Discord id to find, and the settings.
 */
export function ownerWorld(now = Date.now()): World {
  const world = historyWorld(now);
  world.extraUsers = [
    {
      id: 'u-squall',
      handle: 'mod_squall',
      role: 'moderator',
      protected: true,
      discordId: '555000111222333444',
    },
    { id: 'u-foam', handle: 'foamfan', discordId: '123456789012345678' },
  ];
  world.log.push({
    id: 3,
    at: now - 130 * 24 * HOUR,
    action: 'moderator_appointed',
    actor: { id: 'u-boss', handle: 'owner' },
    target: { type: 'user', id: 'u-squall' },
    tank: null,
    user: { id: 'u-squall', handle: 'mod_squall' },
    note: null,
    undone: null,
  });
  world.settings = DEFAULT_SETTINGS();
  return world;
}

/**
 * The sample world with a history for suds_lord, who published Drain Dragon: one earlier tank that
 * was removed, and a ban that ended about eight months ago. Logged as the server would.
 */
export function historyWorld(now = Date.now()): World {
  const world = sampleWorld(now);
  const dragon = world.tanks[0];
  const old: WorldTank = {
    ...dragon,
    id: 'tank-old',
    name: 'Old Soap',
    reports: [],
    removed: { at: now - 120 * 24 * HOUR, by: 'u-squall' },
  };
  world.tanks.push(old);
  dragon.publisher.bans = [
    {
      id: 1,
      givenAt: now - 250 * 24 * HOUR,
      givenBy: { id: 'u-squall', handle: 'mod_squall' },
      reason: 'Spam.',
      endedAt: now - 240 * 24 * HOUR,
      endedBy: { id: 'u-squall', handle: 'mod_squall' },
    },
  ];
  world.log.push({
    id: 2,
    at: now - 120 * 24 * HOUR,
    action: 'tank_removed',
    actor: { id: 'u-squall', handle: 'mod_squall' },
    target: { type: 'tank', id: 'tank-old' },
    tank: {
      id: 'tank-old',
      name: 'Old Soap',
      version: null,
      publisher: person(dragon.publisher),
    },
    user: null,
    note: 'Copied from another tank.',
    undone: null,
  });
  return world;
}

/** The public page of a tank (`GET /tanks/<id>[/versions/<n>]`), as the game's workshop client reads it. */
export function publicTankAnswer(world: World, path: string): Answer | undefined {
  const match = path.match(/^\/tanks\/([^/]+)(?:\/versions\/(\d+))?$/);
  if (!match) return undefined;
  const tank = world.tanks.find((t) => t.id === match[1]);
  if (!tank || tank.removed) return { status: 404, json: { error: 'not_found' } };
  const latest = Math.max(...tank.versions.map((v) => v.version));
  const shown = tank.versions.find((v) => v.version === (match[2] ? Number(match[2]) : latest));
  if (!shown) return { status: 404, json: { error: 'not_found' } };
  const summary = (v: WorldVersion) => ({
    version: v.version,
    changeNote: v.changeNote,
    publishedAt: v.publishedAt,
    tier: v.tier,
    usableAsEnemy: v.usableAsEnemy,
    usableByPlayer: v.usableByPlayer,
  });
  return {
    status: 200,
    json: {
      id: tank.id,
      name: tank.name,
      publisher:
        tank.publisher.handle === null ? { id: null, handle: null } : person(tank.publisher),
      latestVersion: latest,
      uses: tank.uses,
      createdAt: 1,
      updatedAt: 2,
      version: {
        ...summary(shown),
        code: shown.code,
        fromLevel: tank.fromLevel,
        stats: null,
        statsVersion: 1,
      },
      versions: tank.versions.map(summary),
    },
  };
}
