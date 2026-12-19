/**
 * The browser side of a feedback report (docs/feedback-plan.md, section 9, levels 1 and 2): the
 * dialog's public settings from the game's own server, the invisible Cloudflare Turnstile check, the
 * reads of the browser for the game details, and the send to the backend's `POST /api/feedback`
 * with its files (`feedback-files.ts`). The rules
 * (cap, outcome, the details' fields) are pure, in `core/feedback-form.ts` and
 * `core/feedback-details.ts`.
 */
import { isPhone } from '../core/draw-size';
import type { FeedbackDetails, FeedbackDetailsInput } from '../core/feedback-details';
import {
  addLeftOut,
  detailsJson,
  FEEDBACK_FILE_FIELDS,
  FEEDBACK_PERFORMANCE_CATEGORY,
  feedbackOutcome,
  refusedFiles,
  type FeedbackCategory,
  type FeedbackOutcome,
} from '../core/feedback-form';
import { FEEDBACK_FILE_NAMES, type FeedbackFiles } from './feedback-files';
import { workshopBaseUrl } from './workshop-client';

/** Where the game's server answers the site key (`src/app/feedback-config/route.ts`). */
export const FEEDBACK_CONFIG_PATH = '/feedback-config';
export const FEEDBACK_PATH = '/api/feedback';
export const TURNSTILE_SCRIPT =
  'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
/** How long a text-only send, and the Turnstile check before it, may take (decision 134). */
export const FEEDBACK_TIMEOUT_MS = 20000;
/**
 * How long a send that carries at least one file may take (decision 134): the upload, then the
 * backend's GitHub calls in a row before it answers.
 */
export const FEEDBACK_FILES_TIMEOUT_MS = 60000;

/** How long a send waits for the answer: longer when it carries files (decision 134). */
export function sendTimeoutMs(filesSent: number): number {
  return filesSent > 0 ? FEEDBACK_FILES_TIMEOUT_MS : FEEDBACK_TIMEOUT_MS;
}
/** How long the site key may take: past it, feedback cannot be sent (Unavailable). */
export const FEEDBACK_CONFIG_TIMEOUT_MS = 8000;

/**
 * A Turnstile check's end: a token, `unavailable` when Turnstile cannot be reached (not loaded,
 * offline before or during the check, or no answer in time: decision 108's Unavailable with Copy
 * text), or `failed` when it answered but the check did not pass (Error with Try again).
 */
export type FeedbackToken = { token: string } | { failure: 'unavailable' | 'failed' };

/**
 * The parts of Cloudflare's Turnstile client API the check uses (option names from Cloudflare's
 * "widget configurations" page: `execution`, `appearance`, `refresh-expired`,
 * `before-interactive-callback`, `after-interactive-callback`, `expired-callback`).
 */
export interface TurnstileApi {
  render(
    container: HTMLElement,
    options: {
      sitekey: string;
      /** `render`: the check starts at once; `reset` starts it again. */
      execution: 'render';
      /** Visible only when the player has to click. */
      appearance: 'interaction-only';
      /** The app asks for a new token itself (`expired-callback`), never a hidden auto refresh. */
      'refresh-expired': 'never';
      /** `never`: no automatic retry after an error; the app resets the widget itself. */
      retry: 'never';
      callback: (token: string) => void;
      'error-callback': () => void;
      'expired-callback': () => void;
      'before-interactive-callback': () => void;
      'after-interactive-callback': () => void;
    },
  ): string;
  reset(widget: string): void;
  remove(widget: string): void;
}

/**
 * One dialog's Turnstile check, started when the dialog opens. It holds one token at a time: a
 * token is single use and expires after about 5 minutes, so every `token()` after the first starts
 * a new check, and an expired token is replaced on its own.
 */
export interface FeedbackCheck {
  /**
   * The token for one send. Waits while the check runs; waits without a deadline while the player
   * has to click (`onInteraction(true)`); ends in `unavailable` when Turnstile cannot be reached.
   */
  token(): Promise<FeedbackToken>;
  /** Takes the widget away. Ends a waiting `token()` with `unavailable`. */
  remove(): void;
}

