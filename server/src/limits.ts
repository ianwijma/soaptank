import { MAX_CODE_LENGTH } from '../../src/game/core/tank-code-v2';
import { bodyLimit } from 'hono/body-limit';

/**
 * The most a request that carries a tank may weigh, in bytes: the longest valid code and room for
 * the JSON around it (name, change note, handle). UNCONFIRMED starting value: the plan leaves the
 * numbers of its input limits open (decision 16); the room for the rest is a guess of 4 KiB.
 */
export const MAX_TANK_REQUEST_BYTES = MAX_CODE_LENGTH + 4096;

/**
 * Hono middleware for every route that accepts a tank, not only the ones that draw one (plan,
 * section 4, "Input limits"): a body over the limit is refused with 413 before it is read, also
 * when the sender lies about its length.
 */
export function tankBodyLimit(maxSize = MAX_TANK_REQUEST_BYTES) {
  return bodyLimit({
    maxSize,
    onError: (c) => c.json({ error: 'too_large' }, 413, { 'Cache-Control': 'no-store' }),
  });
}
