import { Hono, type Context } from 'hono';
import type { AuthConfig } from '../config';
import type { Connection } from '../db';
import { tankBodyLimit } from '../limits';
import { readJsonObject } from '../json-body';
import { can } from '../permissions';
import {
  publishNewTank,
  publishNewVersion,
  publishesToday,
  secondsToMidnight,
  type PublishFailure,
  type Published,
} from '../publishing';
import { cleanRemixMark, type RemixMark } from '../library';
import { getSetting } from '../settings';
import { checkTankCode } from '../tank-submission';
import { checkChangeNote, checkHandle, checkTankName } from '../text-rules';
import { requireAction, type ActorEnv } from './permission';
import { readSession, requireSession } from './session';

/**
 * Publishing (plan G, "Publishing and versions"; decisions 120 to 126, 137). Behind a login, from
 * the game's origin only, never cached (`/me/`, the guard of `./private.ts`):
 *
 * | Address | Body | Does |
 * | --- | --- | --- |
 * | `POST /me/tanks` | `{ name, code, changeNote?, handle?, remixOf?, termsVersion? }` | Publishes a new tank, version 1 |
 * | `POST /me/tanks/<id>/versions` | `{ code, changeNote?, termsVersion? }` | Adds a version to a tank of the account |
 *
 * `termsVersion` (decision 95) is the terms version the publisher saw: 1 to 32 of `[0-9A-Za-z.-]`,
 * stored on the version row, never in public reads. Absent (an older game) is stored as null; any
 * other value is `400 bad_terms_version`.
 *
 * - **Who.** A logged-in account that is not banned (`publish_own_tank`). The owner of a tank is
 *   the account in the session, never a field of the request, and a request with a field the route
 *   does not know is refused.
 * - **The tank.** The code is checked with the shared validation and stats (`tank-submission.ts`):
 *   the tier, the stats and the two role marks come from the code alone, so the request has no
 *   fields for them. At least one role must be marked (decision 120): the check refuses a code with
 *   none. A refused tank is refused whole.
 * - **Text.** The name (up to 24 characters, decision 123) belongs to the tank and never changes
 *   (decision 109), so a new version takes no name. The note is up to 140. Both, and the handle,
 *   follow `text-rules.ts`; a name or handle that hits the filter is refused on the spot
 *   (decision 137).
 * - **Handle.** Picked with the first publish (up to 32 characters, spaces allowed, unique,
 *   decision 121): `handle` is required while the account has none and refused once it has one
 *   (it is changed on its own address, `PUT /me/handle`).
 * - **Remix.** `remixOf` (the same mark as the library's, `cleanRemixMark`) is set only with the first
 *   publish and never changed by a version; a workshop original must exist (a removed one counts,
 *   and so must its version), else `400 bad_remix`.
 * - **Cap.** The `publishes-per-day` setting (10, decision 125) counts tanks and versions together
 *   per account in the UTC day. A refusal is `429` with `Retry-After` (seconds to midnight UTC).
 *   UNCONFIRMED: "a day" is read as the UTC calendar day, as the use counts' days are.
 *
 * The answer is `201` with the tank's id and version; the game goes to the tank's page (decision
 * 126) and builds the address from the id itself.
 */
export interface PublishRoutesOptions {
  now?: () => number;
  auth?: AuthConfig | null;
}

