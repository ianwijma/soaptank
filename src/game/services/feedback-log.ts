/**
 * The last events of this page, for a feedback report (docs/feedback-plan.md). A fixed ring: one
 * slot per event, written in place, so recording is O(1) and does no JSON work. Only the shell and
 * the services record; nothing in `simulation/` imports this.
 *
 * `detail` is built from game values only (ids, numbers, enum words), never from free text, error
 * messages, network responses or account data. As a last guard, a detail with an `@` or over
 * `MAX_DETAIL` characters is replaced by `REDACTED`.
 */
export interface FeedbackEvent {
  /** Milliseconds since the page loaded, rounded. */
  t: number;
  /** The world's frame count, when one runs. */
  frame?: number;
  kind: string;
  detail?: string;
}

export const EVENT_CAPACITY = 300;
export const MAX_DETAIL = 120;
export const REDACTED = '[redacted]';

/** A run of 24 or more letters, digits and underscores: shaped like a token, not like a game id. */
const TOKEN_LIKE = /[A-Za-z0-9_]{24,}/;

const now = () => Math.round(typeof performance === 'undefined' ? 0 : performance.now());

export function createFeedbackLog(capacity = EVENT_CAPACITY, clock: () => number = now) {
  const ring: Array<FeedbackEvent | undefined> = new Array(capacity);
  let next = 0;
  let size = 0;
  let protectedValues: string[] = [];
  const unsafe = (text: string) =>
    text.length > MAX_DETAIL ||
    text.includes('@') ||
    TOKEN_LIKE.test(text) ||
    protectedValues.some((value) => text.includes(value));
  return {
    /** Values (an account id, a handle) that no event may hold; set when the login is known. */
    protect(values: string[]) {
      protectedValues = values.filter((value) => value.length > 0);
    },
    record(kind: string, detail?: string, frame?: number) {
      const event: FeedbackEvent = { t: clock(), kind };
      if (frame !== undefined) event.frame = frame;
      if (detail !== undefined) event.detail = unsafe(detail) ? REDACTED : detail;
      ring[next] = event;
      next = next + 1 === capacity ? 0 : next + 1;
      if (size < capacity) size++;
    },
    /** A copy, oldest first; the events in it are copies too. */
    snapshot(): FeedbackEvent[] {
      const out: FeedbackEvent[] = [];
      const first = size < capacity ? 0 : next;
      for (let i = 0; i < size; i++) out.push({ ...ring[(first + i) % capacity]! });
      return out;
    },
    clear() {
      ring.fill(undefined);
      next = 0;
      size = 0;
    },
  };
}

/** This page's event log. */
export const feedbackLog = createFeedbackLog();
