import { ModerationAnswerError, flag, orNull, record, text, whole } from './moderation-api';
import { readId, readPerson, readTime, type Person } from './moderation-queue';
import { REPORT_REASONS, type ReportReason } from './report-reasons';

/**
 * One user as the moderation page shows them (decisions 96, 117, 136, 138, 141, 142; the server
 * side is `userView` in `server/src/user-moderation.ts`). Pure: the answer is read into these types
 * or refused whole, and the words of the chips are made here.
 */

export interface UserBan {
  id: number;
  givenAt: number;
  givenBy: Person | null;
  /** The written reason; null for a ban that came with the kept hash (decision 75). */
  reason: string | null;
}

export interface UserBanRow extends UserBan {
  /** Null while the ban is in force. */
  endedAt: number | null;
  endedBy: Person | null;
}

export interface RemovedTank {
  entryId: number;
  tankId: string;
  /** Null when the tank is gone for good. */
  name: string | null;
  removedAt: number;
  removedBy: Person;
  reason: string | null;
}

export type ReportOutcome = 'confirmed' | 'dismissed' | null;

export interface PastReport {
  id: string;
  tank: { id: string; name: string; publisher: Person };
  version: number | null;
  reason: ReportReason;
  filedAt: number;
  outcome: ReportOutcome;
  handledAt: number | null;
}

export interface UserView {
  account: {
    id: string;
    /** Null for a deleted or erased account. */
    handle: string | null;
    deleted: boolean;
    createdAt: number;
    role: 'player' | 'moderator';
    /** Set while the account may not report (decision 136). */
    reportBlockedAt: number | null;
  };
  /** The ban in force, if any. */
  ban: UserBan | null;
  chips: {
    removedTanks: number;
    /** Earlier bans that ended and were not removed (a removed ban is not counted, decision 142). */
    bannedBefore: { count: number; lastGivenAt: number; lastEndedAt: number } | null;
  };
  /** Bans that were not removed, newest first. */
  bans: UserBanRow[];
  removedTanks: RemovedTank[];
  reports: {
    counts: { total: number; open: number; confirmed: number; dismissed: number };
    items: PastReport[];
  };
}

const MAX_ROWS = 10_000;

function list(value: unknown, what: string): unknown[] {
  if (!Array.isArray(value) || value.length > MAX_ROWS)
    throw new ModerationAnswerError(`${what} is not a list of a usable length`);
  return value;
}

const readBanFields = (raw: unknown): UserBan => {
  const o = record(raw, 'a ban');
  return {
    id: whole(o.id, 'a ban id', 1),
    givenAt: readTime(o.givenAt, 'a time'),
    givenBy: orNull(o.givenBy, (p) => readPerson(p, 'the one who banned')),
    reason: orNull(o.reason, (r) => text(r, 'a reason', 2000)),
  };
};

function readOutcome(value: unknown): ReportOutcome {
  if (value === null) return null;
  if (value === 'confirmed' || value === 'dismissed') return value;
  throw new ModerationAnswerError('a report outcome is not known');
}

export function readUserView(value: unknown): UserView {
  const o = record(value, 'the user');
  const a = record(o.account, 'the account');
  const chips = record(o.chips, 'the chips');
  const counts = record(record(o.reports, 'the reports').counts, 'the report counts');
  const before = orNull(chips.bannedBefore, (b) => {
    const r = record(b, 'the earlier bans');
    return {
      count: whole(r.count, 'a count', 1),
      lastGivenAt: readTime(r.lastGivenAt, 'a time'),
      lastEndedAt: readTime(r.lastEndedAt, 'a time'),
    };
  });
  if (a.role !== 'player' && a.role !== 'moderator')
    throw new ModerationAnswerError('the role is not known');
  return {
    account: {
      id: readId(a.id, 'the account id'),
      handle: orNull(a.handle, (h) => text(h, 'a handle', 1000)),
      deleted: flag(a.deleted, 'the deleted mark'),
      createdAt: readTime(a.createdAt, 'a time'),
      role: a.role,
      reportBlockedAt: orNull(a.reportBlockedAt, (t) => readTime(t, 'a time')),
    },
    ban: orNull(o.ban, readBanFields),
    chips: { removedTanks: whole(chips.removedTanks, 'a count'), bannedBefore: before },
    bans: list(o.bans, 'the bans').map((raw): UserBanRow => {
      const b = record(raw, 'a ban');
      return {
        ...readBanFields(b),
        endedAt: orNull(b.endedAt, (t) => readTime(t, 'a time')),
        endedBy: orNull(b.endedBy, (p) => readPerson(p, 'the one who lifted the ban')),
      };
    }),
    removedTanks: list(o.removedTanks, 'the removed tanks').map((raw): RemovedTank => {
      const r = record(raw, 'a removed tank');
      return {
        entryId: whole(r.entryId, 'an entry id', 1),
        tankId: readId(r.tankId, 'a tank id'),
        name: orNull(r.name, (n) => text(n, 'a tank name', 1000)),
        removedAt: readTime(r.removedAt, 'a time'),
        removedBy: readPerson(r.removedBy, 'the one who removed it'),
        reason: orNull(r.reason, (n) => text(n, 'a reason', 2000)),
      };
    }),
    reports: {
      counts: {
        total: whole(counts.total, 'a count'),
        open: whole(counts.open, 'a count'),
        confirmed: whole(counts.confirmed, 'a count'),
        dismissed: whole(counts.dismissed, 'a count'),
      },
      items: list(record(o.reports, 'the reports').items, 'the past reports').map(
        (raw): PastReport => {
          const r = record(raw, 'a report');
          const tank = record(r.tank, 'the reported tank');
          if (!(REPORT_REASONS as readonly string[]).includes(r.reason as string))
            throw new ModerationAnswerError('a report reason is not one of the four');
          return {
            id: text(r.id, 'a report id', 100),
            tank: {
              id: readId(tank.id, 'a tank id'),
              name: text(tank.name, 'a tank name', 1000),
              publisher: readPerson(tank.publisher, 'the publisher'),
            },
            version: orNull(r.version, (v) => whole(v, 'a version', 1)),
            reason: r.reason as ReportReason,
            filedAt: readTime(r.filedAt, 'a time'),
            outcome: readOutcome(r.outcome),
            handledAt: orNull(r.handledAt, (t) => readTime(t, 'a time')),
          };
        },
      ),
    },
  };
}

