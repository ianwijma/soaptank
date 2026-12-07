import { Hono } from 'hono';
import { databaseAnswers, type Connection } from './db';
import { tankRoutes, type TankRoutesOptions } from './routes/tanks';

/** What a test may hand to the app: today only the clock. The program passes nothing. */
export type AppOptions = TankRoutesOptions;

/**
 * The HTTP app. It is a plain `fetch` handler built from what it is given (the database), so a
 * test calls `app.request(...)` against a throwaway database and the program in `index.ts` hands
 * the same handler to `Bun.serve`. The app keeps nothing in memory between requests: all state is
 * in the one database file (plan, section 4, "Backend").
 */
export function createApp(connection: Connection, options: AppOptions = {}) {
  const app = new Hono();

  // The container's liveness and readiness probe, like the game's own (docs/deployment.md). It
  // also asks the database a question, so a pod whose data file is unusable is not kept in.
  app.get('/healthz', (c) => {
    const ok = databaseAnswers(connection);
    return c.text(ok ? 'ok' : 'database unavailable', ok ? 200 : 503, {
      'Cache-Control': 'no-store',
    });
  });

  // The public reads: open to any site, no login, cacheable (`routes/public.ts`).
  app.route('/', tankRoutes(connection, options));

  // Answers are JSON, and errors never carry a stack or a message from inside the program.
  app.notFound((c) => c.json({ error: 'not_found' }, 404, { 'Cache-Control': 'no-store' }));
  app.onError((error, c) => {
    console.error(error);
    return c.json({ error: 'internal' }, 500, { 'Cache-Control': 'no-store' });
  });

  return app;
}

export type App = ReturnType<typeof createApp>;
