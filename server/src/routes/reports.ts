import { Hono } from 'hono';
import { isReportReason } from '../../../src/game/core/report-reasons';
import type { AuthConfig } from '../config';
import type { Connection } from '../db';
import { fileReport } from '../reports';
import { readJsonObject } from '../json-body';
import { smallBodyLimit } from '../limits';
import { requireAction, type ActorEnv } from './permission';
import { readSession, requireSession } from './session';

/**
 * Filing a report (`/me/reports`, behind a login and never cached: the guard of `./private.ts` sees
 * to that). Reporting needs an account that is not banned (the permission matrix, "Report a tank").
 * A report is a tank, optionally the version looked at, and one of four reasons: no free text
 * anywhere (decision 132), so there is nothing here to filter or to show as markup.
 */
export interface ReportRoutesOptions {
  now?: () => number;
  auth?: AuthConfig | null;
}

const ID_SHAPE = /^[A-Za-z0-9_-]{1,64}$/;
const WHOLE_NUMBER = /^[1-9]\d{0,8}$/;

export function reportRoutes(connection: Connection, options: ReportRoutesOptions = {}) {
  const now = options.now ?? Date.now;
  const routes = new Hono<ActorEnv>();
  // Without a login configured the guard answers 503 before these run.
  const auth = options.auth;
  if (!auth) return routes;

  routes.use('/me/reports', readSession(connection, now, auth.gameOrigin), requireSession);

  routes.post(
    '/me/reports',
    smallBodyLimit,
    requireAction('report_tank', auth.ownerDiscordId, now),
    async (c) => {
      const read = await readJsonObject(c, ['tankId', 'version', 'reason']);
      if (!read.ok) return read.response;
      const { tankId, version, reason } = read.body;
      const bad = (message: string) => c.json({ error: 'bad_body', message }, 400);
      if (typeof tankId !== 'string' || !ID_SHAPE.test(tankId))
        return bad('"tankId" is the id of a tank.');
      if (
        version !== undefined &&
        version !== null &&
        !(Number.isInteger(version) && WHOLE_NUMBER.test(String(version)))
      )
        return bad('"version" is a whole number from 1, or left out.');
      if (!isReportReason(reason)) return bad('"reason" is one of the four reasons of the list.');

      const result = fileReport(connection, {
        reporterId: c.get('actor').accountId,
        tankId,
        version: typeof version === 'number' ? version : null,
        reason,
        now: now(),
      });
      if (result.ok) return c.json({ ok: true, id: result.id }, 201);
      if (result.error === 'not_found') return c.json({ error: 'not_found' }, 404);
      if (result.error === 'rate_limited')
        return c.json({ error: 'rate_limited' }, 429, {
          'Retry-After': String(result.retryAfterSeconds),
        });
      return c.json(
        { error: result.error },
        result.error === 'own_tank' || result.error === 'report_blocked' ? 403 : 409,
      );
    },
  );

  return routes;
}
