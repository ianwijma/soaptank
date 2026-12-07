import { createMiddleware } from 'hono/factory';
import { actorOf, can, type Action, type Actor } from '../permissions';
import type { SessionVariables } from './session';

/** What a route behind `requireAction` can read: the session and who is acting. */
export type ActorEnv = { Variables: SessionVariables & { actor: Actor } };

/**
 * The check that goes in front of a route that does something (docs/backend-security.md, section
 * 4). It needs `readSession` before it. It answers:
 *
 * It is for routes that need an account. It cannot guard what the matrix allows without a login
 * (`browse`, `send_use_counts`): with no session it always answers 401, so such a route (the use
 * count) reads the session itself and uses `can(actor | null, ...)`.
 *
 * - 401 `not_logged_in` with no session;
 * - 403 `banned` for a banned account the matrix says no to;
 * - 403 `powers_paused` when a moderator or the owner is refused only because their two-step login
 *   is off or their login is more than 7 days old (the game offers the login again);
 * - 403 `forbidden` for any other "no".
 *
 * The account is the one in the session. A route that works on "own" things uses
 * `c.get('actor').accountId`, never an id from the request; a route that works on another account
 * also asks `mayActOn`.
 */
export function requireAction(action: Action, ownerDiscordId: string, now: () => number) {
  return createMiddleware<ActorEnv>(async (c, next) => {
    const session = c.get('session');
    if (!session) return c.json({ error: 'not_logged_in' }, 401);
    const actor = actorOf(session, ownerDiscordId, now());
    if (!can(actor, action)) {
      // Whether the same action would have been allowed with the powers of the granted role.
      const error = actor.banned
        ? 'banned'
        : actor.pausedBecause !== null && can({ ...actor, role: actor.grantedRole }, action)
          ? 'powers_paused'
          : 'forbidden';
      return c.json(
        error === 'powers_paused' ? { error, because: actor.pausedBecause } : { error },
        403,
      );
    }
    c.set('actor', actor);
    await next();
  });
}