export interface FeedbackClient {
  /** The Turnstile site key the deployment set, or null: feedback cannot be sent. */
  siteKey(): Promise<string | null>;
  /**
   * Starts the check in `container`. `onInteraction(true)` says the player has to click the check
   * box (it is visible in `container`), `onInteraction(false)` that it is gone again.
   */
  startCheck(
    siteKey: string,
    container: HTMLElement,
    onInteraction: (needed: boolean) => void,
  ): FeedbackCheck;
  send(report: {
    message: string;
    category: FeedbackCategory | null;
    /** A file the backend refuses is added to its list of files left out (decision 130). */
    details: FeedbackDetails;
    token: string;
    /** The picture, the save and the run (level 2); none sends a text report (level 1). */
    files?: FeedbackFiles;
  }): Promise<FeedbackOutcome>;
  /**
   * A performance recording of the preview developer tools (docs/preview-dev-tools-spec.md,
   * section 5): category `performance` and the gzipped JSON under the `performance` field. The
   * answers are the send's own (`unavailable` when feedback cannot be sent right now). A refused
   * file is not left out and resent: a performance report without its recording is no report, so
   * it ends as `error`.
   */
  sendPerformanceReport(report: {
    /** The generated summary and the player's note (`performanceMessage`). */
    message: string;
    details: FeedbackDetails;
    token: string;
    /** The gzip file (`gzipPerformanceReport`). */
    file: Blob;
  }): Promise<FeedbackOutcome>;
  copy(text: string): Promise<boolean>;
}

let script: Promise<TurnstileApi | null> | null = null;
function turnstile(): Promise<TurnstileApi | null> {
  const loaded = (window as { turnstile?: TurnstileApi }).turnstile;
  if (loaded) return Promise.resolve(loaded);
  script ??= new Promise<TurnstileApi | null>((resolve) => {
    const tag = document.createElement('script');
    tag.src = TURNSTILE_SCRIPT;
    tag.async = true;
    tag.onload = () => resolve((window as { turnstile?: TurnstileApi }).turnstile ?? null);
    tag.onerror = () => {
      tag.remove();
      script = null;
      resolve(null);
    };
    document.head.append(tag);
  });
  return script;
}

/** `work`'s answer, or `fallback` when it fails or takes longer than `ms`. */
export function withTimeout<T>(
  work: Promise<T>,
  fallback: T,
  ms = FEEDBACK_TIMEOUT_MS,
): Promise<T> {
  return new Promise<T>((resolve) => {
    const timer = setTimeout(() => resolve(fallback), ms);
    void work.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      () => {
        clearTimeout(timer);
        resolve(fallback);
      },
    );
  });
}

const isOffline = () => typeof navigator !== 'undefined' && navigator.onLine === false;

/**
 * The check's state machine, apart from the browser: `loadApi` gives Turnstile (or null when its
 * script cannot be loaded), `timeoutMs` is how long a send waits for a check that gives no answer
 * and asks for no click. While the player is asked, nothing times out: they can still cancel.
 */
