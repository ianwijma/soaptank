import type { HandleOutcome, HideOutcome } from '../core/workshop-publisher';
import { workshopBaseUrl } from './workshop-client';

/**
 * What a publisher does with their own page: who they are (`GET /me/account`), their tanks with
 * which are hidden (`GET /me/tanks`), hiding or showing one (`PATCH /me/tanks/<id>`) and changing
 * the handle (`PUT /me/handle`). All of it needs a login, so the calls carry the session cookie to
 * the API's origin (`credentials: 'include'`), as the report call does. A player who has not logged
 * in (the menu's pill, `AccountSession`) meets 401 here, and the page is the public page. Nothing here
 * throws; a call that fails in any way answers `null` or an outcome saying so.
 */

/** How long a call may take, in milliseconds. UNCONFIRMED: the read calls' limit. */
const ACCOUNT_TIMEOUT_MS = 8000;

export interface MyAccount {
  id: string;
  handle: string | null;
  /** A banned account cannot hide a tank or change a handle (decision 15). */
  banned: boolean;
}

/** One of the player's own published tanks, as `GET /me/tanks` lists it. */
export interface MyTank {
  id: string;
  name: string;
  hidden: boolean;
  removed: boolean;
}

interface CallOptions {
  baseUrl?: string | null;
  fetch?: typeof fetch;
}

/** A call with the login cookie; `null` when it could not be made or ended badly. */
async function call(
  method: 'GET' | 'PATCH' | 'PUT',
  path: string,
  body: unknown,
  options: CallOptions,
): Promise<{ status: number; json: unknown } | null> {
  const base = options.baseUrl === undefined ? workshopBaseUrl() : options.baseUrl;
  const doFetch = options.fetch ?? globalThis.fetch;
  if (base === null || typeof doFetch !== 'function') return null;
  try {
    const response = await doFetch(new URL(path, base).href, {
      method,
      credentials: 'include',
      mode: 'cors',
      redirect: 'error',
      referrerPolicy: 'no-referrer',
      ...(body === undefined
        ? {}
        : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(ACCOUNT_TIMEOUT_MS),
    });
    let json: unknown = null;
    try {
      json = await response.json();
    } catch {
      // An answer with no body (or one that is not JSON) is still an answer: its status counts.
    }
    return { status: response.status, json };
  } catch {
    return null;
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Who is logged in, or null when nobody is (or the workshop cannot be asked). */
export async function fetchMyAccount(options: CallOptions = {}): Promise<MyAccount | null> {
  const answer = await call('GET', '/me/account', undefined, options);
  if (!answer || answer.status !== 200 || !isRecord(answer.json)) return null;
  const account = answer.json.account;
  if (!isRecord(account) || typeof account.id !== 'string') return null;
  return {
    id: account.id,
    handle: typeof account.handle === 'string' ? account.handle : null,
    banned: account.banned === true,
  };
}

/** The player's own tanks, or null when they cannot be listed. */
export async function fetchMyTanks(options: CallOptions = {}): Promise<MyTank[] | null> {
  const answer = await call('GET', '/me/tanks', undefined, options);
  if (!answer || answer.status !== 200 || !isRecord(answer.json)) return null;
  const list = answer.json.tanks;
  if (!Array.isArray(list)) return null;
  const tanks: MyTank[] = [];
  for (const row of list) {
    if (!isRecord(row) || typeof row.id !== 'string' || typeof row.name !== 'string') continue;
    tanks.push({
      id: row.id,
      name: row.name,
      hidden: row.hidden === true,
      removed: row.removed === true,
    });
  }
  return tanks;
}

/** What a status of the hide call means. */
export function hideOutcomeOf(status: number, hidden: boolean): HideOutcome {
  if (status === 200) return { status: 'done', hidden };
  if (status === 401) return { status: 'login' };
  if (status === 403) return { status: 'refused' };
  if (status === 404) return { status: 'gone' };
  return { status: 'failed' };
}

/** Hides a tank from Browse and the publisher's page, or shows it again. */
export async function setTankHidden(
  id: string,
  hidden: boolean,
  options: CallOptions = {},
): Promise<HideOutcome> {
  const answer = await call('PATCH', `/me/tanks/${encodeURIComponent(id)}`, { hidden }, options);
  return answer ? hideOutcomeOf(answer.status, hidden) : { status: 'failed' };
}

/** What a status and body of the handle call mean. */
export function handleOutcomeOf(status: number, json: unknown, handle: string): HandleOutcome {
  if (status === 200)
    return {
      status: 'changed',
      handle: isRecord(json) && typeof json.handle === 'string' ? json.handle : handle,
    };
  const error = isRecord(json) ? json.error : undefined;
  if (error === 'handle_taken') return { status: 'taken' };
  if (status === 401) return { status: 'login' };
  if (status === 403) return { status: 'refused' };
  if (status === 400 && isRecord(json) && typeof json.message === 'string')
    return { status: 'invalid', message: json.message };
  return { status: 'failed' };
}

/** Changes the handle of the account (decision 121: freely, and unique). */
export async function changeHandle(
  handle: string,
  options: CallOptions = {},
): Promise<HandleOutcome> {
  const answer = await call('PUT', '/me/handle', { handle }, options);
  return answer ? handleOutcomeOf(answer.status, answer.json, handle) : { status: 'failed' };
}