export function publishRoutes(connection: Connection, options: PublishRoutesOptions = {}) {
  const now = options.now ?? Date.now;
  const routes = new Hono<ActorEnv>();
  // Without a login configured the guard answers 503 before these run.
  const auth = options.auth;
  if (!auth) return routes;

  for (const path of ['/me/tanks', '/me/tanks/*'])
    routes.use(path, readSession(connection, now, auth.gameOrigin), requireSession);
  const mayPublish = requireAction('publish_own_tank', auth.ownerDiscordId, now);

  /** The terms version the game says the publisher saw (decision 95): absent is null (an older game). */
  const checkTermsVersion = (
    raw: unknown,
  ): { ok: true; value: string | null } | { ok: false; message: string } =>
    raw === undefined
      ? { ok: true, value: null }
      : typeof raw === 'string' && /^[0-9A-Za-z.-]{1,32}$/.test(raw)
        ? { ok: true, value: raw }
        : {
            ok: false,
            message: 'The terms version is 1 to 32 letters, digits, dots or dashes.',
          };

  /** The cap now in force, and today's publishes: refused at once when used up. */
  const capFor = (accountId: string) => {
    const perDay = getSetting(connection, 'publishes-per-day');
    return { perDay, used: publishesToday(connection.db, accountId, now()) };
  };

  const refuse = (
    c: Context,
    status: 400 | 403 | 404 | 409,
    error: string,
    message: string,
    field?: string,
  ) => c.json({ error, message, ...(field ? { field } : {}) }, status);

  function answer(c: Context, result: PublishFailure | Published) {
    if (result.ok)
      return c.json(
        {
          id: result.id,
          name: result.name,
          version: result.version,
          publishedAt: result.publishedAt,
          publisher: { handle: result.publisherHandle },
          publishesLeftToday: result.publishesLeftToday,
        },
        201,
      );
    switch (result.error) {
      case 'daily_cap':
        return c.json(
          {
            error: 'daily_cap',
            message: 'You have published as much as is allowed today. Try again tomorrow (UTC).',
            retryAfterSeconds: result.retryAfterSeconds,
          },
          429,
          { 'Retry-After': String(result.retryAfterSeconds) },
        );
      case 'handle_required':
        return refuse(c, 400, 'handle_required', 'Pick a handle to publish with.', 'handle');
      case 'handle_already_set':
        return refuse(
          c,
          400,
          'handle_already_set',
          'This account has a handle already. Change it on its own address.',
          'handle',
        );
      case 'handle_taken':
        return refuse(c, 409, 'handle_taken', 'Someone else has this handle.', 'handle');
      case 'bad_remix':
        return refuse(
          c,
          400,
          'bad_remix',
          'The workshop tank this remixes is not there.',
          'remixOf',
        );
      case 'not_found':
        return refuse(c, 404, 'not_found', 'There is no such tank.');
      case 'not_yours':
        return refuse(c, 403, 'forbidden', 'Only the publisher can add a version.');
      case 'removed':
        return refuse(c, 403, 'removed', 'This tank was removed.');
    }
  }

  /** The cap check that comes first, so an account at its cap costs the server nothing more. */
  function capped(c: Context, accountId: string) {
    const { perDay, used } = capFor(accountId);
    if (used < perDay) return null;
    return answer(c, {
      ok: false,
      error: 'daily_cap',
      retryAfterSeconds: secondsToMidnight(now()),
    });
  }

  routes.post('/me/tanks', mayPublish, tankBodyLimit(), async (c) => {
    const accountId = c.get('actor').accountId;
    const early = capped(c, accountId);
    if (early) return early;
    const read = await readJsonObject(c, [
      'name',
      'code',
      'changeNote',
      'handle',
      'remixOf',
      'termsVersion',
    ]);
    if (!read.ok) return read.response;
    const { body } = read;
    const terms = checkTermsVersion(body.termsVersion);
    if (!terms.ok) return refuse(c, 400, 'bad_terms_version', terms.message, 'termsVersion');

    // The remix mark (decisions 71, 79, 83): set once, here, at the first publish.
    let remixOf: RemixMark | undefined;
    if (body.remixOf !== undefined) {
      const mark = cleanRemixMark(body.remixOf);
      if (mark === null)
        return refuse(
          c,
          400,
          'bad_remix',
          'The remix mark needs a built-in id, or a workshop tank id, version and name.',
          'remixOf',
        );
      remixOf = mark;
    }

    const name = checkTankName(body.name);
    if (!name.ok) return refuse(c, 400, name.error, name.message, name.field);
    const note = checkChangeNote(body.changeNote);
    if (!note.ok) return refuse(c, 400, note.error, note.message, note.field);
    let handle: string | undefined;
    if (body.handle !== undefined) {
      // Picking a handle is its own action in the matrix, though it is the same cell today.
      if (!can(c.get('actor'), 'pick_handle'))
        return refuse(c, 403, 'forbidden', 'This account may not pick a handle.');
      const checked = checkHandle(body.handle);
      if (!checked.ok) return refuse(c, 400, checked.error, checked.message, checked.field);
      handle = checked.value;
    }
    const tank = checkTankCode(body.code);
    if (!tank.ok) return refuse(c, 400, 'bad_tank', tank.error, 'code');

    const { perDay } = capFor(accountId);
    return answer(
      c,
      publishNewTank(connection, {
        ownerId: accountId,
        tank: tank.tank,
        changeNote: note.value,
        termsVersion: terms.value,
        now: now(),
        perDay,
        name: name.value,
        handle,
        remixOf,
      }),
    );
  });

  routes.post('/me/tanks/:id/versions', mayPublish, tankBodyLimit(), async (c) => {
    const accountId = c.get('actor').accountId;
    const id = c.req.param('id');
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(id))
      return refuse(c, 404, 'not_found', 'There is no such tank.');
    const early = capped(c, accountId);
    if (early) return early;
    // `name` is not here: the name of a published tank is permanent (decision 109).
    const read = await readJsonObject(c, ['code', 'changeNote', 'termsVersion']);
    if (!read.ok) return read.response;
    const { body } = read;
    const terms = checkTermsVersion(body.termsVersion);
    if (!terms.ok) return refuse(c, 400, 'bad_terms_version', terms.message, 'termsVersion');

    const note = checkChangeNote(body.changeNote);
    if (!note.ok) return refuse(c, 400, note.error, note.message, note.field);
    const tank = checkTankCode(body.code);
    if (!tank.ok) return refuse(c, 400, 'bad_tank', tank.error, 'code');

    const { perDay } = capFor(accountId);
    return answer(
      c,
      publishNewVersion(connection, {
        ownerId: accountId,
        tank: tank.tank,
        changeNote: note.value,
        termsVersion: terms.value,
        now: now(),
        perDay,
        tankId: id,
      }),
    );
  });

  return routes;
}
