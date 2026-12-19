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

/**
 * The most a feedback report may weigh (decision 22): the screenshot (250 KB), two saves (500 KB
 * each, zipped), a performance recording (250 KB, zipped) and the text (2,000 characters), plus
 * 64 KB for the multipart framing and the details. Used for the route and, when feedback is on,
 * for the program's own ceiling.
 */
export const MAX_FEEDBACK_REQUEST_BYTES =
  250 * 1024 + 2 * 500 * 1024 + 250 * 1024 + 2000 + 64 * 1024;

/**
 * The most parts a feedback report's multipart body may have: the eight fields the route knows
 * (`message`, `details`, `turnstileToken`, `category`, `screenshot`, `profile`, `run`,
 * `performance`). Counted in the raw body before it is parsed, so many tiny parts cannot make the
 * parser do much work.
 */
export const MAX_FEEDBACK_PARTS = 8;

/**
 * What a report's `details` may be (the 64 KB of the line above is shared with the framing, so the
 * details get half of it). All UNCONFIRMED starting values, checked before the rate limit counts
 * a hit: the text in bytes, how deeply it nests and how many values it holds in all. Together
 * they keep the issue's rendered body under GitHub's 65,536 characters (a test builds the worst
 * case).
 */
export const MAX_FEEDBACK_DETAILS_BYTES = 32 * 1024;
export const MAX_FEEDBACK_DETAILS_DEPTH = 8;
export const MAX_FEEDBACK_DETAILS_VALUES = 1000;

/** The most a small request (a report, a reason) may weigh: 4 KB (docs/backend-security.md, section 5). UNCONFIRMED. */
export const MAX_SMALL_BODY_BYTES = 4096;

/** The same check for the requests that carry no tank: checked before the body is read. */
export const smallBodyLimit = tankBodyLimit(MAX_SMALL_BODY_BYTES);
