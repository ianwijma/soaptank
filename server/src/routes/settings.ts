import { Hono } from 'hono';
import type { AuthConfig } from '../config';
import type { Connection } from '../db';
import { readJsonObject } from '../json-body';
import { settings } from '../schema';
import { SETTINGS, isSettingName, setSetting, validSettingValue } from '../settings';
import { requireAction, type ActorEnv } from './permission';
import { readSession, requireSession } from './session';

/**
 * The server settings, for the owner alone (`/moderation/settings`, never cached, from the game's
 * origin only: the guard of `./private.ts` covers the prefix):
 *
 * | Address | Does |
 * | --- | --- |
 * | `GET /moderation/settings` | Every setting: its value, default, bounds and when it last changed |
 * | `PUT /moderation/settings/<name>` with `{ "value": <whole number> }` | Changes one |
 *
 * A change is written to the moderation log (`setting_changed`, target the setting, note "from 10 to
 * 20"), in the same transaction as the change (`setSetting`). UNCONFIRMED: moderators see the entry
 * too, as they see every entry (decision 135).
 */
export interface SettingsRoutesOptions {
  now?: () => number;
  auth?: AuthConfig | null;
}

export function settingsRoutes(connection: Connection, options: SettingsRoutesOptions = {}) {
  const now = options.now ?? Date.now;
  const routes = new Hono<ActorEnv>();
  // Without a login configured the guard answers 503 before these run.
  const auth = options.auth;
  if (!auth) return routes;

  for (const path of ['/moderation/settings', '/moderation/settings/*'])
    routes.use(
      path,
      readSession(connection, now, auth.gameOrigin),
      requireSession,
      requireAction('change_server_settings', auth.ownerDiscordId, now),
    );

  routes.get('/moderation/settings', (c) => {
    const rows = new Map(
      connection.db
        .select()
        .from(settings)
        .all()
        .map((r) => [r.key, r]),
    );
    return c.json({
      settings: Object.entries(SETTINGS).map(([name, definition]) => ({
        name,
        value: rows.get(name)?.value ?? definition.default,
        default: definition.default,
        min: definition.min,
        max: definition.max,
        description: definition.description,
        updatedAt: rows.get(name)?.updatedAt ?? null,
      })),
    });
  });

  routes.put('/moderation/settings/:name', async (c) => {
    const name = c.req.param('name');
    if (!isSettingName(name)) return c.json({ error: 'not_found' }, 404);
    const read = await readJsonObject(c, ['value']);
    if (!read.ok) return read.response;
    const { value } = read.body;
    if (!validSettingValue(name, value)) {
      const { min, max } = SETTINGS[name];
      return c.json(
        { error: 'bad_value', message: `The value is a whole number from ${min} to ${max}.` },
        400,
      );
    }
    setSetting(connection, name, value, c.get('actor').accountId, now());
    return c.json({ name, value });
  });

  return routes;
}
