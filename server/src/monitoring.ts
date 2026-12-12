/**
 * Looking at the running backend (plan BE8; decision 11: error reporting and uptime are
 * self-hosted in the homelab; decision 76: no IP address is ever kept).
 *
 * Three small parts, none of which chooses a service or needs an account:
 *
 * 1. **Structured logs.** One JSON object per line on the standard output (`info`, `warn`) or error
 *    output (`error`): `{ "time", "level", "event", ...fields }`. Nothing here talks to a log
 *    collector: the lines live only in the container's own rotating log and are kept nowhere else
 *    (decision 103). No retention or rotation limit is configured in the homelab; which limit then
 *    applies (presumably the Kubernetes default of 10 MB per file and 5 files) is not verified.
 *    A log line holds a fixed event name, the method and path of a request (never the query, the headers, the body, a cookie or an
 *    address) and, for a failure, the error's name, message and stack.
 * 2. **An error-report hook.** `ErrorReporter` is the interface the program knows, like `CachePurge`.
 *    The default does nothing. With `SOAPTANK_ERROR_REPORT_URL` set, `webhookErrorReporter` posts the
 *    same JSON as the log line to that address, so a self-hosted tracker (or any small receiver)
 *    can be pointed at it later. A failed report is written to the log and never stops anything.
 * 3. **Uptime.** `GET /healthz` (`health.ts`) is what an uptime check calls.
 */

export type LogLevel = 'info' | 'warn' | 'error';

/** What a log line and an error report carry. Plain values only; no object that may hold secrets. */
export type LogFields = Record<string, string | number | boolean | null | undefined>;

export interface ErrorReport {
  time: string;
  level: LogLevel;
  event: string;
  [field: string]: string | number | boolean | null | undefined;
}

export interface ErrorReporter {
  /** Hands one failure on. Never throws and is not waited for by the caller. */
  report(report: ErrorReport): void;
  /** Resolves when what was handed on has been sent or given up on (before the program exits). */
  flush?(): Promise<void>;
}

/** The default: nothing is reported. */
export const noErrorReport: ErrorReporter = { report: () => {} };

/** Longest text of an error message and of a stack in a log line or a report. UNCONFIRMED. */
export const MAX_MESSAGE_CHARS = 500;
export const MAX_STACK_CHARS = 3000;

const cut = (text: string, max: number) => (text.length > max ? `${text.slice(0, max)}…` : text);

/** The name, message and stack of anything that was thrown, cut to a size a log line can hold. */
export function describeError(error: unknown): { name: string; message: string; stack?: string } {
  if (error instanceof Error)
    return {
      name: error.name,
      message: cut(error.message, MAX_MESSAGE_CHARS),
      ...(error.stack ? { stack: cut(error.stack, MAX_STACK_CHARS) } : {}),
    };
  return { name: 'NonError', message: cut(String(error), MAX_MESSAGE_CHARS) };
}

/** Where log lines go. A test hands in its own. */
export interface LogSink {
  out(line: string): void;
  err(line: string): void;
}
const consoleSink: LogSink = {
  out: (line) => console.log(line),
  err: (line) => console.error(line),
};
let sink: LogSink = consoleSink;
let reporter: ErrorReporter = noErrorReport;

/** For tests: replaces where lines go and who is told of errors; returns what puts them back. */
export function setMonitoringForTests(next: {
  sink?: LogSink;
  reporter?: ErrorReporter;
}): () => void {
  const before = { sink, reporter };
  if (next.sink) sink = next.sink;
  if (next.reporter) reporter = next.reporter;
  return () => {
    sink = before.sink;
    reporter = before.reporter;
  };
}

/** The program installs the reporter it built from its configuration once, at start. */
export function installErrorReporter(next: ErrorReporter): void {
  reporter = next;
}

/**
 * Waits for the reports on their way, at most `REPORT_TIMEOUT_MS`: a program that is about to exit
 * with an error calls this first, or the report of that error would be lost with it.
 */
export async function flushErrorReports(): Promise<void> {
  if (!reporter.flush) return;
  await Promise.race([
    reporter.flush(),
    new Promise((resolve) => setTimeout(resolve, REPORT_TIMEOUT_MS)),
  ]);
}

