// The old tank creator's temporary switch (plan, workstream E, step 9 rows E21 and E22): the new
// editor is the editor everywhere. Until the old creator's code is deleted (E22), a cookie keeps it
// reachable for the browser specs that still run against it. Nothing in the game sets the cookie.
// Pure data, no browser.

/** The cookie, as `document.cookie` spells it. */
export const LEGACY_CREATOR_COOKIE = 'soaptank-creator=old';

/** Whether a `document.cookie` value asks for the old creator in place of the new editor. */
export function legacyCreatorRequested(cookie: string): boolean {
  return cookie.split(';').some((part) => part.trim() === LEGACY_CREATOR_COOKIE);
}
