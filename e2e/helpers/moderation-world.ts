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
  undone: null;
}

export interface World {
  tanks: WorldTank[];
  log: WorldLogEntry[];
  /** Entries to a log page. */
  logPageSize: number;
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
        publisher: USERS.suds,
        versions: [version(cards[0], 1, null), version(cards[1], 2, 'Bigger guns')],
        reports: [
          report('r1', USERS.tub, 'offensive_name_or_note', 2 * HOUR, 2),
          report('r2', USERS.bubble, 'broken_or_unfair', 5 * HOUR, 2),
          report('r3', USERS.lather, 'spam_or_copy', 26 * HOUR, 1),
        ],
        removed: null,
        uses: { total: 9420, recent: 640 },
        fromLevel: 9,
      },
      {
        id: 'tank-siege',
        name: 'Sponge Siege',
        publisher: USERS.gone,
        versions: [version(cards[2], 1, null)],
        reports: [report('r4', USERS.tub, 'offensive_drawing', 5 * HOUR, 1)],
        removed: null,
        uses: { total: 120, recent: 9 },
        fromLevel: null,
      },
      {
        id: 'tank-dart',
        name: 'Foam Dart',
        publisher: USERS.boss,
        versions: [version(cards[3], 1, null)],
        reports: [report('r5', USERS.lather, 'broken_or_unfair', 30 * HOUR, 1)],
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
          publisher: { id: USERS.suds.id, handle: USERS.suds.handle },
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
    const user = world.tanks.map((t) => t.publisher).find((u) => u.id === id);
    if (!user) return { status: 404, json: { error: 'not_found' } };
    if (user.protected && actor.role !== 'owner')
      return { status: 403, json: { error: 'forbidden' } };
    if (user.banned) return { status: 409, json: { error: 'already_banned' } };
    user.banned = true;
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
