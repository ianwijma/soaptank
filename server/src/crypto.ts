import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  hkdfSync,
  timingSafeEqual,
} from 'node:crypto';

/**
 * What the login and the accounts need from cryptography, with Node's own built-in module only (the
 * plan's stack is small: no OAuth or session library, docs/backend-security.md section 2).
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

/** The shortest secret the keys below are made from: 32 characters (a 32-byte value as hex or base64). */
export const MIN_SECRET_LENGTH = 32;

/**
 * The two keys the account rules need, both made from the one secret in the environment
 * (`SOAPTANK_BAN_HASH_KEY`, the k3s Secret of docs/backend-security.md section 8) with HKDF and a
 * different purpose label each, so one value never does two jobs:
 * - `banHash` keys the hash of a banned account's Discord id (decision 75);
 * - `nameScramble` scrambles the old username of a soft-deleted account (decision 73). UNCONFIRMED:
 *   the security document names one secret, so the scramble key is derived from it, not a second one.
 * Neither key is ever stored in the database or its backups.
 */
export interface SecretKeys {
  banHash: Buffer;
  nameScramble: Buffer;
}

export function deriveKeys(secret: string): SecretKeys {
  if (secret.length < MIN_SECRET_LENGTH)
    throw new Error(`The secret must be at least ${MIN_SECRET_LENGTH} characters.`);
  const derive = (purpose: string) =>
    Buffer.from(hkdfSync('sha256', secret, 'soaptank-v1', purpose, 32));
  return { banHash: derive('ban-hash'), nameScramble: derive('name-scramble') };
}

/** The keyed hash (HMAC-SHA-256, hex) of a Discord id: the same id always gives the same hash. */
export function banHash(keys: SecretKeys, discordId: string): string {
  return createHmac('sha256', keys.banHash).update(discordId).digest('hex');
}

const SCRAMBLE_PREFIX = 'v1.';

/**
 * A text scrambled so it can be got back with the key and not without (AES-256-GCM). `owner` is
 * authenticated with it (the account id), so a scrambled text copied to another account does not
 * open there.
 */
export function scramble(keys: SecretKeys, text: string, owner: string): string {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipher = createCipheriv('aes-256-gcm', keys.nameScramble, iv);
  cipher.setAAD(Buffer.from(owner, 'utf8'));
  const body = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
  return SCRAMBLE_PREFIX + Buffer.concat([iv, body, cipher.getAuthTag()]).toString('base64url');
}

/** The text back, or null for anything that was not scrambled with this key, or was changed. */
export function unscramble(keys: SecretKeys, scrambled: string, owner: string): string | null {
  if (!scrambled.startsWith(SCRAMBLE_PREFIX)) return null;
  try {
    const bytes = Buffer.from(scrambled.slice(SCRAMBLE_PREFIX.length), 'base64url');
    if (bytes.length < 12 + 16) return null;
    const decipher = createDecipheriv('aes-256-gcm', keys.nameScramble, bytes.subarray(0, 12));
    decipher.setAAD(Buffer.from(owner, 'utf8'));
    decipher.setAuthTag(bytes.subarray(bytes.length - 16));
    return Buffer.concat([
      decipher.update(bytes.subarray(12, bytes.length - 16)),
      decipher.final(),
    ]).toString('utf8');
  } catch {
    return null;
  }
}
