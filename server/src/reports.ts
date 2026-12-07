import { and, asc, desc, eq, gt, isNotNull, isNull, sql, type SQL } from 'drizzle-orm';
import type { ReportReason } from '../../src/game/core/report-reasons';
import { writeTransaction, type Connection } from './db';
import { newId } from './ids';
import { reports, tanks, tankVersions, users } from './schema';

/**
 * Reports on tanks and the queue that moderators work from (plan, workstream G, "Moderation and
 * removal": a report alone removes nothing; a moderator confirms it). Plain functions on the
 * database; who may call them is the route's business.
 */

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * How many reports one account may file in a rolling 24 hours (docs/backend-security.md, section 6:
 * "Reports per account, 20 a day"). UNCONFIRMED starting value; it holds for moderators too.
 */
export const REPORTS_PER_ACCOUNT_PER_DAY = 20;

/** Tanks shown in the inbox at most. UNCONFIRMED starting value. */
export const INBOX_LIMIT = 100;

export type FileReportResult =
  | { ok: true; id: string }
  | { ok: false; error: 'not_found' | 'own_tank' | 'already_reported' | 'report_blocked' }
  | { ok: false; error: 'rate_limited'; retryAfterSeconds: number };

/**
 * Files a report. The tank must be on show (a removed tank is as good as missing) and the version,
 * if one is named, must exist. Refused: a report on the account's own tank (UNCONFIRMED reading),
 * a second open report by the same account on the same tank, and more than the daily limit.
 */
export function fileReport(
  connection: Pick<Connection, 'db'>,
  input: {
    reporterId: string;
    tankId: string;
    version: number | null;
    reason: ReportReason;
    now: number;
  },
): FileReportResult {
  return writeTransaction(connection, (tx) => {
    // A report block (decision 136) takes the ability away without a ban.
    const reporter = tx
      .select({ blockedAt: users.reportBlockedAt })
      .from(users)
      .where(eq(users.id, input.reporterId))
      .get();
    if (reporter?.blockedAt != null) return { ok: false, error: 'report_blocked' };
    const tank = tx
      .select({ ownerId: tanks.ownerId })
      .from(tanks)
      .where(and(eq(tanks.id, input.tankId), isNull(tanks.removedAt)))
      .get();
    if (!tank) return { ok: false, error: 'not_found' };
    if (input.version !== null) {
      const version = tx
        .select({ version: tankVersions.version })
        .from(tankVersions)
        .where(and(eq(tankVersions.tankId, input.tankId), eq(tankVersions.version, input.version)))
        .get();
      if (!version) return { ok: false, error: 'not_found' };
    }
    if (tank.ownerId === input.reporterId) return { ok: false, error: 'own_tank' };

    const already = tx
      .select({ id: reports.id })
      .from(reports)
      .where(
        and(
          eq(reports.tankId, input.tankId),
          eq(reports.reporterId, input.reporterId),
          isNull(reports.handledAt),
        ),
      )
      .get();
    if (already) return { ok: false, error: 'already_reported' };

    const recent = tx
      .select({ createdAt: reports.createdAt })
      .from(reports)
      .where(
        and(eq(reports.reporterId, input.reporterId), gt(reports.createdAt, input.now - DAY_MS)),
      )
      .orderBy(asc(reports.createdAt))
      .all();
    if (recent.length >= REPORTS_PER_ACCOUNT_PER_DAY) {
      // The oldest report of the window leaves it first: that is when one more may be filed.
      const frees = recent[recent.length - REPORTS_PER_ACCOUNT_PER_DAY]!.createdAt + DAY_MS;
      return {
        ok: false,
        error: 'rate_limited',
        retryAfterSeconds: Math.max(1, Math.ceil((frees - input.now) / 1000)),
      };
    }

    const id = newId();
    tx.insert(reports)
      .values({
        id,
        tankId: input.tankId,
        version: input.version,
        reporterId: input.reporterId,
        reason: input.reason,
        createdAt: input.now,
      })
      .run();
    return { ok: true, id };
  });
}

/** A person as the queue shows them: the account id and the handle (null: "deleted user"). */
export interface PersonView {
  id: string;
  handle: string | null;
}

export interface InboxItem {
  tankId: string;
  name: string;
  latestVersion: number;
  publisher: PersonView;
  openReports: number;
  newestReportAt: number;
  oldestReportAt: number;
}

/**
 * The inbox: every tank on show that has open reports, the one reported most recently first. A
 * removed tank has no open report left (removing confirms them), so none is in it. `only` narrows
 * it further (the route leaves out the tanks a moderator may not handle).
 */
