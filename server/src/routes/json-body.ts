import type { Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';

/**
 * The body of the small requests (docs/backend-security.md, section 5: "4 KB for the rest"). The
 * size is checked before the body is read, then the body must be one JSON object that has only the
 * fields the route knows: a client cannot slip in `role`, `author` or anything else.
 */

/** UNCONFIRMED starting value from the security design. */
export const MAX_SMALL_BODY_BYTES = 4096;

export const smallBodyLimit = bodyLimit({
  maxSize: MAX_SMALL_BODY_BYTES,
  onError: (c) => c.json({ error: 'too_large' }, 413, { 'Cache-Control': 'no-store' }),
});

/** The fields of the body, or the answer to send (400 `bad_body`). */
export async function readJsonObject(
  c: Context,
  known: readonly string[],
): Promise<{ ok: true; body: Record<string, unknown> } | { ok: false; response: Response }> {
  const bad = (message: string) => ({
    ok: false as const,
    response: c.json({ error: 'bad_body', message }, 400),
  });
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return bad('The body must be JSON.');
  }
  if (typeof body !== 'object' || body === null || Array.isArray(body))
    return bad('The body must be one JSON object.');
  for (const key of Object.keys(body))
    if (!known.includes(key)) return bad(`"${key}" is not a field of this request.`);
  return { ok: true, body: body as Record<string, unknown> };
}
