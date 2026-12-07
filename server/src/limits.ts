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
 * section 4, "Input limits"): a body over the limit is refused with 413. A body that declares its
 * length is judged by it (the HTTP server itself cuts off a sender that sends more than it said);
 * a body that declares none (chunked) is counted as it arrives. The program's own ceiling
 * (`maxRequestBodySize` in `index.ts`) only covers declared lengths, so a route that takes a tank
 * must use this middleware.
 */
export function tankBodyLimit(maxSize = MAX_TANK_REQUEST_BYTES) {
  return bodyLimit({
    maxSize,
    onError: (c) => c.json({ error: 'too_large' }, 413, { 'Cache-Control': 'no-store' }),
  });
}

/** The most a small request (a report, a reason) may weigh: 4 KB (docs/backend-security.md, section 5). UNCONFIRMED. */
export const MAX_SMALL_BODY_BYTES = 4096;

/** The same check for the requests that carry no tank: checked before the body is read. */
export const smallBodyLimit = tankBodyLimit(MAX_SMALL_BODY_BYTES);
