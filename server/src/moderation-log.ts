import { and, desc, eq, inArray, lt, or, sql, type SQL } from 'drizzle-orm';
import type { Connection } from './db';
import { moderationLog, reports, tanks, users } from './schema';

/**
 * Reading the moderation log (decision 135: the log shows everything, newest first). The log
 * itself is written by the actions (`moderation-actions.ts`, `owner-actions.ts`); this only reads.
 * Names are looked up when the page is read, so a handle that changed or was released shows as it
 * is now (`null` for a deleted account: "deleted user"), and the entry itself keeps internal ids.
 */

/** Entries on one page: the largest a request may ask for, and what it gets by default. UNCONFIRMED. */
export const LOG_PAGE_MAX = 100;
export const LOG_PAGE_DEFAULT = 50;

export interface LogQuery {
  /** Entries about this tank: removals, restores, and what was done to its reports. */
  tank?: string;
  /** Entries about this publisher: the account itself, their tanks and the reports on them. */
  publisher?: string;
  /** Only what this account did. */
  actor?: string;
  /** Entries older than this one (the id of the last entry of the page before). */
  before?: number;
  limit?: number;
}

export interface Person {
  id: string;
  handle: string | null;
}

export interface LogItem {
  id: number;
  at: number;
  action: string;
  actor: Person;
  target: { type: string; id: string };
  /** The tank the entry is about, when it is about a tank or one of its reports. */
  tank: { id: string; name: string; version: number | null; publisher: Person } | null;
  /** The account the entry is about, when it is about an account. */
  user: Person | null;
  note: string | null;
  /** Set once the owner has undone it. */
  undone: { at: number; by: Person } | null;
}

export function readLog(
  connection: Pick<Connection, 'db'>,
  query: LogQuery = {},
): { items: LogItem[]; nextBefore: number | null } {
  const { db } = connection;
  const limit = Math.min(Math.max(query.limit ?? LOG_PAGE_DEFAULT, 1), LOG_PAGE_MAX);

  const about: (SQL | undefined)[] = [];
  if (query.tank !== undefined) {
    about.push(
      and(eq(moderationLog.targetType, 'tank'), eq(moderationLog.targetId, query.tank)),
      inArray(
        moderationLog.reportId,
        sql`(select ${reports.id} from ${reports} where ${reports.tankId} = ${query.tank})`,
      ),
    );
  }
  if (query.publisher !== undefined) {
    const owned = sql`(select ${tanks.id} from ${tanks} where ${tanks.ownerId} = ${query.publisher})`;
    about.push(
      and(eq(moderationLog.targetType, 'user'), eq(moderationLog.targetId, query.publisher)),
      and(eq(moderationLog.targetType, 'tank'), inArray(moderationLog.targetId, owned)),
      inArray(
        moderationLog.reportId,
        sql`(select ${reports.id} from ${reports} where ${reports.tankId} in ${owned})`,
      ),
    );
  }
  const where = and(
    about.length > 0 ? or(...about) : undefined,
    query.actor === undefined ? undefined : eq(moderationLog.actorId, query.actor),
    query.before === undefined ? undefined : lt(moderationLog.id, query.before),
  );

  const rows = db
    .select()
    .from(moderationLog)
    .where(where)
    .orderBy(desc(moderationLog.id))
    .limit(limit + 1)
    .all();
  const page = rows.slice(0, limit);

  // The names, looked up for the page together.
  const reportIds = page.flatMap((e) => (e.reportId === null ? [] : [e.reportId]));
  const reportRows =
    reportIds.length === 0
      ? []
      : db.select().from(reports).where(inArray(reports.id, reportIds)).all();
  const reportById = new Map(reportRows.map((r) => [r.id, r]));
  const tankIds = new Set<string>();
  for (const e of page) {
    if (e.targetType === 'tank') tankIds.add(e.targetId);
    const report = e.reportId === null ? undefined : reportById.get(e.reportId);
    if (report) tankIds.add(report.tankId);
  }
  const tankRows =
    tankIds.size === 0
      ? []
      : db
          .select()
          .from(tanks)
          .where(inArray(tanks.id, [...tankIds]))
          .all();
  const tankById = new Map(tankRows.map((t) => [t.id, t]));

  const userIds = new Set<string>();
  for (const e of page) {
    userIds.add(e.actorId);
    if (e.undoneBy !== null) userIds.add(e.undoneBy);
    if (e.targetType === 'user') userIds.add(e.targetId);
  }
  for (const t of tankRows) userIds.add(t.ownerId);
  const userRows =
    userIds.size === 0
      ? []
      : db
          .select()
          .from(users)
          .where(inArray(users.id, [...userIds]))
          .all();
  const person = (id: string): Person => ({
    id,
    handle: userRows.find((u) => u.id === id)?.handle ?? null,
  });

  const items = page.map((e): LogItem => {
    const report = e.reportId === null ? undefined : reportById.get(e.reportId);
    const tank = tankById.get(e.targetType === 'tank' ? e.targetId : (report?.tankId ?? ''));
    return {
      id: e.id,
      at: e.createdAt,
      action: e.action,
      actor: person(e.actorId),
      target: { type: e.targetType, id: e.targetId },
      tank: tank
        ? {
            id: tank.id,
            name: tank.name,
            version: report?.version ?? null,
            publisher: person(tank.ownerId),
          }
        : null,
      user: e.targetType === 'user' ? person(e.targetId) : null,
      note: e.note,
      undone:
        e.undoneAt === null || e.undoneBy === null
          ? null
          : { at: e.undoneAt, by: person(e.undoneBy) },
    };
  });
  return {
    items,
    nextBefore: rows.length > limit ? (page[page.length - 1]?.id ?? null) : null,
  };
}
