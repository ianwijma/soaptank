import {
  inSendWindow,
  isRandomId,
  pruneRuns,
  reportsFor,
  unsentRuns,
  validRuns,
  withUses,
  type KeptRun,
  type ReportedUse,
} from '../core/use-reports';
import { isPreviewBuild } from './preview-stamp';
import { workshopBaseUrl, workshopOrigin } from './workshop-client';

/**
 * Telling the workshop which of its tanks were used (plan, workstream G, "Use count"). The game
 * is fully playable without it, so this service:
 *
 * - **Is silent.** It never shows, throws or logs anything. With no network, a refusing server, a
 *   blocked storage or no workshop configured, a use is kept on the device and sent when it can be,
 *   or dropped when the server would no longer take it. Nothing waits for it: a run starts and an
 *   upgrade is taken the same way with or without it.
 * - **Is outside the rules.** It reads what a run starts with and what the player takes, and
 *   changes nothing in the game: no rule, no random number, no save of the run.
 * - **Sends in batches.** A use is kept and sent a little later (`SEND_DELAY_MS`), with everything
 *   else that waits; a report holds up to 20 runs.
 * - **Can be resent.** The run's own id is the key: a report that was not answered is sent again
 *   as it was, and the server counts a run and a tank once. A run is sent only while the server
 *   still takes it.
 * - **Counts workshop tanks only.** Callers hand it uses of subscribed tanks; there is no other kind.
 *
 * The state lives in the browser's storage (the device's own id, the runs and which one each
 * profile slot is in); where storage is refused it lives in memory until the page closes.
 */

/** How long after a use the report goes out, so one report holds a run's start and more (UNCONFIRMED). */
export const SEND_DELAY_MS = 5000;
/** How long one request may take, and the wait after a refusal that names none (UNCONFIRMED). */
export const SEND_TIMEOUT_MS = 8000;
export const RETRY_AFTER_MS = 5 * 60 * 1000;
/** The rest after a call that got no answer at all (UNCONFIRMED). */
export const NETWORK_RETRY_MS = 60 * 1000;
export const USE_REPORT_KEY = 'soaptank.uses.v1';

interface State {
  device: string;
  runs: KeptRun[];
  /** The id of the run each profile slot is in, which a resumed run and an upgrade add to. */
  live: Record<string, string>;
}

export interface UseReporterOptions {
  /** The API's address, or null for no workshop: then nothing is kept or sent. */
  baseUrl: string | null;
  /** True in a preview build: the reporter queues and sends nothing. */
  disabled?: boolean;
  storage?: Pick<Storage, 'getItem' | 'setItem'> | null;
  fetch?: typeof fetch;
  now?: () => number;
  /** A random id of 16 to 64 letters, digits, `-` and `_`, or null where the browser has none. */
  randomId?: () => string | null;
  /** Whether the browser says it is online; false stops a send before it starts. */
  online?: () => boolean;
  /** For a test: the timer that sends after a delay. */
  setTimer?: (run: () => void, ms: number) => unknown;
}

/** 22 letters, digits, `-` and `_` from the browser's random source; null where it has none. */
export function browserRandomId(): string | null {
  try {
    const bytes = new Uint8Array(16);
    globalThis.crypto.getRandomValues(bytes);
    let text = '';
    for (const byte of bytes) text += String.fromCharCode(byte);
    return btoa(text).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  } catch {
    return null;
  }
}

function browserStorage(): Pick<Storage, 'getItem' | 'setItem'> | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

export class UseReporter {
  private readonly origin: string | null;
  private readonly storage: Pick<Storage, 'getItem' | 'setItem'> | null;
  private readonly doFetch: typeof fetch | undefined;
  private readonly now: () => number;
  private readonly randomId: () => string | null;
  private readonly online: () => boolean;
  private readonly setTimer: (run: () => void, ms: number) => unknown;
  private memory: State | null = null;
  /** The last write was refused: the copy in memory is newer than the storage's. */
  private unsaved = false;
  private timer: unknown = null;
  private sending: Promise<void> | null = null;
  private again = false;
  /** The earliest time the server wants to hear from this device again (a 429), in memory. */
  private notBefore = 0;

