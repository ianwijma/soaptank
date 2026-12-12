/**
 * The errors a feedback report carries (docs/feedback-plan.md, section 5, Errors): the last 20
 * console errors and unhandled errors, each with its time. Pure: the browser side
 * (`services/error-capture.ts`) hands each one in; nothing here touches `window` or `console`.
 */

/** Plan section 5: the last 20. */
export const FEEDBACK_ERRORS_KEPT = 20;

/**
 * Where an error came from: `console` (a `console.error` call), `error` (an error nothing caught,
 * the window's `error` event) or `rejection` (a promise rejection nothing handled, the window's
 * `unhandledrejection` event).
 */
export const FEEDBACK_ERROR_KINDS = ['console', 'error', 'rejection'] as const;
export type FeedbackErrorKind = (typeof FEEDBACK_ERROR_KINDS)[number];

export interface FeedbackError {
  /** When it happened: ISO 8601, UTC. */
  time: string;
  kind: FeedbackErrorKind;
  message: string;
}

/** One value as text: an error by its name and message, text as is, anything else as JSON. */
export function errorText(value: unknown): string {
  if (value instanceof Error) return `${value.name || 'Error'}: ${value.message}`;
  if (typeof value === 'string') return value;
  try {
    const json = JSON.stringify(value);
    if (json !== undefined) return json;
  } catch {}
  try {
    return String(value);
  } catch {
    return Object.prototype.toString.call(value);
  }
}

/** A `console.error` call's arguments as one line of text, as the console joins them. */
export function consoleText(values: readonly unknown[]): string {
  return values.map(errorText).join(' ');
}

/** The last `FEEDBACK_ERRORS_KEPT` errors, oldest first. */
export class ErrorLog {
  private readonly entries: FeedbackError[] = [];

  constructor(private readonly kept = FEEDBACK_ERRORS_KEPT) {}

  add(kind: FeedbackErrorKind, message: string, at: Date = new Date()): void {
    this.entries.push({ time: at.toISOString(), kind, message });
    if (this.entries.length > this.kept) this.entries.splice(0, this.entries.length - this.kept);
  }

  /** A copy, oldest first. */
  list(): FeedbackError[] {
    return this.entries.map((entry) => ({ ...entry }));
  }
}

/** Only entries of the listed shape: a time, a known kind and a message, nothing else. */
export function reportableErrors(list: unknown): FeedbackError[] {
  if (!Array.isArray(list)) return [];
  const out: FeedbackError[] = [];
  for (const entry of list as Partial<Record<keyof FeedbackError, unknown>>[]) {
    const kind = FEEDBACK_ERROR_KINDS.find((name) => name === entry?.kind);
    if (kind !== undefined && typeof entry.time === 'string' && typeof entry.message === 'string')
      out.push({ time: entry.time, kind, message: entry.message });
  }
  return out.slice(-FEEDBACK_ERRORS_KEPT);
}
