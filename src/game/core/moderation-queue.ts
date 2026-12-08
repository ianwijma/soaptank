import { ModerationAnswerError, flag, orNull, record, text, whole } from './moderation-api';
import { REPORT_REASONS, REPORT_REASON_LABELS, type ReportReason } from './report-reasons';
import { DELETED_USER } from './workshop-card';

/**
 * The report queue as the moderation page reads it (plan, workstream G, "Moderation and removal";
 * decisions 96, 131, 133, 135; the server side is `server/src/reports.ts`, `moderation-log.ts` and
 * `routes/moderation*.ts`). Pure: answers are read into these types or refused whole, and the
 * words of the page's lists are made here.
 */

/** A person as the queue shows them: the account id and the handle (null: "deleted user"). */
export interface Person {
  id: string;
  handle: string | null;
}

/** What a person is called on the page. */
export const personName = (person: Pick<Person, 'handle'>): string => person.handle ?? DELETED_USER;

const ID = /^[A-Za-z0-9_-]{1,64}$/;
export const readId = (value: unknown, what: string): string => {
  if (typeof value !== 'string' || !ID.test(value))
    throw new ModerationAnswerError(`${what} is not an id`);
  return value;
};
export const readTime = (value: unknown, what: string): number => whole(value, what);

export function readPerson(value: unknown, what: string): Person {
  const o = record(value, what);
  return {
    id: readId(o.id, `${what}'s id`),
    handle: orNull(o.handle, (h) => text(h, 'a handle', 1000)),
  };
}

// ---- The inbox ---------------------------------------------------------------------------------

export interface InboxItem {
  tankId: string;
  name: string;
  latestVersion: number;
  publisher: Person;
  openReports: number;
  newestReportAt: number;
  oldestReportAt: number;
}

export interface Inbox {
  /** How many tanks have open reports (the inbox shows at most 100 of them). */
  total: number;
  items: InboxItem[];
}

const MAX_ITEMS = 1000;

export function readInbox(value: unknown): Inbox {
  const o = record(value, 'the inbox');
  if (!Array.isArray(o.items) || o.items.length > MAX_ITEMS)
    throw new ModerationAnswerError('the inbox is not a list of a usable length');
  return {
    total: whole(o.total, 'the inbox total'),
    items: o.items.map((raw): InboxItem => {
      const i = record(raw, 'an inbox item');
      return {
        tankId: readId(i.tankId, 'a tank id'),
        name: text(i.name, 'a tank name', 1000),
        latestVersion: whole(i.latestVersion, 'a version', 1),
        publisher: readPerson(i.publisher, 'the publisher'),
        openReports: whole(i.openReports, 'a report count', 1),
        newestReportAt: readTime(i.newestReportAt, 'a time'),
        oldestReportAt: readTime(i.oldestReportAt, 'a time'),
      };
    }),
  };
}

// ---- One tank ----------------------------------------------------------------------------------

export interface QueueVersion {
  version: number;
  code: string;
  tier: number;
  usableAsEnemy: boolean;
  usableByPlayer: boolean;
  changeNote: string | null;
  publishedAt: number;
}

export interface OpenReport {
  id: string;
  /** The version the report names; null: the tank as a whole. */
  version: number | null;
  reason: ReportReason;
  createdAt: number;
  reporter: Person;
}

export interface TankView {
  tank: {
    id: string;
    name: string;
    latestVersion: number;
    publisher: Person;
    createdAt: number;
    updatedAt: number;
    /** Set when the tank was removed (the owner alone sees such a tank). */
    removed: { at: number; by: string | null } | null;
  };
  versions: QueueVersion[];
  openReports: OpenReport[];
  /** How many reports on this tank were handled before. */
  handledReports: number;
}

const MAX_CODE = 100_000;
const MAX_VERSIONS = 10_000;
const MAX_REPORTS = 100_000;

function readReason(value: unknown): ReportReason {
  if (!(REPORT_REASONS as readonly string[]).includes(value as string))
    throw new ModerationAnswerError('a report reason is not one of the four');
  return value as ReportReason;
}

