import { ModerationAnswerError, orNull, record, text, whole } from './moderation-api';
import { readId, readTime } from './moderation-queue';

/**
 * What only the owner does on the moderation page (decisions 74, 112, 125, 152; the server side is
 * `routes/moderation-owner.ts` and `routes/settings.ts`): the moderators, finding an account by its
 * Discord id, undoing a moderator's period, and the server settings. Pure: answers are read into
 * these types or refused whole, and what the owner typed is checked before it is sent.
 */

export interface ModeratorRow {
  id: string;
  handle: string | null;
  /** Null when the log has no line of the appointment (it was undone, or it is older). */
  appointedAt: number | null;
}

const MAX_ROWS = 10_000;

export function readModerators(value: unknown): ModeratorRow[] {
  const items = record(value, 'the moderators').items;
  if (!Array.isArray(items) || items.length > MAX_ROWS)
    throw new ModerationAnswerError('the moderators are not a list of a usable length');
  return items.map((raw): ModeratorRow => {
    const o = record(raw, 'a moderator');
    return {
      id: readId(o.id, 'a moderator id'),
      handle: orNull(o.handle, (h) => text(h, 'a handle', 1000)),
      appointedAt: orNull(o.appointedAt, (t) => readTime(t, 'a time')),
    };
  });
}

/** The answer of the search by Discord id: the internal id and nothing more. */
export const readFoundId = (value: unknown): string =>
  readId(record(value, 'the found account').id, 'the account id');

/** What the owner is told of an undone period. */
export interface UndoneCount {
  undone: number;
  restoredTanks: number;
}

export function readUndone(value: unknown): UndoneCount {
  const o = record(value, 'the answer');
  if (o.ok !== true) throw new ModerationAnswerError('the answer is not ok');
  return { undone: whole(o.undone, 'a count'), restoredTanks: whole(o.restoredTanks, 'a count') };
}

// ---- Server settings (decisions 112 and 125) ----------------------------------------------------

export interface ServerSetting {
  /** The name the server's address uses. */
  name: string;
  value: number;
  default: number;
  min: number;
  max: number;
  description: string;
  updatedAt: number | null;
}

export function readSettings(value: unknown): ServerSetting[] {
  const items = record(value, 'the settings').settings;
  if (!Array.isArray(items) || items.length > 1000)
    throw new ModerationAnswerError('the settings are not a list of a usable length');
  return items.map((raw): ServerSetting => {
    const o = record(raw, 'a setting');
    const setting = {
      name: readId(o.name, 'a setting name'),
      value: whole(o.value, 'a setting value'),
      default: whole(o.default, 'a default'),
      min: whole(o.min, 'a smallest value'),
      max: whole(o.max, 'a largest value'),
      description: text(o.description, 'a description', 2000),
      updatedAt: orNull(o.updatedAt, (t) => readTime(t, 'a time')),
    };
    if (setting.min > setting.max) throw new ModerationAnswerError('a setting has no valid range');
    return setting;
  });
}

/** What the owner calls the settings the server has. A new one the page does not know shows its name. */
export const SETTING_LABELS: Record<string, string> = {
  'publishes-per-day': 'Publishes per day',
  'tanks-per-tier': 'Tanks per tier in the weekly pack',
};

export const settingLabel = (name: string): string => SETTING_LABELS[name] ?? name;

/**
 * The whole number typed for a setting, or what is wrong with it. The server checks it again; this
 * is only so the page can say it before the call.
 */
export function settingValue(
  typed: string,
  setting: Pick<ServerSetting, 'min' | 'max'>,
): { value: number } | { problem: string } {
  const clean = typed.trim();
  if (!/^\d{1,16}$/.test(clean)) return { problem: 'Write a whole number.' };
  const value = Number(clean);
  if (value < setting.min || value > setting.max)
    return { problem: `The number is from ${setting.min} to ${setting.max}.` };
  return { value };
}

// ---- A moderator's period (decision: the owner undoes what one moderator did between two times) -

/** The value of a `datetime-local` field ("2026-12-08T10:30") as milliseconds, in the owner's zone. */
export function localTime(typed: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?$/.test(typed)) return null;
  const at = new Date(typed).getTime();
  // The server takes times from 0 on (1 January 1970, UTC).
  return Number.isNaN(at) || at < 0 ? null : at;
}

/** Without seconds a time means the whole minute: its last millisecond is the end of a period. */
const MINUTE_END = 59_999;

/**
 * The period typed in two fields as the server takes it, or what is wrong with it. Both ends are
 * included, so "to 10:30" reaches the last moment of 10:30 (an entry made at 10:30:20 is in it).
 */
export function periodOf(
  from: string,
  to: string,
): { from: number; to: number } | { problem: string } {
  const start = localTime(from);
  const end = localTime(to);
  if (start === null || end === null) return { problem: 'Choose a start and an end time.' };
  const last = /T\d{2}:\d{2}$/.test(to) ? end + MINUTE_END : end;
  if (start > last) return { problem: 'The start is after the end.' };
  return { from: start, to: last };
}

/** The Discord id as the owner types it: digits only (the server's own rule). */
export function discordIdProblem(typed: string): string | null {
  const clean = typed.trim();
  if (clean.length === 0) return 'Write the Discord id.';
  return /^\d{1,32}$/.test(clean) ? null : 'A Discord id is digits only.';
}