export function inbox(
  connection: Pick<Connection, 'db'>,
  only?: SQL,
): { total: number; items: InboxItem[] } {
  const { db } = connection;
  const where = and(isNull(reports.handledAt), isNull(tanks.removedAt), only);
  const newest = sql<number>`max(${reports.createdAt})`;
  const rows = db
    .select({
      tankId: reports.tankId,
      name: tanks.name,
      latestVersion: tanks.latestVersion,
      publisherId: users.id,
      publisherHandle: users.handle,
      openReports: sql<number>`count(*)`,
      newestReportAt: newest,
      oldestReportAt: sql<number>`min(${reports.createdAt})`,
    })
    .from(reports)
    .innerJoin(tanks, eq(tanks.id, reports.tankId))
    .innerJoin(users, eq(users.id, tanks.ownerId))
    .where(where)
    .groupBy(reports.tankId)
    .orderBy(desc(newest), asc(reports.tankId))
    .limit(INBOX_LIMIT)
    .all();
  const total =
    db
      .select({ n: sql<number>`count(distinct ${reports.tankId})` })
      .from(reports)
      .innerJoin(tanks, eq(tanks.id, reports.tankId))
      .innerJoin(users, eq(users.id, tanks.ownerId))
      .where(where)
      .get()?.n ?? 0;
  return {
    total,
    items: rows.map((row) => ({
      tankId: row.tankId,
      name: row.name,
      latestVersion: row.latestVersion,
      publisher: { id: row.publisherId, handle: row.publisherHandle },
      openReports: row.openReports,
      newestReportAt: row.newestReportAt,
      oldestReportAt: row.oldestReportAt,
    })),
  };
}

function parseStats(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/**
 * Everything about one tank for the moderator's right-hand side: the tank (removed or not), every
 * version with its code and stats, the open reports with who filed them, and how many were handled
 * before. Null for a tank that does not exist. The route decides who may see a removed tank.
 */
export function tankForModeration(connection: Pick<Connection, 'db'>, tankId: string) {
  const { db } = connection;
  const tank = db
    .select({
      id: tanks.id,
      name: tanks.name,
      latestVersion: tanks.latestVersion,
      createdAt: tanks.createdAt,
      updatedAt: tanks.updatedAt,
      removedAt: tanks.removedAt,
      removedBy: tanks.removedBy,
      publisherId: users.id,
      publisherHandle: users.handle,
    })
    .from(tanks)
    .innerJoin(users, eq(users.id, tanks.ownerId))
    .where(eq(tanks.id, tankId))
    .get();
  if (!tank) return null;

  const versions = db
    .select()
    .from(tankVersions)
    .where(eq(tankVersions.tankId, tankId))
    .orderBy(asc(tankVersions.version))
    .all();
  const open = db
    .select({
      id: reports.id,
      version: reports.version,
      reason: reports.reason,
      createdAt: reports.createdAt,
      reporterId: users.id,
      reporterHandle: users.handle,
    })
    .from(reports)
    .innerJoin(users, eq(users.id, reports.reporterId))
    .where(and(eq(reports.tankId, tankId), isNull(reports.handledAt)))
    .orderBy(desc(reports.createdAt), asc(reports.id))
    .all();
  const handled =
    db
      .select({ n: sql<number>`count(*)` })
      .from(reports)
      .where(and(eq(reports.tankId, tankId), isNotNull(reports.handledAt)))
      .get()?.n ?? 0;

  return {
    tank: {
      id: tank.id,
      name: tank.name,
      latestVersion: tank.latestVersion,
      publisher: { id: tank.publisherId, handle: tank.publisherHandle },
      createdAt: tank.createdAt,
      updatedAt: tank.updatedAt,
      removed: tank.removedAt === null ? null : { at: tank.removedAt, by: tank.removedBy },
    },
    versions: versions.map((v) => ({
      version: v.version,
      code: v.code,
      tier: v.tier,
      usableAsEnemy: v.usableAsEnemy,
      usableByPlayer: v.usableByPlayer,
      changeNote: v.changeNote,
      publishedAt: v.publishedAt,
      stats: parseStats(v.stats),
      statsVersion: v.statsVersion,
    })),
    openReports: open.map((r) => ({
      id: r.id,
      version: r.version,
      reason: r.reason,
      createdAt: r.createdAt,
      reporter: { id: r.reporterId, handle: r.reporterHandle },
    })),
    handledReports: handled,
  };
}
