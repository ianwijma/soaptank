import type { ReportReason } from '../core/workshop-tank';
import { workshopBaseUrl } from './workshop-client';

/**
 * Reporting a tank (decision 132: four reasons, no text). The one call of the game's workshop that
 * needs a login: `POST /me/reports` with the session cookie (`server/src/routes/reports.ts`). A
 * player who has not logged in (the menu's pill) meets 401, "log in first". Nothing here is ever
 * thrown: the page is told what happened in a word it can put into a sentence.
 */
export type ReportOutcome =
  /** The report is filed. */
  | { status: 'sent' }
  /** There is no login (401, or one that ended): reporting needs one. */
  | { status: 'login' }
  /** The account may not report (a ban, a report block, or the tank is the player's own). */
  | { status: 'refused' }
  /** The tank is gone (it was removed) or never was. */
  | { status: 'gone' }
  /** This tank was reported by this account already and the report is open. */
  | { status: 'again' }
  /** Too many reports today. */
  | { status: 'limit' }
  /** The workshop could not be reached, or answered badly. */
  | { status: 'failed' };

/** What a status the server answered with means. */
export function reportOutcome(status: number): ReportOutcome {
  if (status === 201 || status === 200) return { status: 'sent' };
  if (status === 401) return { status: 'login' };
  if (status === 403) return { status: 'refused' };
  if (status === 404) return { status: 'gone' };
  if (status === 409) return { status: 'again' };
  if (status === 429) return { status: 'limit' };
  return { status: 'failed' };
}

/** The sentence for an outcome the page shows. */
export function reportOutcomeText(outcome: ReportOutcome): string {
  switch (outcome.status) {
    case 'sent':
      return 'Thank you. A moderator will look at this tank.';
    case 'login':
      // UNCONFIRMED words. The workshop has no login button of its own: the pill is in the menu.
      return 'Log in from the main menu to report a tank.';
    case 'refused':
      return 'This account cannot report this tank.';
    case 'gone':
      return 'This tank is no longer in the workshop.';
    case 'again':
      return 'You have already reported this tank. A moderator has not looked at it yet.';
    case 'limit':
      return 'You have sent many reports today. Try again tomorrow.';
    case 'failed':
      return "The workshop can't be reached. Try again in a little while.";
  }
}

/** How long the call may take, in milliseconds. UNCONFIRMED: the read calls' limit. */
const REPORT_TIMEOUT_MS = 8000;

/** Files a report of `tankId` (at `version` when the page shows one) for one of the four reasons. */
export async function reportTank(
  tankId: string,
  version: number | null,
  reason: ReportReason,
  options: { baseUrl?: string | null; fetch?: typeof fetch } = {},
): Promise<ReportOutcome> {
  const base = options.baseUrl === undefined ? workshopBaseUrl() : options.baseUrl;
  const doFetch = options.fetch ?? globalThis.fetch;
  if (base === null || typeof doFetch !== 'function') return { status: 'failed' };
  try {
    const response = await doFetch(new URL('/me/reports', base).href, {
      method: 'POST',
      // The one call that carries the login cookie to the API's other origin.
      credentials: 'include',
      mode: 'cors',
      redirect: 'error',
      referrerPolicy: 'no-referrer',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(version === null ? { tankId, reason } : { tankId, version, reason }),
      signal: AbortSignal.timeout(REPORT_TIMEOUT_MS),
    });
    return reportOutcome(response.status);
  } catch {
    return { status: 'failed' };
  }
}
