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

interface TurnstileApi {
  render(
    container: HTMLElement,
    options: {
      sitekey: string;
      execution: 'execute';
      appearance: 'interaction-only';
      callback: (token: string) => void;
      'error-callback': () => void;
      'expired-callback': () => void;
    },
  ): string;
  execute(widget: string): void;
  reset(widget: string): void;
  remove(widget: string): void;
}

export interface FeedbackClient {
  /** The Turnstile site key the deployment set, or null: feedback cannot be sent. */
  siteKey(): Promise<string | null>;
  /** A fresh Turnstile token for one send, or why there is none. */
  token(siteKey: string, container: HTMLElement): Promise<FeedbackToken>;
  send(report: {
    message: string;
    category: FeedbackCategory | null;
    /** A file the backend refuses is added to its list of files left out (decision 130). */
    details: FeedbackDetails;
    token: string;
    /** The picture, the save and the run (level 2); none sends a text report (level 1). */
    files?: FeedbackFiles;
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
    async token(siteKey, container) {
      // Offline, or Turnstile cannot be loaded: the service cannot be reached (decision 108).
      if (navigator.onLine === false) return { failure: 'unavailable' };
      const api = await withTimeout(turnstile(), null);
      if (!api) return { failure: 'unavailable' };
      const check = new Promise<FeedbackToken>((resolve) => {
        container.replaceChildren();
        let widget = '';
        const done = (token: string | null) => {
          // A check that fails while the network is gone could not reach Turnstile: Unavailable.
          // Online, the check itself did not pass: Error with Try again.
          if (token !== null) resolve({ token });
          else resolve({ failure: navigator.onLine === false ? 'unavailable' : 'failed' });
          // A token is for one send: the widget goes, the next send renders a new one.
          queueMicrotask(() => {
            try {
              api.remove(widget);
            } catch {}
          });
        };
        try {
          widget = api.render(container, {
            sitekey: siteKey,
            execution: 'execute',
            appearance: 'interaction-only',
            callback: (token) => done(token),
            'error-callback': () => done(null),
            'expired-callback': () => done(null),
          });
          api.execute(widget);
        } catch {
          done(null);
        }
      });
      // No answer in time: Turnstile cannot be reached, like a send that times out.
      return withTimeout(check, { failure: 'unavailable' });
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
