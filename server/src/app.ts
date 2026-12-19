import { Hono } from 'hono';
import { AddressCounters } from './auth/address-limit';
import type { AuthConfig, FeedbackConfig } from './config';
import type { Connection } from './db';
import { healthWatcher } from './health';
import { reportError } from './monitoring';
import { accountRoutes } from './routes/account';
import { authRoutes } from './routes/auth';
import { discordRoutes, type DiscordRoutesOptions } from './routes/discord';
import { existsRoutes } from './routes/exists';
import { feedbackRoutes, type FeedbackRoutesOptions } from './routes/feedback';
import { libraryRoutes } from './routes/library';
import { subscriptionRoutes } from './routes/subscriptions';
import { meRoutes } from './routes/me';
import { moderationRoutes } from './routes/moderation';
import { moderationOwnerRoutes } from './routes/moderation-owner';
import { moderationUserRoutes } from './routes/moderation-users';
import { PRIVATE_PREFIXES, privateGuard } from './routes/private';
import type { CachePurge } from './purge';
import { requestLog } from './request-log';
import { ownTankRoutes } from './routes/own-tanks';
import { packRoutes } from './routes/packs';
import { publishRoutes } from './routes/publish';
import { publisherRoutes } from './routes/publishers';
import { reportRoutes } from './routes/reports';
import { settingsRoutes } from './routes/settings';
import { useRoutes } from './routes/uses';
import { tankRoutes, type TankRoutesOptions } from './routes/tanks';

/**
 * What the app is given besides the database: the clock (a test hands in a fixed one) and the login
 * configuration (`null` or left out: no login, the addresses behind it answer 503).
 */
export interface AppOptions extends TankRoutesOptions {
  auth?: AuthConfig | null;
  /** How the server calls Discord: a test hands in a fake Discord, the program uses `fetch`. */
  discordFetch?: DiscordRoutesOptions['discordFetch'];
  /** How cached addresses are forgotten after a removal. Left out: nothing is purged. */
  purge?: CachePurge;
  /** `SOAPTANK_BEHIND_CLOUDFLARE` also without a login, for the feedback limit (decision 197). */
  behindCloudflare?: boolean;
  /** The feedback route's secrets; left out or `null`: `POST /api/feedback` answers 503. */
  feedback?: FeedbackConfig | null;
  /** How the feedback route calls Turnstile and GitHub: a test hands in a fake. */
  feedbackFetch?: FeedbackRoutesOptions['feedbackFetch'];
  /** The backend's own version for the feedback labels: a test hands in another. */
  feedbackVersion?: string;
}

/**
 * The HTTP app. It is a plain `fetch` handler built from what it is given (the database), so a
 * test calls `app.request(...)` against a throwaway database and the program in `index.ts` hands
 * the same handler to `Bun.serve`. The app keeps nothing in memory between requests: all state is
 * in the one database file (plan, section 4, "Backend").
 */
export function createApp(connection: Connection, options: AppOptions = {}) {
  const app = new Hono();

  // One log line per request, `/healthz` and unknown addresses included (`request-log.ts`). First of
  // all, so it sees every answer and times the whole request.
  app.use('*', requestLog());

  // The container's liveness and readiness probe, like the game's own (docs/deployment.md). It
  // also asks the database a question, so a pod whose data file is unusable is not kept in.
  const healthy = healthWatcher(connection);
  app.get('/healthz', (c) => {
    const ok = healthy();
    return c.text(ok ? 'ok' : 'database unavailable', ok ? 200 : 503, {
      'Cache-Control': 'no-store',
    });
  });

  // Everything behind a login: CORS for the game's origin alone, checks on every change, never
  // cached (`routes/private.ts`). First of all the routes: Hono runs middleware only on the routes
  // added after it, so every route that is later added to these prefixes sits behind it.
  const guard = privateGuard(options.auth ?? null);
  for (const prefix of PRIVATE_PREFIXES) app.use(prefix, guard).use(`${prefix}/*`, guard);

  // The routes behind it (`routes/discord.ts`, `routes/auth.ts`, `routes/me.ts`). The per-address
  // counters are the one thing this process keeps in memory (docs/backend-security.md, section 6).
  const counters = new AddressCounters();
  app.route('/', discordRoutes(connection, options.auth ?? null, counters, options));
  app.route('/', authRoutes(connection, options));
  app.route('/', meRoutes(connection, options));
  app.route('/', accountRoutes(connection, options));
  app.route('/', reportRoutes(connection, options));
  app.route('/', moderationRoutes(connection, options));
  app.route('/', moderationOwnerRoutes(connection, options));
  app.route('/', moderationUserRoutes(connection, options));
  app.route('/', settingsRoutes(connection, options));
  app.route('/', useRoutes(connection, counters, options));
  app.route('/', publishRoutes(connection, options));
  app.route('/', ownTankRoutes(connection, options));
  app.route('/', libraryRoutes(connection, options));
  app.route('/', subscriptionRoutes(connection, options));
  app.route('/', packRoutes(connection));

  // The feedback report: no login, the game's origin alone, never cached (`routes/feedback.ts`).
  app.route('/', feedbackRoutes(connection, options));

  // The public reads: open to any site, no login, cacheable (`routes/public.ts`).
  app.route('/', tankRoutes(connection, options));
  app.route('/', existsRoutes(connection));
  app.route('/', publisherRoutes(connection));

  // Answers are JSON, and errors never carry a stack or a message from inside the program.
  app.notFound((c) => c.json({ error: 'not_found' }, 404, { 'Cache-Control': 'no-store' }));
  app.onError((error, c) => {
    // Method and path only: never the query, a header, the body, a cookie or an address.
    reportError('request_failed', error, { method: c.req.method, path: c.req.path });
    return c.json({ error: 'internal' }, 500, { 'Cache-Control': 'no-store' });
  });

  return app;
}

export type App = ReturnType<typeof createApp>;
