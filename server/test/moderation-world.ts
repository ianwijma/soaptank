import { afterEach } from 'bun:test';
import { createApp } from '../src/app';
import type { Connection } from '../src/db';
import type { CachePurge } from '../src/purge';
import { SESSION_COOKIE_FULL_NAME } from '../src/routes/session';
import { startSession } from '../src/sessions';
import { NOW, TEST_AUTH, addUser, throwawayDatabase } from './helpers';

/**
 * A world for the tests of reports and moderation: a throwaway database, a clock the test moves,
 * a cache purge that records what it is asked, accounts with sessions, and calls made the way the
 * game makes them (its cookie, its origin, a JSON body).
 */
export const GAME = TEST_AUTH.gameOrigin;
export const OWNER_DISCORD_ID = TEST_AUTH.ownerDiscordId;

const open: Connection[] = [];
export function closeWorldsAfterEach() {
  afterEach(() => {
    for (const connection of open.splice(0)) connection.close();
  });
}

export type Who = { cookie: string; userId: string } | null;

export function moderationWorld() {
  const connection = throwawayDatabase();
  open.push(connection);
  const clock = { now: NOW };
  const purged: string[][] = [];
  const purge: CachePurge & { failWith?: Error } = {
    purge: async (paths) => {
      if (purge.failWith) throw purge.failWith;
      purged.push([...paths]);
    },
  };
  const app = createApp(connection, { now: () => clock.now, auth: TEST_AUTH, purge });

  /** An account with a session. */
  const login = (values: Parameters<typeof addUser>[1] = {}, twoStep = true) => {
    const userId = addUser(connection, values);
    const { id } = startSession(connection, userId, twoStep, NOW);
    return { userId, cookie: `${SESSION_COOKIE_FULL_NAME}=${id}` };
  };
  const owner = () => login({ discordId: OWNER_DISCORD_ID, handle: 'the-owner' });
  let moderators = 0;
  const moderator = (handle = `mod${++moderators}`) =>
    login({ discordId: `mod-${handle}`, handle, role: 'moderator' });

  const headers = (as: Who, extra: Record<string, string> = {}) => ({
    'Content-Type': 'application/json',
    Origin: GAME,
    ...(as ? { Cookie: as.cookie } : {}),
    ...extra,
  });
  const post = (as: Who, path: string, body: unknown = {}, extra: Record<string, string> = {}) =>
    app.request(path, {
      method: 'POST',
      headers: headers(as, extra),
      body: typeof body === 'string' ? body : JSON.stringify(body),
    });
  const get = (as: Who, path: string) =>
    app.request(path, { headers: as ? { Cookie: as.cookie, Origin: GAME } : { Origin: GAME } });

  return { connection, clock, purged, purge, app, login, owner, moderator, post, get };
}
