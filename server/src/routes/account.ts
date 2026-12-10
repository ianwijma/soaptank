import { Hono } from 'hono';
import { softDeleteAccount } from '../accounts';
import type { AuthConfig } from '../config';
import type { Connection } from '../db';
import { readJsonObject } from '../json-body';
import { smallBodyLimit } from '../limits';
import { noCachePurge, purgeQuietly, type CachePurge } from '../purge';
import { purgePathsOfAccount } from '../removal';
import { requireAction, type ActorEnv } from './permission';
import { clearSessionCookie, readSession, requireSession } from './session';

const OWNER_BLOCKED = 'The owner account cannot be deleted from the game.';
const MODERATOR_BLOCKED =
  'A moderator account cannot be deleted. Ask the owner to remove you as a moderator first.';

/**
 * Deleting your own account (`/me/`, behind the guard of `./private.ts`; docs/backend-security.md,
 * section 9, decision 73).
 *
 * | Address | What |
 * | --- | --- |
 * | `POST /me/delete-account` `{}` | A soft delete of the account in the session |
 *
 * Any account may do it, a banned one too (the matrix), except the owner's account and an account
 * that is a moderator (decision 220): `403 owner_cannot_delete` or `403 moderator_cannot_delete`,
 * each with a `message` the game shows. A moderator must be un-appointed first; after that the
 * account may delete itself. It is always a soft delete: the handle is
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

  routes.use('/me/delete-account', readSession(connection, now, auth.gameOrigin), requireSession);

  routes.post(
    '/me/delete-account',
    smallBodyLimit,
    requireAction('log_out_or_delete_own_account', auth.ownerDiscordId, now),
    async (c) => {
      const read = await readJsonObject(c, []);
      if (!read.ok) return read.response;
      const { accountId, grantedRole } = c.get('actor');
      // Decision 220: the owner's account is never deleted from the game, and a moderator is
      // un-appointed first. The granted role counts (not the acting one), so a moderator whose
      // powers are paused or who is banned is still blocked until the owner removes the role.
      if (grantedRole === 'owner')
        return c.json({ error: 'owner_cannot_delete', message: OWNER_BLOCKED }, 403);
      if (grantedRole === 'moderator')
        return c.json({ error: 'moderator_cannot_delete', message: MODERATOR_BLOCKED }, 403);
      const deleted = softDeleteAccount(connection, accountId, now());
      clearSessionCookie(c);
      if (!deleted) return c.json({ error: 'already_deleted' }, 409);
      await purgeQuietly(purge, purgePathsOfAccount(connection, accountId));
      return c.json({ ok: true });
    },
  );

  return routes;
}