  constructor(options: UseReporterOptions) {
    // Preview builds never count (spec decision 4): no origin, so nothing is kept or sent.
    this.origin = options.disabled ? null : workshopOrigin(options.baseUrl);
    this.storage = options.storage === undefined ? browserStorage() : options.storage;
    this.doFetch =
      options.fetch ?? (typeof fetch === 'function' ? fetch.bind(globalThis) : undefined);
    this.now = options.now ?? Date.now;
    this.randomId = options.randomId ?? browserRandomId;
    this.online = options.online ?? (() => globalThis.navigator?.onLine !== false);
    this.setTimer = options.setTimer ?? ((run, ms) => setTimeout(run, ms));
  }

  /**
   * A new run of this profile slot has started with these uses (the tanks of the enemy sources
   * switched on for it). The run gets its own id; the slot's earlier run is over. Never throws.
   */
  startRun(profileId: string, uses: readonly ReportedUse[]): void {
    this.safely(() => {
      const state = this.load();
      if (!state) return;
      const run = this.randomId();
      if (!isRandomId(run)) return;
      const next = withUses({ run, ranAt: this.now(), uses: [] }, uses);
      state.runs.push({ ...next, sent: 0 });
      state.live[profileId] = run;
      this.save(state);
      this.later();
    });
  }

  /**
   * A run of this profile slot started that counts nothing (the player holds no subscribed tank, so
   * can take none): the slot's earlier run is over, so a later take cannot be put on it. Never throws.
   */
  endRun(profileId: string): void {
    this.safely(() => {
      const state = this.load();
      if (!state || !(profileId in state.live)) return;
      delete state.live[profileId];
      this.save(state);
    });
  }

  /**
   * The player took these tanks in the run this profile slot is in (an upgrade or the Edit menu).
   * A run the game does not know (its start was not kept, or it is too old for the server to take)
   * gets an id now. A tank the run counted already counts nothing more. Never throws.
   */
  addUses(profileId: string, uses: readonly ReportedUse[]): void {
    if (uses.length === 0) return;
    this.safely(() => {
      const state = this.load();
      if (!state) return;
      const now = this.now();
      let index = state.runs.findIndex((run) => run.run === state.live[profileId]);
      if (index < 0 || !inSendWindow(state.runs[index]!.ranAt, now)) {
        const run = this.randomId();
        if (!isRandomId(run)) return;
        state.runs.push({ run, ranAt: now, uses: [], sent: 0 });
        state.live[profileId] = run;
        index = state.runs.length - 1;
      }
      const held = state.runs[index]!;
      const next = withUses(held, uses);
      // A tank the run counted already: nothing changes, nothing is sent.
      if (next === held) return;
      state.runs[index] = { ...next, sent: held.sent };
      this.save(state);
      this.later();
    });
  }

  /**
   * Sends what waits, in as many reports as it takes. It stops at the first one that is not taken
   * and tries again at the next use, start or return of the network; nothing is lost by that, as
   * a report can be sent again. Never throws; one send runs at a time.
   */
  flush(): Promise<void> {
    if (this.sending) {
      this.again = true;
      return this.sending;
    }
    const run = this.send()
      .catch(() => {})
      .finally(() => {
        this.sending = null;
        if (this.again) {
          this.again = false;
          this.later();
        }
      });
    this.sending = run;
    return run;
  }

  /** Whether anything is waiting to be sent (for a test). */
  waiting(): boolean {
    try {
      const state = this.load();
      return !!state && unsentRuns(state.runs).length > 0;
    } catch {
      return false;
    }
  }

  // ---- Inside -------------------------------------------------------------------------------

  private later(): void {
    if (this.timer !== null || !this.origin) return;
    const wait = Math.max(SEND_DELAY_MS, this.notBefore - this.now());
    this.timer = this.setTimer(() => {
      this.timer = null;
      void this.flush();
    }, wait);
  }

