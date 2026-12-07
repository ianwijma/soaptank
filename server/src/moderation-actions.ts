import { and, eq, isNull } from 'drizzle-orm';
import { banAccountIn, unbanAccountIn } from './accounts';
import { writeTransaction, type Connection, type Db } from './db';
import { moderationLog, reports, tanks } from './schema';

/**
 * What a moderator or the owner does, as plain functions on the database. Each one changes the data
 * and writes its entry in the moderation log in one transaction (plan: "Every moderator action is
 * logged with who did it and when"), so there is never a change without its entry. Who may call them
 * is the route's business (`permissions.ts`); these only check that the thing to do is there to do.
 */

type LogEntry = typeof moderationLog.$inferInsert;

/** Writes one entry of the moderation log. */
export function logAction(db: Pick<Db, 'insert'>, entry: LogEntry): void {
  db.insert(moderationLog).values(entry).run();
}

/** The longest written reason of a removal or a ban. UNCONFIRMED starting value. */
export const MAX_REASON_LENGTH = 500;

/**
 * Control characters, except a line break and a tab, and the invisible, direction-changing and
 * line-separating ones (the Unicode formatting and separator categories) that could make a log
 * line read other than it is.
 */
const NOT_PLAIN_TEXT = /[^\P{Cc}\n\t]|[\p{Cf}\p{Zl}\p{Zp}]/u;

/**
 * A written reason (decision 133), as the text to keep, or null when it is missing, too long or is
 * not plain text. Surrounding space is cut; a line break is allowed.
 */
export function readWrittenReason(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const text = value.trim();
  if (text.length === 0 || text.length > MAX_REASON_LENGTH) return null;
  if (NOT_PLAIN_TEXT.test(text)) return null;
  return text;
}

export type TankActionResult =
  | { ok: true; reports: number }
  | { ok: false; error: 'not_found' | 'already_removed' | 'no_open_report' };

const openReportsOf = (tankId: string) =>
  and(eq(reports.tankId, tankId), isNull(reports.handledAt));

/**
 * Confirms every open report of a tank and removes the tank (decision 133: the reason is the
 * moderator's own words). A tank is removed only after a report is confirmed (plan), so a tank with
 * no open report is refused. Log: one `tank_removed` with the reason, and one `report_confirmed`
 * for each report it closed.
 */
export function removeTank(
  connection: Pick<Connection, 'db'>,
  input: { tankId: string; actorId: string; reason: string; now: number },
): TankActionResult {
  return writeTransaction(connection, (tx) => {
    const tank = tx.select().from(tanks).where(eq(tanks.id, input.tankId)).get();
    if (!tank) return { ok: false, error: 'not_found' };
    if (tank.removedAt !== null) return { ok: false, error: 'already_removed' };
    const open = tx
      .select()
      .from(reports)
      .where(openReportsOf(tank.id))
      .orderBy(reports.createdAt)
      .all();
    if (open.length === 0) return { ok: false, error: 'no_open_report' };

    tx.update(tanks)
      .set({ removedAt: input.now, removedBy: input.actorId })
      .where(eq(tanks.id, tank.id))
      .run();
    tx.update(reports)
      .set({ handledBy: input.actorId, handledAt: input.now, outcome: 'confirmed' })
      .where(openReportsOf(tank.id))
      .run();
    logAction(tx, {
      actorId: input.actorId,
      action: 'tank_removed',
      targetType: 'tank',
      targetId: tank.id,
      note: input.reason,
      createdAt: input.now,
    });
    for (const report of open)
      logAction(tx, {
        actorId: input.actorId,
        action: 'report_confirmed',
        targetType: 'report',
        targetId: report.id,
        reportId: report.id,
        createdAt: input.now,
      });
    return { ok: true, reports: open.length };
  });
}

/** Closes every open report of a tank as dismissed; the tank stays. One log entry for each report. */
export function dismissReportsOf(
  connection: Pick<Connection, 'db'>,
  input: { tankId: string; actorId: string; now: number },
): TankActionResult {
  return writeTransaction(connection, (tx) => {
    const tank = tx.select().from(tanks).where(eq(tanks.id, input.tankId)).get();
    if (!tank) return { ok: false, error: 'not_found' };
    const open = tx
      .select()
      .from(reports)
      .where(openReportsOf(tank.id))
      .orderBy(reports.createdAt)
      .all();
    if (open.length === 0) return { ok: false, error: 'no_open_report' };
    tx.update(reports)
      .set({ handledBy: input.actorId, handledAt: input.now, outcome: 'dismissed' })
      .where(openReportsOf(tank.id))
      .run();
    for (const report of open)
      logAction(tx, {
        actorId: input.actorId,
        action: 'report_dismissed',
        targetType: 'report',
        targetId: report.id,
        reportId: report.id,
        createdAt: input.now,
      });
    return { ok: true, reports: open.length };
  });
}

/** Bans an account with the moderator's written reason. False: it was banned already (no entry). */
export function banWithLog(
  connection: Pick<Connection, 'db'>,
  input: { userId: string; actorId: string; reason: string; now: number },
): boolean {
  return writeTransaction(connection, (tx) => {
    if (!banAccountIn(tx, input.userId, input.now, { by: input.actorId, reason: input.reason }))
      return false;
    logAction(tx, {
      actorId: input.actorId,
      action: 'user_banned',
      targetType: 'user',
      targetId: input.userId,
      note: input.reason,
      createdAt: input.now,
    });
    return true;
  });
}

/** Lifts a ban. False: there was none to lift (no entry). The reason is optional. */
export function unbanWithLog(
  connection: Pick<Connection, 'db'>,
  input: { userId: string; actorId: string; reason: string | null; now: number },
): boolean {
  return writeTransaction(connection, (tx) => {
    if (!unbanAccountIn(tx, input.userId, { now: input.now, by: input.actorId })) return false;
    logAction(tx, {
      actorId: input.actorId,
      action: 'user_unbanned',
      targetType: 'user',
      targetId: input.userId,
      note: input.reason,
      createdAt: input.now,
    });
    return true;
  });
}
