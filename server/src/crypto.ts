import { createHash, timingSafeEqual } from 'node:crypto';

/**
 * What the login needs from cryptography, with Node's own built-in module only (the plan's stack
 * is small: no OAuth or session library, docs/backend-security.md section 2). There is no secret
 * key of our own: decision 167 dropped `SOAPTANK_BAN_HASH_KEY`.
 */

/** The SHA-256 of a text, as hex. A session id and a login `state` are stored only as this. */
export function sha256Hex(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}

/** A random value as URL-safe text without padding: 32 bytes give 43 characters. */
export function randomToken(bytes = 32): string {
  return Buffer.from(crypto.getRandomValues(new Uint8Array(bytes))).toString('base64url');
}

/** Equal texts, compared in constant time (both are hashed first, so their lengths do not matter). */
export function sameText(a: string, b: string): boolean {
  return timingSafeEqual(
    createHash('sha256').update(a).digest(),
    createHash('sha256').update(b).digest(),
  );
}
