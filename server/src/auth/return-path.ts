/**
 * Where the game sends a player back to after a login (docs/backend-security.md, section 1, "No
 * open redirect"). `return` is a query value that anybody can write, so it is never trusted: it
 * must be a path of the game's own known areas, and the address that is redirected to is made as a
 * URL from the configured game origin and that path, then checked to still have that origin and
 * that path. Anything else (a full address, `//host`, `@host`, a backslash, `..`, encoded
 * characters, a query, a fragment) falls back to `/`.
 *
 * The known areas are the ones of the plan's address list: `/`, `/editor`, `/library`, `/arena`
 * and `/workshop/...`, and the moderation page, `/moderation` (the login a moderator or the owner
 * must repeat every 7 days ends there). UNCONFIRMED: the segments after them are letters, digits,
 * `_` and `-`, at most four, and a query is not carried (the plan fixes the page addresses, not how
 * a login keeps the rest of the address).
 */
const AREA = /^\/(?:(?:editor|library|arena|workshop|moderation)(?:\/[A-Za-z0-9_-]{1,64}){0,4})?$/;
const MAX_LENGTH = 200;

/** The path to go back to: the asked one if it is a known area, otherwise `/`. */
export function returnPathOf(raw: string | undefined): string {
  if (raw === undefined || raw.length > MAX_LENGTH || !AREA.test(raw)) return '/';
  return raw;
}

/** The address to send the browser to: the game origin and the checked path, built as a URL. */
export function returnUrl(gameOrigin: string, path: string, hash = ''): string {
  const url = new URL(path, gameOrigin);
  // Belt and braces: the pattern above already allows nothing that could change the origin.
  if (url.origin !== gameOrigin || url.pathname !== path) return new URL('/', gameOrigin).href;
  url.hash = hash;
  return url.href;
}