/** True while the reporter is handling a line: an `error` line written then is only logged. */
let reporting = false;

/** Hands an `error` line to the reporter. Never throws, and never calls the reporter from inside it. */
function handOn(line: ErrorReport): void {
  // The reporter must not be able to start itself again: an `error` line that the reporter (or
  // something it calls) writes while it works is in the log and goes no further. The built-in
  // reporter writes `warn` lines only (`error_report_failed`, `error_report_refused`), so a failing
  // tracker never reports itself.
  if (reporting) return;
  reporting = true;
  try {
    reporter.report(line);
  } catch {
    // A broken tracker must not turn one failure into two.
  } finally {
    reporting = false;
  }
}

/**
 * Writes one structured line. Every `error` line is also handed to the error-report hook, here and
 * nowhere else, so no call site can forget it (docs/deployment.md, "Monitoring": "every `error`
 * line is also posted"). The hook limits how many it posts a minute (`REPORTS_PER_MINUTE`).
 */
export function logEvent(level: LogLevel, event: string, fields: LogFields = {}): ErrorReport {
  const line: ErrorReport = { time: new Date().toISOString(), level, event, ...fields };
  try {
    (level === 'error' ? sink.err : sink.out)(JSON.stringify(line));
  } finally {
    // Also when the sink failed: the tracker is the way to hear of a log that cannot be written.
    if (level === 'error') handOn(line);
  }
  return line;
}

/**
 * Logs a failure with the error's name, message and stack (and so reports it, as every `error`
 * line). Never throws: a broken logger or tracker must not turn one failure into two.
 */
export function reportError(event: string, error: unknown, fields: LogFields = {}): void {
  try {
    logEvent('error', event, { ...fields, ...describeError(error) });
  } catch {
    // Nothing more can be done about a failure of the failure reporting.
  }
}

/** The most reports sent in one minute; the rest are only logged. UNCONFIRMED starting value. */
export const REPORTS_PER_MINUTE = 30;
/** How long a report may take before it is given up on. UNCONFIRMED starting value. */
export const REPORT_TIMEOUT_MS = 5000;

export interface WebhookOptions {
  /** The address to post to (`http` is allowed: a tracker inside the cluster has no certificate). */
  url: string;
  /** Sent as `Authorization: Bearer <token>`, when the receiver wants one. Secret. */
  token?: string;
  fetcher?: typeof fetch;
  now?: () => number;
}

/**
 * Posts each report as JSON to one address. At most `REPORTS_PER_MINUTE` a minute, so an error
 * that repeats on every request cannot flood the receiver (the log still has every one, and the
 * next report says how many were left out). A failure of the post is written to the log as a
 * warning, not reported again.
 */
export function webhookErrorReporter(options: WebhookOptions): ErrorReporter {
  const fetcher = options.fetcher ?? fetch;
  const now = options.now ?? Date.now;
  let windowStart = now();
  let sent = 0;
  let dropped = 0;
  const pending = new Set<Promise<unknown>>();
  return {
    flush: async () => {
      await Promise.allSettled([...pending]);
    },
    report(report) {
      const at = now();
      // A clock that was set back starts a new minute too, so it cannot stall the reports.
      if (at < windowStart || at - windowStart >= 60_000) {
        windowStart = at;
        sent = 0;
      }
      if (sent >= REPORTS_PER_MINUTE) {
        dropped += 1;
        return;
      }
      sent += 1;
      const body = JSON.stringify(dropped > 0 ? { ...report, leftOut: dropped } : report);
      dropped = 0;
      const sending: Promise<unknown> = fetcher(options.url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
        },
        body,
        signal: AbortSignal.timeout(REPORT_TIMEOUT_MS),
      })
        .then((response) => {
          if (!response.ok) logEvent('warn', 'error_report_refused', { status: response.status });
        })
        .catch((error) => {
          // Only the kind of failure: a message of `fetch` can echo a header, and the header is the
          // token.
          logEvent('warn', 'error_report_failed', { name: describeError(error).name });
        })
        // A sink that throws must not become an unhandled rejection.
        .catch(() => {})
        .finally(() => pending.delete(sending));
      pending.add(sending);
    },
  };
}