export function readTankView(value: unknown): TankView {
  const o = record(value, 'the tank');
  const t = record(o.tank, 'the tank');
  if (!Array.isArray(o.versions) || o.versions.length > MAX_VERSIONS)
    throw new ModerationAnswerError('the versions are not a list of a usable length');
  if (!Array.isArray(o.openReports) || o.openReports.length > MAX_REPORTS)
    throw new ModerationAnswerError('the reports are not a list of a usable length');
  return {
    tank: {
      id: readId(t.id, 'a tank id'),
      name: text(t.name, 'a tank name', 1000),
      latestVersion: whole(t.latestVersion, 'a version', 1),
      publisher: readPerson(t.publisher, 'the publisher'),
      createdAt: readTime(t.createdAt, 'a time'),
      updatedAt: readTime(t.updatedAt, 'a time'),
      removed: orNull(t.removed, (r) => {
        const x = record(r, 'the removal');
        return {
          at: readTime(x.at, 'a time'),
          by: orNull(x.by, (b) => readId(b, 'the remover')),
        };
      }),
    },
    versions: o.versions.map((raw): QueueVersion => {
      const v = record(raw, 'a version');
      return {
        version: whole(v.version, 'a version', 1),
        code: text(v.code, 'a tank code', MAX_CODE),
        tier: whole(v.tier, 'a tier', 1),
        usableAsEnemy: flag(v.usableAsEnemy, 'the enemy mark'),
        usableByPlayer: flag(v.usableByPlayer, 'the player mark'),
        changeNote: orNull(v.changeNote, (n) => text(n, 'a change note', 10_000)),
        publishedAt: readTime(v.publishedAt, 'a time'),
      };
    }),
    openReports: o.openReports.map((raw): OpenReport => {
      const r = record(raw, 'a report');
      return {
        id: readId(r.id, 'a report id'),
        version: orNull(r.version, (n) => whole(n, 'a version', 1)),
        reason: readReason(r.reason),
        createdAt: readTime(r.createdAt, 'a time'),
        reporter: readPerson(r.reporter, 'the reporter'),
      };
    }),
    handledReports: whole(o.handledReports, 'the handled count'),
  };
}

// ---- The log -----------------------------------------------------------------------------------

export interface LogEntry {
  id: number;
  at: number;
  /** The kind of entry (`tank_removed`, `user_banned`, ...); an unknown one is shown by its word. */
  action: string;
  actor: Person;
  /** The tank the entry is about, when it is about a tank or one of its reports. */
  tank: { id: string; name: string; version: number | null; publisher: Person } | null;
  /** The account the entry is about, when it is about an account. */
  user: Person | null;
  /** The written reason or note. */
  note: string | null;
  /** Set once the owner has undone the entry. */
  undone: { at: number; by: Person } | null;
}

export interface LogPage {
  items: LogEntry[];
  /** Ask for entries before this one to read on; null at the end. */
  nextBefore: number | null;
}

const MAX_LOG_ITEMS = 500;

export function readLog(value: unknown): LogPage {
  const o = record(value, 'the log');
  if (!Array.isArray(o.items) || o.items.length > MAX_LOG_ITEMS)
    throw new ModerationAnswerError('the log is not a list of a usable length');
  return {
    items: o.items.map((raw): LogEntry => {
      const e = record(raw, 'a log entry');
      return {
        id: whole(e.id, 'an entry id', 1),
        at: readTime(e.at, 'a time'),
        action: text(e.action, 'an action', 64),
        actor: readPerson(e.actor, 'the actor'),
        tank: orNull(e.tank, (t) => {
          const x = record(t, 'the tank');
          return {
            id: readId(x.id, 'a tank id'),
            name: text(x.name, 'a tank name', 1000),
            version: orNull(x.version, (n) => whole(n, 'a version', 1)),
            publisher: readPerson(x.publisher, 'the publisher'),
          };
        }),
        user: orNull(e.user, (u) => readPerson(u, 'the user')),
        note: orNull(e.note, (n) => text(n, 'a note', 10_000)),
        undone: orNull(e.undone, (u) => {
          const x = record(u, 'the undo');
          return { at: readTime(x.at, 'a time'), by: readPerson(x.by, 'the undoer') };
        }),
      };
    }),
    nextBefore: orNull(o.nextBefore, (n) => whole(n, 'the cursor', 1)),
  };
}

/** What the page asks of the log: the entries about this tank and its publisher (decision 135). */
export interface LogQuery {
  tank?: string;
  publisher?: string;
  before?: number;
}

/** The address of a log call; the page size is the server's default. */
export function logPath(query: LogQuery): string {
  const parts: string[] = [];
  if (query.tank !== undefined) parts.push(`tank=${encodeURIComponent(query.tank)}`);
  if (query.publisher !== undefined) parts.push(`publisher=${encodeURIComponent(query.publisher)}`);
  if (query.before !== undefined) parts.push(`before=${query.before}`);
  return `/moderation/log${parts.length > 0 ? `?${parts.join('&')}` : ''}`;
}

