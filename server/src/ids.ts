/**
 * A new id for a user, tank, report or pack: 16 random bytes as URL-safe text without padding,
 * 22 characters of `A-Za-z0-9_-`. That fits the id shape the address readers accept
 * (`/workshop/tank/<id>`, `?tank=<id>`: 1 to 64 of those characters), so an id can go into a link
 * as it is. (UNCONFIRMED: the plan did not fix the shape of an id.)
 */
export function newId(): string {
  return Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString('base64url');
}
