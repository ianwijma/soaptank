import { Hono, type Context } from 'hono';
import type { AuthConfig } from '../config';
import type { Connection } from '../db';
import { readJsonObject } from '../json-body';
import { tankBodyLimit } from '../limits';
import {
  addToLibrary,
  cleanKeptMark,
  cleanLibraryName,
  cleanRemixMark,
  type KeptMark,
  type RemixMark,
  libraryCodeProblem,
  listLibrary,
  removeFromLibrary,
  replaceInLibrary,
} from '../library';
import { requireAction, type ActorEnv } from './permission';
import { readSession, requireSession } from './session';

/**
 * The account library (`/me/library`, behind a login, never cached; plan G, "Library"):
 *
 * | Address | Body | Does |
 * | --- | --- | --- |
 * | `GET /me/library` | | The account's private tanks, newest first |
 * | `POST /me/library` | `{ name, code, kept? }` | Adds one tank; `201` with it, `409 library_full` at the limit |
 * | `PUT /me/library/<id>` | `{ name, code, kept? }` | Replaces one of the account's own tanks, keeping its id; `createdAt` becomes the time of the change; `404` for a tank that is not theirs |
 * | `DELETE /me/library/<id>` | | Deletes one of the account's own tanks |
 *
 * `kept` is `{ maker, build }`: the mark of a tank kept from a removed workshop tank (decisions 208
 * and 210), the maker's name as plain text and the identity (32 hex characters) of the build it was
 * kept with. It is only carried: listed with the tank, stored when sent, and a `PUT` without it
 * leaves the stored mark as it is. A mark in any other shape is `400 bad_kept`.
 *
 * `remixOf` is the remix mark (decisions 69 to 85): `{ kind: 'builtin', id }` for a built-in tank
 * (the id must be a real built-in id), or `{ kind: 'workshop', id, version, name }` for a workshop
 * tank (the exact version remixed and its name then). Handled like `kept`: listed with the tank,
 * stored when sent, kept by a `PUT` without it. Any other shape is `400 bad_remix`.
 *
 * One tank to a request, so a request weighs what any request that carries a tank weighs
 * (`tankBodyLimit`); the game sends its tanks one after the other. The account is the one in the
 * session, never a field of the request. A banned account may use all of them (the matrix: it may
 * own a library). The game keeps its library and this one in step (decision 168).
 */
export interface LibraryRoutesOptions {
  now?: () => number;
  auth?: AuthConfig | null;
}

const ID = /^[A-Za-z0-9_-]{1,64}$/;

export function libraryRoutes(connection: Connection, options: LibraryRoutesOptions = {}) {
  const now = options.now ?? Date.now;
  const routes = new Hono<ActorEnv>();
  // Without a login configured the guard answers 503 before these run.
  const auth = options.auth;
  if (!auth) return routes;

  // Hono matches `/me/library/*` on `/me/library` too: one registration, one session lookup.
  routes.use('/me/library/*', readSession(connection, now, auth.gameOrigin), requireSession);
  const mayUse = requireAction('own_library', auth.ownerDiscordId, now);

  routes.get('/me/library', mayUse, (c) =>
    c.json({ tanks: listLibrary(connection, c.get('actor').accountId) }),
  );

  /** The name and the code of a request, checked; or the answer that refuses it. */
  async function readTank(c: Context<ActorEnv>) {
    const read = await readJsonObject(c, ['name', 'code', 'kept', 'remixOf']);
    if (!read.ok) return { response: read.response };
    const name = cleanLibraryName(read.body.name);
    if (name === null)
      return {
        response: c.json(
          { error: 'bad_name', field: 'name', message: 'A tank needs a name.' },
          400,
        ),
      };
    const problem = libraryCodeProblem(read.body.code);
    if (problem !== null)
      return {
        response: c.json({ error: 'bad_code', field: 'code', message: problem }, 400),
      };
    // The mark of a tank kept from a removed workshop tank (decisions 208, 210): optional, and
    // refused when it is not what the game writes.
    let kept: KeptMark | undefined;
    if (read.body.kept !== undefined) {
      const mark = cleanKeptMark(read.body.kept);
      if (mark === null)
        return {
          response: c.json(
            {
              error: 'bad_kept',
              field: 'kept',
              message: 'The mark needs a maker and a build identity.',
            },
            400,
          ),
        };
      kept = mark;
    }
    // The remix mark (decisions 69 to 85): optional, and refused when it is not what the game writes.
    let remixOf: RemixMark | undefined;
    if (read.body.remixOf !== undefined) {
      const mark = cleanRemixMark(read.body.remixOf);
      if (mark === null)
        return {
          response: c.json(
            {
              error: 'bad_remix',
              field: 'remixOf',
              message:
                'The remix mark needs a built-in id, or a workshop tank id, version and name.',
            },
            400,
          ),
        };
      remixOf = mark;
    }
    return {
      tank: {
        name,
        code: read.body.code as string,
        ...(kept ? { kept } : {}),
        ...(remixOf ? { remixOf } : {}),
      },
    };
  }

  routes.post('/me/library', mayUse, tankBodyLimit(), async (c) => {
    const read = await readTank(c);
    if (!read.tank) return read.response;
    const result = addToLibrary(connection, c.get('actor').accountId, read.tank, now());
    if (!result.ok)
      return c.json({ error: 'library_full', message: 'The account library is full.' }, 409);
    return c.json(result.tank, 201);
  });

  routes.put('/me/library/:id', mayUse, tankBodyLimit(), async (c) => {
    const id = c.req.param('id');
    if (!ID.test(id)) return c.json({ error: 'not_found' }, 404);
    const read = await readTank(c);
    if (!read.tank) return read.response;
    const tank = replaceInLibrary(connection, c.get('actor').accountId, id, read.tank, now());
    if (!tank) return c.json({ error: 'not_found' }, 404);
    return c.json(tank);
  });

  routes.delete('/me/library/:id', mayUse, (c) => {
    const id = c.req.param('id');
    if (!ID.test(id) || !removeFromLibrary(connection, c.get('actor').accountId, id))
      return c.json({ error: 'not_found' }, 404);
    return c.json({ ok: true });
  });

  return routes;
}
