import { and, desc, eq, inArray, isNotNull, isNull } from 'drizzle-orm';
import { unbanAccountIn } from './accounts';
import { writeTransaction, type Connection } from './db';
import { logAction } from './moderation-actions';
import { bans, moderationLog, reports, tanks, users } from './schema';

/**
 * What moderators and the owner do about one account, apart from banning it: the report block and
 * "dismiss all open reports of this user" (decisions 136 and 138), removing a ban that was
 * unjustified (142), and the view of one user (96, 117). Plain functions on the database, each
 * writing its log entry in the same transaction as the change; who may call them is the route's
 * business (`permissions.ts`).
 */

/** Past reports of one user shown in the view, newest first. UNCONFIRMED starting value. */
export const USER_VIEW_REPORT_LIMIT = 100;
/** Past removed tanks of one user shown in the view, newest first. UNCONFIRMED starting value. */
export const USER_VIEW_REMOVED_LIMIT = 100;

/**
 * Takes away, or gives back, the ability to file reports without a ban. False: it was in that state
 * already (no entry). The reason is optional (decision 133 asks for one on removal and ban only).
 */
export function setReportBlock(
  connection: Pick<Connection, 'db'>,
  input: { userId: string; actorId: string; blocked: boolean; reason: string | null; now: number },
): boolean {
  return writeTransaction(connection, (tx) => {
    const changed = tx
      .update(users)
      .set({ reportBlockedAt: input.blocked ? input.now : null })
      .where(
        and(
          eq(users.id, input.userId),
          input.blocked ? isNull(users.reportBlockedAt) : isNotNull(users.reportBlockedAt),
        ),
      )
      .returning({ id: users.id })
      .all();
    if (changed.length === 0) return false;
    logAction(tx, {
      actorId: input.actorId,
      action: input.blocked ? 'user_report_blocked' : 'user_report_unblocked',
      targetType: 'user',
      targetId: input.userId,
      note: input.reason,
      createdAt: input.now,
    });
    return true;
  });
}

export type DismissAllResult =
  { ok: true; dismissed: number; left: number } | { ok: false; error: 'no_open_report' };

/**
 * Closes every open report this user filed as dismissed. The tanks stay. A report on a tank the
 * caller may not handle (`allowed` says no for its publisher) is left open, so a moderator does
 * not close what they could not see; `left` counts those. One log entry for each report.
 */
export function dismissAllReportsBy(
  connection: Pick<Connection, 'db'>,
  input: {
    reporterId: string;
    actorId: string;
    now: number;
    allowed: (publisherId: string) => boolean;
  },
): DismissAllResult {
  return writeTransaction(connection, (tx) => {
    const open = tx
      .select({ id: reports.id, publisherId: tanks.ownerId })
      .from(reports)
      .innerJoin(tanks, eq(tanks.id, reports.tankId))
      .where(and(eq(reports.reporterId, input.reporterId), isNull(reports.handledAt)))
      .orderBy(reports.createdAt)
      .all();
    const mine = open.filter((r) => input.allowed(r.publisherId));
    if (mine.length === 0) return { ok: false, error: 'no_open_report' };
    tx.update(reports)
      .set({ handledBy: input.actorId, handledAt: input.now, outcome: 'dismissed' })
      .where(
        and(
          inArray(
            reports.id,
            mine.map((r) => r.id),
          ),
          isNull(reports.handledAt),
        ),
      )
      .run();
    for (const report of mine)
      logAction(tx, {
        actorId: input.actorId,
        action: 'report_dismissed',
        targetType: 'report',
        targetId: report.id,
        reportId: report.id,
        note: 'with all open reports of this user',
        createdAt: input.now,
      });
    return { ok: true, dismissed: mine.length, left: open.length - mine.length };
  });
}

export type RemoveBanResult =
  { ok: true; lifted: boolean } | { ok: false; error: 'not_found' | 'already_removed' };

/**
 * Removes a ban that was unjustified (decision 142). It leaves the profile, the views and the
 * "banned before" count; the row stays in the database, marked, and the log gets `ban_removed`.
 * A ban that is still in force is lifted by it (`lifted`).
 */
export function removeBan(
  connection: Pick<Connection, 'db'>,
  input: { banId: number; actorId: string; reason: string | null; now: number },
): RemoveBanResult {
  return writeTransaction(connection, (tx) => {
    const ban = tx.select().from(bans).where(eq(bans.id, input.banId)).get();
    if (!ban) return { ok: false, error: 'not_found' };
    if (ban.removedAt !== null) return { ok: false, error: 'already_removed' };
    const active = ban.endedAt === null;
    if (active) unbanAccountIn(tx, ban.userId, { now: input.now, by: input.actorId });
    tx.update(bans)
      .set({ removedAt: input.now, removedBy: input.actorId })
      .where(and(eq(bans.id, ban.id), isNull(bans.removedAt)))
      .run();
    logAction(tx, {
      actorId: input.actorId,
      action: 'ban_removed',
      targetType: 'user',
      targetId: ban.userId,
      note: input.reason,
      createdAt: input.now,
    });
    return { ok: true, lifted: active };
  });
}

export interface PersonView {
  id: string;
  handle: string | null;
}

