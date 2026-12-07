import { and, desc, eq, isNotNull, isNull, lt } from 'drizzle-orm';
import { banAccountIn, eraseAccountIn, unbanAccountIn } from './accounts';
import type { SecretKeys } from './crypto';
import { writeTransaction, type Connection, type Db } from './db';
import { logAction } from './moderation-actions';
import { bans, moderationLog, reports, tanks, users } from './schema';

/**
 * What only the owner does (docs/backend-security.md, section 4): appoint and remove moderators,
 * restore one removed tank, undo what one moderator did in a period. Plain functions on the
 * database, each writing its log entry in the same transaction as the change; who may call them
 * is the route's business (`permissions.ts`).
 */

type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];

export type AppointResult =
  | { ok: true }
  | { ok: false; error: 'not_found' | 'unavailable' | 'already_moderator' | 'not_moderator' };

/**
 * Makes an account a moderator. It must be a live account that is not banned: a deleted account
 * has no login and a banned one has no powers anyway (UNCONFIRMED reading: refused, so a ban is
 * not hidden behind a role).
 */
export function appointModerator(
  connection: Pick<Connection, 'db'>,
  input: { userId: string; actorId: string; now: number },
): AppointResult {
  return writeTransaction(connection, (tx) => {
    const account = tx.select().from(users).where(eq(users.id, input.userId)).get();
    if (!account) return { ok: false, error: 'not_found' };
    if (account.deletedAt !== null || account.bannedAt !== null)
      return { ok: false, error: 'unavailable' };
    if (account.role === 'moderator') return { ok: false, error: 'already_moderator' };
    tx.update(users).set({ role: 'moderator' }).where(eq(users.id, account.id)).run();
    logAction(tx, {
      actorId: input.actorId,
      action: 'moderator_appointed',
      targetType: 'user',
      targetId: account.id,
      createdAt: input.now,
    });
    return { ok: true };
  });
}

/** Takes the moderator role away. The role is read from the database on every request, so it ends at once. */
export function removeModerator(
  connection: Pick<Connection, 'db'>,
  input: { userId: string; actorId: string; now: number },
): AppointResult {
  return writeTransaction(connection, (tx) => {
    const account = tx.select().from(users).where(eq(users.id, input.userId)).get();
    if (!account) return { ok: false, error: 'not_found' };
    if (account.role !== 'moderator') return { ok: false, error: 'not_moderator' };
    tx.update(users).set({ role: 'player' }).where(eq(users.id, account.id)).run();
    logAction(tx, {
      actorId: input.actorId,
      action: 'moderator_removed',
      targetType: 'user',
      targetId: account.id,
      createdAt: input.now,
    });
    return { ok: true };
  });
}

/** The moderators, oldest appointment first, with when the owner appointed them. */
export function listModerators(connection: Pick<Connection, 'db'>) {
  const { db } = connection;
  const rows = db.select().from(users).where(eq(users.role, 'moderator')).all();
  return rows
    .map((u) => {
      const appointed = db
        .select({ at: moderationLog.createdAt })
        .from(moderationLog)
        .where(
          and(
            eq(moderationLog.action, 'moderator_appointed'),
            eq(moderationLog.targetId, u.id),
            isNull(moderationLog.undoneAt),
          ),
        )
        .orderBy(desc(moderationLog.id))
        .get();
      return { id: u.id, handle: u.handle, appointedAt: appointed?.at ?? null };
    })
    .sort((a, b) => (a.appointedAt ?? 0) - (b.appointedAt ?? 0) || a.id.localeCompare(b.id));
}

/**
 * The internal id of the account that has this Discord id (decision 152), so the owner can open it
 * and erase it when a person asks through Discord. A live account has the id in `discord_id`; a
 * soft-deleted one keeps it in `kept_discord_id` until it is erased. An erased account kept nothing
 * to match (only a keyed hash, for a banned one, and no key is held to search by it here), so it is
 * not found, which is by design: there is nothing left to erase. Not logged: it changes nothing.
 */
export function findAccountIdByDiscordId(
  connection: Pick<Connection, 'db'>,
  discordId: string,
): string | null {
  const { db } = connection;
  const found =
    db.select({ id: users.id }).from(users).where(eq(users.discordId, discordId)).get() ??
    db
      .select({ id: users.id })
      .from(users)
      .where(and(eq(users.keptDiscordId, discordId), isNull(users.erasedAt)))
      .get();
  return found?.id ?? null;
}