export function createCheck(
  loadApi: () => Promise<TurnstileApi | null>,
  siteKey: string,
  container: HTMLElement,
  onInteraction: (needed: boolean) => void,
  timeoutMs = FEEDBACK_TIMEOUT_MS,
): FeedbackCheck {
  let api: TurnstileApi | null = null;
  let widget = '';
  let removed = false;
  let running = false;
  let interactive = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  /** An answer nobody has asked for yet. */
  let settled: FeedbackToken | null = null;
  /** The last answer was handed out: the next `token()` starts a new check. */
  let spent = false;
  const waiters: ((answer: FeedbackToken) => void)[] = [];

  const setInteractive = (needed: boolean) => {
    if (interactive === needed) return;
    interactive = needed;
    onInteraction(needed);
  };
  const stopTimer = () => {
    clearTimeout(timer);
    timer = undefined;
  };
  /** Hands an answer to the sends that wait for one. */
  const deliver = (answer: FeedbackToken) => {
    stopTimer();
    waiters.splice(0).forEach((resolve) => resolve(answer));
    spent = true;
  };
  const settle = (answer: FeedbackToken) => {
    running = false;
    setInteractive(false);
    if (waiters.length) deliver(answer);
    else {
      stopTimer();
      settled = answer;
    }
  };
  /**
   * The reachability limit counts only while a send waits, and not while the player is asked to
   * click. On expiry the waiting send gets Unavailable, but the check keeps running: a token that
   * arrives later is kept for the next send.
   */
  const armTimer = () => {
    stopTimer();
    if (!waiters.length || interactive) return;
    timer = setTimeout(() => deliver({ failure: 'unavailable' }), timeoutMs);
  };
  const failed = () => settle({ failure: isOffline() ? 'unavailable' : 'failed' });
  const mount = () => {
    container.replaceChildren();
    widget = api!.render(container, {
      sitekey: siteKey,
      execution: 'render',
      appearance: 'interaction-only',
      'refresh-expired': 'never',
      // A failed check ends there (`error-callback`); Try again starts it again with `reset`.
      retry: 'never',
      callback: (token) => {
        if (!removed && running) settle({ token });
      },
      'error-callback': () => {
        if (!removed && running) failed();
      },
      'expired-callback': () => {
        // A token nobody used expired: get a new one. (One that was handed out is the send's.)
        if (removed || running || !settled || !('token' in settled)) return;
        settled = null;
        begin();
      },
      'before-interactive-callback': () => {
        if (removed || !running) return;
        stopTimer();
        setInteractive(true);
      },
      'after-interactive-callback': () => {
        if (removed || !running) return;
        setInteractive(false);
        armTimer();
      },
    });
  };
  const begin = () => {
    running = true;
    spent = false;
    void (async () => {
      try {
        if (widget && api) return api.reset(widget);
        api ??= await loadApi();
        if (removed || !running) return;
        if (!api) return settle({ failure: 'unavailable' });
        mount();
      } catch {
        if (!removed && running) failed();
      }
    })();
  };
  begin();

  return {
    token() {
      if (removed || isOffline()) return Promise.resolve({ failure: 'unavailable' });
      if (settled) {
        const answer = settled;
        settled = null;
        spent = true;
        return Promise.resolve(answer);
      }
      if (spent && !running) begin();
      const answer = new Promise<FeedbackToken>((resolve) => waiters.push(resolve));
      armTimer();
      return answer;
    },
    remove() {
      if (removed) return;
      removed = true;
      stopTimer();
      running = false;
      waiters.splice(0).forEach((resolve) => resolve({ failure: 'unavailable' }));
      try {
        if (widget) api?.remove(widget);
      } catch {}
      container.replaceChildren();
    },
  };
}