// ---- The chips (decision 117) ------------------------------------------------------------------

const DAY = 86_400_000;

/** "today", "3 days ago", "5 weeks ago", "8 months ago", "2 years ago": how long ago, roughly. */
export function longAgo(now: number, at: number): string {
  const days = Math.max(0, Math.floor((now - at) / DAY));
  if (days < 1) return 'today';
  if (days < 14) return days === 1 ? 'yesterday' : `${days} days ago`;
  if (days < 60) return `${Math.floor(days / 7)} weeks ago`;
  if (days < 730) return `${Math.floor(days / 30)} months ago`;
  return `${Math.floor(days / 365)} years ago`;
}

/** What a chip says, and how loud: `warn` (gold) and `danger` (red) only when there is something. */
export interface Chip {
  key: 'removed' | 'banned' | 'earlier';
  text: string;
  tone: 'quiet' | 'warn' | 'danger';
}

/**
 * The chips on a user: how many of their tanks were removed in the past, and whether and how long
 * ago they were banned. Quiet when there is nothing ("0 tanks removed", "Never banned").
 */
export function userChips(view: UserView, now: number): Chip[] {
  const n = view.chips.removedTanks;
  const chips: Chip[] = [
    {
      key: 'removed',
      text: `${n} ${n === 1 ? 'tank' : 'tanks'} removed`,
      tone: n > 0 ? 'warn' : 'quiet',
    },
  ];
  const before = view.chips.bannedBefore;
  if (view.ban) chips.push({ key: 'banned', text: 'Banned now', tone: 'danger' });
  if (before)
    chips.push({
      key: 'earlier',
      text: `${view.ban ? 'Banned before' : 'Banned'} ${longAgo(now, before.lastGivenAt)}${
        before.count > 1 ? ` · ${before.count} times` : ''
      }`,
      tone: 'danger',
    });
  else if (!view.ban) chips.push({ key: 'earlier', text: 'Never banned', tone: 'quiet' });
  return chips;
}

/** What dismissing all the open reports of one user did. */
export interface Dismissed {
  dismissed: number;
  /** Open reports on tanks the moderator may not handle; they stay open. */
  left: number;
}

export function readDismissed(value: unknown): Dismissed {
  const o = record(value, 'the answer');
  if (o.ok !== true) throw new ModerationAnswerError('the answer is not ok');
  return { dismissed: whole(o.dismissed, 'a count'), left: whole(o.left, 'a count') };
}

/** The line shown once the open reports of a user were dismissed. */
export function dismissedNote(name: string, done: Dismissed): string {
  const reports = done.dismissed === 1 ? '1 open report' : `${done.dismissed} open reports`;
  const rest =
    done.left > 0
      ? ` ${done.left} more ${done.left === 1 ? 'is' : 'are'} on tanks you may not handle.`
      : '';
  return `Dismissed ${reports} of ${name}.${rest}`;
}

export const OUTCOME_LABEL: Record<'open' | 'confirmed' | 'dismissed', string> = {
  open: 'Open',
  confirmed: 'Confirmed',
  dismissed: 'Dismissed',
};

export const outcomeOf = (
  report: Pick<PastReport, 'outcome'>,
): 'open' | 'confirmed' | 'dismissed' => report.outcome ?? 'open';