/**
 * Erases an account on the person's request (decisions 74 and 82), as `eraseAccount` does, and
 * writes `account_erased` in the same transaction. False: it was erased already (no entry). The
 * private library goes with the account: it has no table yet, and the step that adds it adds its
 * delete to `eraseAccountIn`.
 */
export function eraseWithLog(
  connection: Pick<Connection, 'db'>,
  keys: SecretKeys,
  input: { userId: string; actorId: string; reason: string | null; now: number },
): boolean {
  return writeTransaction(connection, (tx) => {
    if (!eraseAccountIn(tx, keys, input.userId, input.now)) return false;
    logAction(tx, {
      actorId: input.actorId,
      action: 'account_erased',
      targetType: 'user',
      targetId: input.userId,
      note: input.reason,
      createdAt: input.now,
    });
    return true;
  });
}

export type RestoreResult = { ok: true } | { ok: false; error: 'not_found' | 'not_removed' };

/** Marks a log entry as undone by the owner. Only the one mark is ever put on an entry. */
function markUndone(tx: Pick<Db, 'update'>, entryId: number, by: string, now: number): void {
  tx.update(moderationLog)
    .set({ undoneAt: now, undoneBy: by })
    .where(and(eq(moderationLog.id, entryId), isNull(moderationLog.undoneAt)))
    .run();
}

/**
 * Restores one removed tank. Its reports stay as they were handled. The removal entry in the log
 * gets the undone mark, and a `tank_restored` entry says who did it.
 */
export function restoreTank(
  connection: Pick<Connection, 'db'>,
  input: { tankId: string; actorId: string; now: number },
): RestoreResult {
  return writeTransaction(connection, (tx) => {
    const tank = tx.select().from(tanks).where(eq(tanks.id, input.tankId)).get();
    if (!tank) return { ok: false, error: 'not_found' };
    if (tank.removedAt === null) return { ok: false, error: 'not_removed' };
    tx.update(tanks).set({ removedAt: null, removedBy: null }).where(eq(tanks.id, tank.id)).run();
    const removal = tx
      .select({ id: moderationLog.id })
      .from(moderationLog)
      .where(
        and(
          eq(moderationLog.action, 'tank_removed'),
          eq(moderationLog.targetId, tank.id),
          isNull(moderationLog.undoneAt),
        ),
      )
      .orderBy(desc(moderationLog.id))
      .get();
    if (removal) markUndone(tx, removal.id, input.actorId, input.now);
    logAction(tx, {
      actorId: input.actorId,
      action: 'tank_restored',
      targetType: 'tank',
      targetId: tank.id,
      createdAt: input.now,
    });
    return { ok: true };
  });
}

export type UndoPeriodResult =
  | {
      ok: true;
      /** Entries put back: marked undone. */
      undone: number;
      /** Of those, the tanks that came back, so the caller can purge them. */
      restoredTanks: string[];
    }
  | { ok: false; error: 'not_found' };

/**
 * Undoes what one moderator did between two times (both included), newest entry first so a ban
 * and its later lifting cancel out in the right order:
 * - a removal puts the tank back (if it is still removed by that moderator);
 * - a confirmed or dismissed report is open again (if it still stands as that moderator left it);
 * - a ban is lifted, and a lifted ban is put back.
 * Each entry gets the undone mark, one `period_undone` entry says who undid what, and nothing is
 * erased. UNCONFIRMED reading: "everything one moderator did" means these five kinds; the owner's
 * own actions and appointing moderators are not undone this way. A period with nothing in it
 * changes nothing and writes no entry.
 */
export function undoPeriod(
  connection: Pick<Connection, 'db'>,
  input: { moderatorId: string; actorId: string; from: number; to: number; now: number },
): UndoPeriodResult {
  return writeTransaction(connection, (tx) => {
    const moderator = tx.select().from(users).where(eq(users.id, input.moderatorId)).get();
    if (!moderator) return { ok: false, error: 'not_found' };
    const entries = tx
      .select()
      .from(moderationLog)
      .where(and(eq(moderationLog.actorId, input.moderatorId), isNull(moderationLog.undoneAt)))
      .orderBy(desc(moderationLog.id))
      .all()
      .filter(
        (e) =>
          e.createdAt >= input.from &&
          e.createdAt <= input.to &&
          UNDOABLE.includes(e.action as (typeof UNDOABLE)[number]),
      );
    const restoredTanks: string[] = [];
    // Only an entry whose effect is still there gets put back and marked: one that no longer
    // stands (a later action of someone else replaced it) is left as it is.
    let undone = 0;
    for (const entry of entries) {
      if (!undoEntry(tx, entry, input, restoredTanks)) continue;
      markUndone(tx, entry.id, input.actorId, input.now);
      undone += 1;
    }
    if (undone > 0)
      logAction(tx, {
        actorId: input.actorId,
        action: 'period_undone',
        targetType: 'user',
        targetId: input.moderatorId,
        note: `${new Date(input.from).toISOString()} to ${new Date(input.to).toISOString()}: ${undone} undone`,
        createdAt: input.now,
      });
    return { ok: true, undone, restoredTanks };
  });
}