/** The words of one log line: who did it, and what, with the named thing marked. */
export interface LogLine {
  actor: string;
  /** Pieces of the sentence after the actor; `strong` ones are the tank or the account. */
  parts: { text: string; strong?: boolean }[];
  /** `removal` and `ban` kinds get a warm mark, the rest a quiet one. */
  tone: 'removal' | 'restore' | 'neutral';
}

const versionText = (version: number | null) => (version === null ? '' : ` v${version}`);

export function logLine(entry: LogEntry): LogLine {
  const actor = personName(entry.actor);
  const tank = entry.tank
    ? { text: `${entry.tank.name}${versionText(entry.tank.version)}`, strong: true }
    : { text: 'a tank', strong: true };
  const user = { text: entry.user ? personName(entry.user) : 'an account', strong: true };
  const line = (tone: LogLine['tone'], ...parts: LogLine['parts']): LogLine => ({
    actor,
    parts,
    tone,
  });
  switch (entry.action) {
    case 'tank_removed':
      return line('removal', { text: 'removed ' }, tank);
    case 'tank_restored':
      return line('restore', { text: 'restored ' }, tank);
    case 'report_confirmed':
      return line('removal', { text: 'confirmed a report on ' }, tank);
    case 'report_dismissed':
      return line('neutral', { text: 'dismissed a report on ' }, tank);
    case 'user_banned':
      return line('removal', { text: 'banned ' }, user);
    case 'user_unbanned':
      return line('restore', { text: 'lifted the ban on ' }, user);
    case 'ban_removed':
      return line('restore', { text: 'removed a ban of ' }, user);
    case 'user_report_blocked':
      return line('removal', { text: 'blocked reports from ' }, user);
    case 'user_report_unblocked':
      return line('restore', { text: 'let ' }, user, { text: ' report again' });
    case 'moderator_appointed':
      return line('neutral', { text: 'appointed ' }, user, { text: ' moderator' });
    case 'moderator_removed':
      return line('neutral', { text: 'took moderator away from ' }, user);
    case 'sessions_ended':
      return line('neutral', { text: 'ended the sessions of ' }, user);
    case 'period_undone':
      return line('restore', { text: 'undid a period of ' }, user);
    case 'account_erased':
      return line('removal', { text: 'erased the account of ' }, user);
    default:
      return line('neutral', { text: entry.action.replaceAll('_', ' ') });
  }
}

// ---- Words and times ---------------------------------------------------------------------------

export const reasonLabel = (reason: ReportReason): string => REPORT_REASON_LABELS[reason];

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** "just now", "5 min ago", "2 h ago", "yesterday", then the date. */
export function timeAgo(now: number, at: number, timeZone?: string): string {
  const age = now - at;
  if (age < MINUTE) return 'just now';
  if (age < HOUR) return `${Math.floor(age / MINUTE)} min ago`;
  if (age < DAY) return `${Math.floor(age / HOUR)} h ago`;
  if (age < 2 * DAY) return 'yesterday';
  return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone }).format(at);
}

/** "3 Dec 09:40", the time of a log entry. */
export function stamp(at: number, timeZone?: string): string {
  return new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone,
  }).format(at);
}

// ---- The written reason (decision 133) ---------------------------------------------------------

/** The longest written reason the server takes (UNCONFIRMED there, 500 characters). */
export const WRITTEN_REASON_MAX = 500;

/** Control (but not a line break or tab), format, line and paragraph separators: as the server. */
const NOT_PLAIN_TEXT = /[^\P{Cc}\n\t]|[\p{Cf}\p{Zl}\p{Zp}]/u;

/** The reason as it will be sent: surrounding space cut. */
export const cleanReason = (reason: string): string => reason.trim();

/**
 * What is wrong with a written reason, or null when it can be sent. The server checks it again; this
 * is only so the page can say it before the call.
 */
export function writtenReasonProblem(reason: string, optional = false): string | null {
  const clean = cleanReason(reason);
  // A reason that may be left out (lifting a ban, a report block): empty is fine, the rest is not.
  if (clean.length === 0) return optional ? null : 'Write a reason.';
  // Counted in UTF-16 units, as the server counts.
  if (clean.length > WRITTEN_REASON_MAX)
    return `A reason is at most ${WRITTEN_REASON_MAX} characters.`;
  if (NOT_PLAIN_TEXT.test(clean)) return 'A reason is plain text.';
  return null;
}