export function browserFeedbackClient({
  configTimeoutMs = FEEDBACK_CONFIG_TIMEOUT_MS,
}: { configTimeoutMs?: number } = {}): FeedbackClient {
  return {
    async siteKey() {
      // A stalled answer must not hold the dialog: past the deadline there is no key.
      const controller = new AbortController();
      const ask = (async () => {
        const answer = await fetch(FEEDBACK_CONFIG_PATH, {
          cache: 'no-store',
          signal: controller.signal,
        });
        if (!answer.ok) return null;
        const body = (await answer.json()) as { turnstileSiteKey?: unknown } | null;
        const key = body?.turnstileSiteKey;
        return typeof key === 'string' && key.trim() ? key.trim() : null;
      })();
      const key = await withTimeout(ask, null, configTimeoutMs);
      controller.abort();
      return key;
    },
    startCheck(siteKey, container, onInteraction) {
      // Offline, or Turnstile cannot be loaded: the service cannot be reached (decision 108).
      return createCheck(turnstile, siteKey, container, onInteraction);
    },
    async send({ message, category, details, token, files = {} }) {
      const base = workshopBaseUrl();
      if (!base) return { kind: 'unavailable' };
      // The files the backend refuses are left out and the same report goes again, at most once
      // per file (`refusedFiles`); with none left it is the text report of level 1. Its details
      // then say which files the backend refused (decision 130).
      let left: FeedbackFiles = { ...files };
      let told = details;
      for (;;) {
        const form = new FormData();
        form.set('message', message);
        form.set('details', detailsJson(told));
        form.set('turnstileToken', token);
        if (category) form.set('category', category);
        const sent = FEEDBACK_FILE_FIELDS.filter((field) => left[field] !== undefined);
        for (const field of sent) {
          const file = left[field]!;
          form.set(field, file, FEEDBACK_FILE_NAMES[field](file));
        }
        // Each send waits as long as what it carries needs: a resend without files is text only.
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), sendTimeoutMs(sent.length));
        let status: number;
        let body: unknown = null;
        try {
          const answer = await fetch(`${base}${FEEDBACK_PATH}`, {
            method: 'POST',
            body: form,
            signal: controller.signal,
          });
          status = answer.status;
          try {
            body = await answer.json();
          } catch {}
        } catch {
          // No answer at all: offline, refused, or too slow. The service cannot be reached.
          return { kind: 'unavailable' };
        } finally {
          clearTimeout(timer);
        }
        const refused = refusedFiles(status, body, sent);
        if (refused === null) return feedbackOutcome(status, body);
        left = { ...left };
        for (const { file } of refused) delete left[file];
        told = addLeftOut(told, refused);
      }
    },
    async sendPerformanceReport({ message, details, token, file }) {
      const base = workshopBaseUrl();
      if (!base) return { kind: 'unavailable' };
      const form = new FormData();
      form.set('message', message);
      form.set('details', detailsJson(details));
      form.set('turnstileToken', token);
      form.set('category', FEEDBACK_PERFORMANCE_CATEGORY);
      form.set('performance', file, 'performance.json.gz');
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), sendTimeoutMs(1));
      try {
        const answer = await fetch(`${base}${FEEDBACK_PATH}`, {
          method: 'POST',
          body: form,
          signal: controller.signal,
        });
        let body: unknown = null;
        try {
          body = await answer.json();
        } catch {}
        return feedbackOutcome(answer.status, body);
      } catch {
        return { kind: 'unavailable' };
      } finally {
        clearTimeout(timer);
      }
    },
    async copy(text) {
      try {
        await navigator.clipboard.writeText(text);
        return true;
      } catch {
        return false;
      }
    },
  };
}

/** The browser's part of the game details (plan, section 5: Page, Device and Screen). */
export function browserFeedbackDetails(): Pick<FeedbackDetailsInput, 'device' | 'screen'> & {
  address: string;
} {
  const agent = navigator as Navigator & {
    userAgentData?: { brands?: { brand: string; version: string }[]; platform?: string };
  };
  const brand = agent.userAgentData?.brands?.find((b) => !/not.?a.?brand|chromium/i.test(b.brand));
  const coarse = matchMedia('(pointer: coarse)').matches;
  const shortSide = Math.min(screen.width, screen.height);
  return {
    address: location.href,
    device: {
      browser: brand?.brand ?? navigator.userAgent,
      browserVersion: brand?.version,
      platform: agent.userAgentData?.platform ?? navigator.platform,
      touch: navigator.maxTouchPoints > 0,
      installed: matchMedia('(display-mode: standalone)').matches,
      language: navigator.language,
    },
    screen: {
      windowWidth: innerWidth,
      windowHeight: innerHeight,
      screenWidth: screen.width,
      screenHeight: screen.height,
      pixelRatio: devicePixelRatio,
      orientation: innerHeight > innerWidth ? 'portrait' : 'landscape',
      phone: isPhone({ coarsePointer: coarse, shortSide }),
    },
  };
}
