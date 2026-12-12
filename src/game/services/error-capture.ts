/**
 * The error capture for feedback reports (docs/feedback-plan.md, section 5, Errors; level 2): the
 * last 20 console errors and unhandled errors, with their time. It wraps `console.error` (the call
 * still reaches the console) and listens to the window's `error` and `unhandledrejection` events,
 * which it never cancels. Each message is cut at 500 characters as it is caught (decision 132), so
 * the log stays small; it is not scrubbed (decision 133). Installed once, when the game's frame
 * mounts; the Feedback dialog takes the list as it is when the dialog opens.
 */
import { consoleText, ErrorLog, errorText, type FeedbackError } from '../core/feedback-errors';

interface CaptureTarget {
  addEventListener(type: string, listener: (event: Event) => void): void;
}

/** One capture per page. */
let installed: ErrorLog | null = null;

/** Starts the capture on this window and console, once; later calls return the same log. */
export function installErrorCapture(
  target: CaptureTarget = window,
  sink: Pick<Console, 'error'> = console,
): ErrorLog {
  if (installed) return installed;
  const log = new ErrorLog();
  installed = log;
  const original = sink.error;
  sink.error = function (...values: unknown[]) {
    try {
      log.add('console', consoleText(values));
    } catch {}
    return original.apply(this, values);
  };
  target.addEventListener('error', (event) => {
    try {
      const { error, message } = event as ErrorEvent;
      log.add('error', error !== undefined && error !== null ? errorText(error) : String(message));
    } catch {}
  });
  target.addEventListener('unhandledrejection', (event) => {
    try {
      log.add('rejection', errorText((event as PromiseRejectionEvent).reason));
    } catch {}
  });
  return log;
}

/** The errors caught so far, oldest first; none when the capture is not installed. */
export function capturedErrors(): FeedbackError[] {
  return installed?.list() ?? [];
}

/** For tests: forget the installed capture (the wrapped console stays wrapped). */
export function resetErrorCaptureForTests(): void {
  installed = null;
}