/** The kinds of entry that a period undo puts back. */
const UNDOABLE = [
  'tank_removed',
  'report_confirmed',
  'report_dismissed',
  'user_banned',
  'user_unbanned',
] as const;

function undoEntry(
  tx: Tx,
  entry: typeof moderationLog.$inferSelect,
  input: { moderatorId: string; actorId: string; now: number },
  restoredTanks: string[],
): boolean {
  switch (entry.action) {
    case 'tank_removed': {
      const changed = tx
        .update(tanks)
        .set({ removedAt: null, removedBy: null })
        .where(and(eq(tanks.id, entry.targetId), eq(tanks.removedBy, input.moderatorId)))
        .returning({ id: tanks.id })
        .all();
      if (changed.length > 0) restoredTanks.push(entry.targetId);
      return changed.length > 0;
    }
    case 'report_confirmed':
    case 'report_dismissed': {
      if (entry.reportId === null) return false;
      // Not while the tank stays removed by someone else: an open report on a removed tank has no
      // way to be handled.
      const report = tx.select().from(reports).where(eq(reports.id, entry.reportId)).get();
      const tank = report
        ? tx.select().from(tanks).where(eq(tanks.id, report.tankId)).get()
        : undefined;
      if (tank && tank.removedAt !== null && tank.removedBy !== input.moderatorId) return false;
      return (
        tx
          .update(reports)
          .set({ handledBy: null, handledAt: null, outcome: null })
          .where(
            and(
              eq(reports.id, entry.reportId),
              eq(reports.handledBy, input.moderatorId),
              eq(reports.outcome, entry.action === 'report_confirmed' ? 'confirmed' : 'dismissed'),
            ),
          )
          .returning({ id: reports.id })
          .all().length > 0
      );
    }
    case 'user_banned': {
      // Only the ban this entry made: the account is still banned from the very time it was
      // given. A later unban and a new ban by someone else is not this moderator's ban.
      const account = tx.select().from(users).where(eq(users.id, entry.targetId)).get();
      if (!account || account.bannedAt !== entry.createdAt) return false;
      return unbanAccountIn(tx, entry.targetId, { now: input.now, by: input.actorId });
    }
    case 'user_unbanned': {
      // Put back only on an account that is not banned now and holds no role that a ban would
      // sit beside (UNCONFIRMED). Not on an erased account: its kept hash was cleared by the
      // unban and is not kept anywhere else (decision 143 leaves the hash alone), so the ban would
      // not hold.
      const account = tx.select().from(users).where(eq(users.id, entry.targetId)).get();
      if (!account || account.bannedAt !== null || account.role !== 'player') return false;
      if (account.erasedAt !== null) return false;
      // The ban comes back with the time of the one that was lifted, so that ban's own entry
      // can still be recognised.
      const lifted = tx
        .select({
          at: moderationLog.createdAt,
          by: moderationLog.actorId,
          note: moderationLog.note,
        })
        .from(moderationLog)
        .where(
          and(
            eq(moderationLog.action, 'user_banned'),
            eq(moderationLog.targetId, entry.targetId),
            lt(moderationLog.id, entry.id),
          ),
        )
        .orderBy(desc(moderationLog.id))
        .get();
      // Not a ban the owner removed as unjustified (decision 142): that one stays gone.
      if (lifted) {
        const removed = tx
          .select({ id: bans.id })
          .from(bans)
          .where(
            and(
              eq(bans.userId, entry.targetId),
              eq(bans.givenAt, lifted.at),
              isNotNull(bans.removedAt),
            ),
          )
          .get();
        if (removed) return false;
      }
      return banAccountIn(tx, entry.targetId, lifted?.at ?? input.now, {
        by: lifted?.by ?? null,
        reason: lifted?.note ?? null,
      });
    }
  }
  return false;
}
