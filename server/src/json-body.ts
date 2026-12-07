import type { Context } from 'hono';

/**
 * Reads the JSON body of a request that changes something (docs/backend-security.md, section 5):
 * an object, and only the fields the route names. A field the route does not know is refused, so a
 * client cannot slip in `owner`, `tier` or `role`. Never throws.
 *
 * The answer is the object, or the refusal to send back (400 with a short `error`).
 */
export async function readJsonObject(
  c: Context,
  allowed: readonly string[],
): Promise<{ ok: true; body: Record<string, unknown> } | { ok: false; response: Response }> {
  const refuse = (error: string, message: string) => ({
    ok: false as const,
    response: c.json({ error, message }, 400),
  });
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return refuse('bad_json', 'The request body is not JSON.');
  }
  if (typeof body !== 'object' || body === null || Array.isArray(body))
    return refuse('bad_json', 'The request body must be a JSON object.');
  for (const name of Object.keys(body)) {
    if (!allowed.includes(name)) return refuse('unknown_field', `"${name}" is not a field here.`);
  }
  return { ok: true, body: body as Record<string, unknown> };
}