export interface UserView {
  account: {
    id: string;
    /** Null for a deleted or erased account: "deleted user". */
    handle: string | null;
    deleted: boolean;
    createdAt: number;
    role: 'player' | 'moderator';
    /** Set while the account may not report (decision 136). */
    reportBlockedAt: number | null;
  };
  /** The ban in force, if any. */
  ban: { id: number; givenAt: number; givenBy: PersonView | null; reason: string | null } | null;
  /** The chips of the profile (decision 117). */
  chips: {
    removedTanks: number;
    /** Earlier bans that ended and were not removed; `lastGivenAt` is the newest one's start. */
    bannedBefore: { count: number; lastGivenAt: number; lastEndedAt: number } | null;
  };
  /** Bans that were not removed, newest first (the one in force and the earlier ones). */
  bans: {
    id: number;
    givenAt: number;
    givenBy: PersonView | null;
    reason: string | null;
    endedAt: number | null;
    endedBy: PersonView | null;
  }[];
  removedTanks: {
    entryId: number;
    tankId: string;
    name: string | null;
    removedAt: number;
    removedBy: PersonView;
    reason: string | null;
  }[];
  reports: {
    counts: { total: number; open: number; confirmed: number; dismissed: number };
    items: {
      id: string;
      tank: { id: string; name: string; publisher: PersonView };
      version: number | null;
      reason: string;
      filedAt: number;
      outcome: 'confirmed' | 'dismissed' | null;
      handledAt: number | null;
    }[];
  };
}

/**
 * Everything about one user for the moderator's view of them (decisions 96 and 117): their past
 * removed tanks, their past reports, how many tanks were removed, whether and how long ago they
 * were banned. A removed ban is in none of it. `canSeeTank` says whether the caller may see the
 * reports on a tank by its publisher (a moderator may not on the tank of the owner, of another
 * moderator or of their own, as in the inbox). Null for an account that does not exist.
 */
export function userView(
  connection: Pick<Connection, 'db'>,
  userId: string,
  canSeeTank: (publisherId: string) => boolean,
): UserView | null {
  const { db } = connection;
  const account = db.select().from(users).where(eq(users.id, userId)).get();
  if (!account) return null;

  const people = new Map<string, PersonView>();
  const load = (ids: string[]) => {
    const missing = ids.filter((id) => !people.has(id));
    if (missing.length === 0) return;
    for (const u of db.select().from(users).where(inArray(users.id, missing)).all())
      people.set(u.id, { id: u.id, handle: u.handle });
  };
  const person = (id: string): PersonView => people.get(id) ?? { id, handle: null };
  const personOrNull = (id: string | null) => (id === null ? null : person(id));

  const banRows = db
    .select()
    .from(bans)
    .where(and(eq(bans.userId, userId), isNull(bans.removedAt)))
    .orderBy(desc(bans.givenAt), desc(bans.id))
    .all();

  // A removal counts while the owner has not undone it (a restored tank was removed by mistake).
  const removals = db
    .select({
      entry: moderationLog,
      name: tanks.name,
    })
    .from(moderationLog)
    .innerJoin(tanks, eq(tanks.id, moderationLog.targetId))
    .where(
      and(
        eq(moderationLog.action, 'tank_removed'),
        eq(tanks.ownerId, userId),
        isNull(moderationLog.undoneAt),
      ),
    )
    .orderBy(desc(moderationLog.id))
    .all();

  const reportRows = db
    .select({ report: reports, tankName: tanks.name, publisherId: tanks.ownerId })
    .from(reports)
    .innerJoin(tanks, eq(tanks.id, reports.tankId))
    .where(eq(reports.reporterId, userId))
    .orderBy(desc(reports.createdAt), desc(reports.id))
    .all()
    .filter((r) => canSeeTank(r.publisherId));

  load([
    ...banRows.flatMap((b) => [b.givenBy, b.endedBy].filter((x): x is string => x !== null)),
    ...removals.map((r) => r.entry.actorId),
    ...reportRows.map((r) => r.publisherId),
  ]);

  const mapBan = (b: (typeof banRows)[number]) => ({
    id: b.id,
    givenAt: b.givenAt,
    givenBy: personOrNull(b.givenBy),
    reason: b.reason,
  });
  const inForce = banRows.find((b) => b.endedAt === null);
  const earlier = banRows.filter((b): b is typeof b & { endedAt: number } => b.endedAt !== null);
  const newestEarlier = earlier[0];

  const counts = { total: reportRows.length, open: 0, confirmed: 0, dismissed: 0 };
  for (const { report } of reportRows) {
    if (report.outcome === 'confirmed') counts.confirmed += 1;
    else if (report.outcome === 'dismissed') counts.dismissed += 1;
    else counts.open += 1;
  }

  return {
    account: {
      id: account.id,
      handle: account.handle,
      deleted: account.deletedAt !== null,
      createdAt: account.createdAt,
      role: account.role === 'moderator' ? 'moderator' : 'player',
      reportBlockedAt: account.reportBlockedAt,
    },
    ban: inForce ? mapBan(inForce) : null,
    chips: {
      removedTanks: removals.length,
      bannedBefore: newestEarlier
        ? {
            count: earlier.length,
            lastGivenAt: newestEarlier.givenAt,
            lastEndedAt: newestEarlier.endedAt,
          }
        : null,
    },
    bans: banRows.map((b) => ({
      ...mapBan(b),
      endedAt: b.endedAt,
      endedBy: personOrNull(b.endedBy),
    })),
    removedTanks: removals.slice(0, USER_VIEW_REMOVED_LIMIT).map((r) => ({
      entryId: r.entry.id,
      tankId: r.entry.targetId,
      name: r.name,
      removedAt: r.entry.createdAt,
      removedBy: person(r.entry.actorId),
      reason: r.entry.note,
    })),
    reports: {
      counts,
      items: reportRows
        .slice(0, USER_VIEW_REPORT_LIMIT)
        .map(({ report, tankName, publisherId }) => ({
          id: report.id,
          tank: { id: report.tankId, name: tankName, publisher: person(publisherId) },
          version: report.version,
          reason: report.reason,
          filedAt: report.createdAt,
          outcome: report.outcome,
          handledAt: report.handledAt,
        })),
    },
  };
}
