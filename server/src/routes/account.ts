import { Hono } from 'hono';
import { softDeleteAccount } from '../accounts';
import type { AuthConfig } from '../config';
import { deriveKeys } from '../crypto';
import type { Connection } from '../db';
import { readJsonObject } from '../json-body';
import { smallBodyLimit } from '../limits';
import { noCachePurge, purgeQuietly, type CachePurge } from '../purge';
import { purgePathsOfAccount } from '../removal';
import { requireAction, type ActorEnv } from './permission';
import { clearSessionCookie, readSession, requireSession } from './session';

/**
 * Deleting your own account (`/me/`, behind the guard of `./private.ts`; docs/backend-security.md,
 * section 9, decision 73).
 *
 * | Address | What |
 * | --- | --- |
 * | `POST /me/delete-account` `{}` | A soft delete of the account in the session |
 *
 * Any account may do it, a banned one too (the matrix). It is always a soft delete: the handle is
 * released at once, every session ends (this one too, its cookie is cleared), the tanks stay under
 * "deleted user", and a later login with the same Discord id brings everything back (`loginAccount`).
 * The addresses of the account's tanks are purged, as for a removal. The account is the one in the
 * session: nothing in the request names another.
 */
export interface AccountRoutesOptions {
  now?: () => number;
  auth?: AuthConfig | null;
  purge?: CachePurge;
}

export function accountRoutes(connection: Connection, options: AccountRoutesOptions = {}) {
  const now = options.now ?? Date.now;
  const purge = options.purge ?? noCachePurge;
  const routes = new Hono<ActorEnv>();
  const auth = options.auth;
  if (!auth) return routes;
  const keys = deriveKeys(auth.secret);

  routes.use('/me/delete-account', readSession(connection, now, auth.gameOrigin), requireSession);

  routes.post(
    '/me/delete-account',
    smallBodyLimit,
    requireAction('log_out_or_delete_own_account', auth.ownerDiscordId, now),
    async (c) => {
      const read = await readJsonObject(c, []);
      if (!read.ok) return read.response;
      const accountId = c.get('actor').accountId;
      const deleted = softDeleteAccount(connection, keys, accountId, now());
      clearSessionCookie(c);
      if (!deleted) return c.json({ error: 'already_deleted' }, 409);
      await purgeQuietly(purge, purgePathsOfAccount(connection, accountId));
      return c.json({ ok: true });
    },
  );

  return routes;
}
