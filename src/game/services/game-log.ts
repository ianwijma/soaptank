/**
 * What happened just before, for the crash report (photoreal-only spec, section 4b): the last 50
 * lines of screen changes, hide and show, repair steps and console warnings. In memory only, never
 * stored. The lines the game writes hold no addresses, tokens or account details; a warning goes as
 * it is (133).
 */
import { CRASH_LOG_LINE_MAX, CRASH_LOG_LINES } from '../core/crash-report';
import { clipErrorMessage, consoleText } from '../core/feedback-errors';

const lines: string[] = [];
let hiddenAt: number | null = null;
let installed = false;

export function logLine(text: string, now = performance.now()) {
  lines.push(clipErrorMessage(`${(now / 1000).toFixed(1)}s ${text}`, CRASH_LOG_LINE_MAX));
  if (lines.length > CRASH_LOG_LINES) lines.shift();
}

export const logLines = (): string[] => [...lines];

/** When the page was last hidden (ms of the page's clock); null when it never was. */
export const lastHidden = () => hiddenAt;

/** Starts noting warnings and hide and show, once per page. */
export function installGameLog(
  page: Pick<Document, 'visibilityState' | 'addEventListener'> = document,
  sink: Pick<Console, 'warn'> = console,
) {
  if (installed) return;
  installed = true;
  page.addEventListener('visibilitychange', () => {
    if (page.visibilityState === 'hidden') hiddenAt = performance.now();
    logLine(`page ${page.visibilityState}`);
  });
  const original = sink.warn;
  sink.warn = function (...values: unknown[]) {
    try {
      logLine(`warning: ${consoleText(values)}`);
    } catch {}
    return original.apply(this, values);
  };
}

export function resetGameLogForTests() {
  lines.length = 0;
  hiddenAt = null;
  installed = false;
}