  private async send(): Promise<void> {
    if (!this.origin || !this.doFetch || !this.online()) return;
    const at = this.now();
    if (at < this.notBefore) return;
    const state = this.load();
    // Nothing kept, nothing to do: a game that never used a workshop tank writes nothing here.
    if (!state || state.runs.length === 0) return;
    // Runs the server would not take any more are dropped first.
    const live = new Set(Object.values(state.live));
    state.runs = pruneRuns(state.runs, live, at);
    const reports = reportsFor(state.device, unsentRuns(state.runs), at);
    if (reports.length === 0) {
      // Nothing to send: runs the server would not take are marked done, so they leave.
      for (const run of state.runs) if (!inSendWindow(run.ranAt, at)) run.sent = run.uses.length;
      this.save(state);
      return;
    }
    for (const report of reports) {
      const answer = await this.post(report);
      if (answer === 'later') return;
      // This report was taken (or refused for good): what it held is not sent again, even if a
      // later one fails. A run's entries are the next uses it had not sent, in order.
      const fresh = this.load();
      if (!fresh) return;
      for (const entry of report.runs) {
        const run = fresh.runs.find((held) => held.run === entry.run);
        if (run) run.sent = Math.min(run.sent + entry.uses.length, run.uses.length);
      }
      fresh.runs = pruneRuns(fresh.runs, new Set(Object.values(fresh.live)), this.now());
      this.save(fresh);
    }
  }

  /** `done` when the server has taken the report (or will never take it), `later` when to retry. */
  private async post(body: unknown): Promise<'done' | 'later'> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), SEND_TIMEOUT_MS);
    try {
      const response = await this.doFetch!(new URL('/uses', this.origin!).href, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        // The session cookie, if there is one, lets the server leave a banned player's uses out
        // (decision 87); the route answers the same without one.
        credentials: 'include',
        mode: 'cors',
        redirect: 'error',
        referrerPolicy: 'no-referrer',
        // A report may be on its way as the page closes.
        keepalive: true,
        signal: controller.signal,
      });
      if (response.ok) return 'done';
      if (response.status === 429) {
        const seconds = Number(response.headers.get('Retry-After'));
        const wait = Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : RETRY_AFTER_MS;
        this.notBefore = this.now() + wait;
        return 'later';
      }
      // The server says this report is wrong or too large: it never will take it, so it is not
      // sent again. Any other answer (a refusal of the origin, an error) is tried again later.
      if (response.status === 400 || response.status === 413) return 'done';
      this.notBefore = this.now() + RETRY_AFTER_MS;
      return 'later';
    } catch {
      // No answer: a short rest, so that hiding the page again and again does not send it again.
      this.notBefore = this.now() + NETWORK_RETRY_MS;
      return 'later';
    } finally {
      clearTimeout(timer);
    }
  }

  /** Runs a step so that nothing it does reaches the game. */
  private safely(step: () => void): void {
    try {
      step();
    } catch {
      // Counting is never allowed to disturb the game.
    }
  }

  private load(): State | null {
    if (!this.origin) return null;
    // What the storage refused to keep is newer than what it holds: the page's own copy wins.
    if (this.unsaved && this.memory) return this.memory;
    let state: State | null = null;
    try {
      const text = this.storage?.getItem(USE_REPORT_KEY);
      if (text) {
        const stored = JSON.parse(text) as Partial<State> | null;
        const live: Record<string, string> = {};
        for (const [profile, run] of Object.entries(stored?.live ?? {}))
          if (isRandomId(run)) live[profile] = run;
        if (stored && isRandomId(stored.device))
          state = { device: stored.device, runs: validRuns(stored.runs), live };
      }
    } catch {
      state = null;
    }
    // Storage that does not work keeps the state for this page only.
    state ??= this.memory;
    if (!state) {
      const device = this.randomId();
      if (!isRandomId(device)) return null;
      state = { device, runs: [], live: {} };
    }
    this.memory = state;
    return state;
  }

  private save(state: State): void {
    this.memory = state;
    this.unsaved = true;
    try {
      if (this.storage) {
        this.storage.setItem(
          USE_REPORT_KEY,
          JSON.stringify({ device: state.device, runs: state.runs, live: state.live }),
        );
        this.unsaved = false;
      }
    } catch {
      // Kept in memory only, until a write is taken again.
    }
  }
}

let shared: UseReporter | undefined;
/** The reporter of this build, made on first use so reading this module does nothing. */
export function usesReporter(): UseReporter {
  return (shared ??= new UseReporter({ baseUrl: workshopBaseUrl(), disabled: isPreviewBuild() }));
}
