import type { Context } from 'hono';
import { createMiddleware } from 'hono/factory';
import { logEvent } from './monitoring';
import type { SessionVariables } from './routes/session';

/**
 * The request log (docs/backend-security.md, section 9): "Logged per request: time, method, path,
 * status, duration, account id if logged in." One line for every request, written when the answer
 * is made, with exactly these fields:
 *
 *   `time` (the log line's own), `method`, `path`, `status`, `durationMs` and `accountId`.
 *
 * Nothing else is ever put in it: not the query (it may hold a tank code, a login `code` or
 * `state`), a header, a cookie, a body, a token, a Discord id, a name or a client address
 * (decision 76). The log is never the place an address goes. Elsewhere the program touches an
 * address in three ways: the in-memory counters of `auth/address-limit.ts`; since the feedback
 * route, a keyed hash of it in the `feedback_hits` table (decision 86); and the address itself,
 * sent to Cloudflare Turnstile as `remoteip` when `SOAPTANK_BEHIND_CLOUDFLARE` is true
 * (`routes/feedback.ts`). `accountId` is the account's internal id, and only on a request that is
 * logged in: it comes from the session the routes behind a login have already read
 * (`routes/session.ts`), so a public route never reads a session for the log's sake. A request with
 * no session, or one that ran out, has no `accountId` at all.
 */
export const REQUEST_EVENT = 'request';

/** The request log's own variable: an account that a route knows is logged in without `readSession`. */
interface NotedAccount {
  loggedAccountId?: string;
}

/**
 * For the routes behind a login that find the account by themselves (log out, the end of a
 * login): tells the log whose request this is. Everything that reads the session with
 * `readSession` is known to the log already.
 */
export function noteAccount(c: Context, accountId: string): void {
  c.set('loggedAccountId', accountId);
}

export function requestLog() {
  return createMiddleware<{ Variables: Partial<SessionVariables> & NotedAccount }>(
    async (c, next) => {
      const started = performance.now();
      let status = 500;
      try {
        await next();
        status = c.res.status;
      } finally {
        try {
          const accountId = c.get('session')?.account.id ?? c.get('loggedAccountId');
          logEvent('info', REQUEST_EVENT, {
            method: c.req.method,
            // The path only: `c.req.path` stops before the query.
            path: c.req.path,
            status,
            durationMs: Math.round(performance.now() - started),
            ...(accountId === undefined ? {} : { accountId }),
          });
        } catch {
          // A broken log must not turn a request into a failure.
        }
      }
    },
  );
}
