import { createHmac } from 'node:crypto';
import { and, eq, gt, lt, sql, type SQL } from 'drizzle-orm';
import { Hono } from 'hono';
import { createMiddleware } from 'hono/factory';
import { addressOf } from '../auth/address-limit';
import type { AuthConfig, FeedbackConfig } from '../config';
import { writeTransaction, type Connection } from '../db';
import { MAX_FEEDBACK_REQUEST_BYTES, tankBodyLimit } from '../limits';
import { feedbackHits } from '../schema';

/**
 * `POST /api/feedback` (docs/feedback-plan.md, sections 3, 5, 6 and 9, level 1): a player's report
 * becomes an issue in `ianwijma/soaptank-feedback`. No login. In this order:
 *
 *   1. the `Origin` is the game's or a preview's (no login is needed, previews have none, so the
 *      login guard is not used): CORS for that origin alone, never cached;
 *   2. the three secrets are set (decision 87), else 503;
 *   3. the body is within the limit and well formed (400, 413);
 *   4. Cloudflare Turnstile accepts the token (403);
 *   5. the rate limit (decisions 21 and 86), 429;
 *   6. the issue is created (201 with its number, 502 when GitHub refuses).
 *
 * Nothing is logged here: no message, no details, no address, no secret. The request log holds the
 * method, path and status only (`request-log.ts`), and the address is only ever kept as a hash.
 */
export const FEEDBACK_PATH = '/api/feedback';

export interface FeedbackRoutesOptions {
  now?: () => number;
  auth?: AuthConfig | null;
  feedback?: FeedbackConfig | null;
  /** The exact origins allowed besides the preview pattern. Left out: `GAME_ORIGINS`. */
  allowedOrigins?: readonly string[];
  /** How the route calls Turnstile and GitHub: a test hands in a fake, the program uses `fetch`. */
  feedbackFetch?: (input: string | URL | Request, init?: RequestInit) => Promise<Response>;
}

/**
 * The game's own origin. `https://soaptank.net` is left out on purpose: the domain is not owned
 * (docs/v2-plan.md, section 4), so it must not be allowed to post here.
 */
export const GAME_ORIGINS: readonly string[] = ['https://soaptank.wijma.cloud'];
/** A preview's game: `soaptank-pr-<n>.wijma.cloud`, n digits. */
const PREVIEW_ORIGIN = /^https:\/\/soaptank-pr-[1-9]\d{0,8}\.wijma\.cloud$/;

export const FEEDBACK_REPOSITORY = 'ianwijma/soaptank-feedback';
const TURNSTILE_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
const GITHUB_ISSUES_URL = `https://api.github.com/repos/${FEEDBACK_REPOSITORY}/issues`;
const GAME_PULL_URL = 'https://github.com/ianwijma/soaptank/pull/';

export const MAX_MESSAGE_CHARACTERS = 2000;
const TITLE_PREFIX = 'From the game';
const TITLE_LINE_CHARACTERS = 60;

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
/** Decision 21: 2 reports per hour per address, 20 per day in total. */
export const FEEDBACK_PER_ADDRESS_PER_HOUR = 2;
export const FEEDBACK_PER_DAY = 20;

/** Zero-width space: breaks a mention or a reference without showing. */
const ZWSP = '​';

/** `@name` would notify someone, `#12` would link an issue; HTML would be shown as markup. */
export function sanitiseMessage(message: string): string {
  return message
    .replace(/<[^>]*>/g, '')
    .replace(/</g, '&lt;')
    .replace(/@/g, `@${ZWSP}`)
    .replace(/#(?=\w)/g, `#${ZWSP}`);
}

/** Every line as a quote, so nothing the player wrote starts a heading, list or code block. */
function quote(text: string): string {
  return text
    .split(/\r\n|\r|\n/)
    .map((line) => (line === '' ? '>' : `> ${line}`))
    .join('\n');
}

/** Pretty JSON that cannot close its own fence. */
function fencedJson(details: Record<string, unknown>): string {
  const text = JSON.stringify(details, null, 2).replace(/```/g, `\`${ZWSP}\`\``);
  return '```json\n' + text + '\n```';
}

function wholeNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : null;
}

/** The preview a report comes from: the build's own note first, else the game's host name. */
function previewPull(details: Record<string, unknown>, origin: string): number | null {
  const build = details.build;
  if (typeof build === 'object' && build !== null) {
    const fromDetails = wholeNumber((build as Record<string, unknown>).previewPr);
    if (fromDetails !== null) return fromDetails;
  }
  const match = /^soaptank-pr-([1-9]\d{0,8})\.wijma\.cloud$/.exec(new URL(origin).hostname);
  return match ? Number(match[1]) : null;
}

export function feedbackIssue(message: string, details: Record<string, unknown>, origin: string) {
  const clean = sanitiseMessage(message);
  const firstLine = (clean.split(/\r\n|\r|\n/)[0] ?? '').trim();
  const title = firstLine
    ? `${TITLE_PREFIX}: ${Array.from(firstLine).slice(0, TITLE_LINE_CHARACTERS).join('')}`
    : TITLE_PREFIX;
  const pull = previewPull(details, origin);
  const parts = [quote(clean)];
  if (pull !== null) parts.push(`Preview: ${GAME_PULL_URL}${pull}`);
  parts.push(fencedJson(details));
  return {
    title,
    body: parts.join('\n\n'),
    labels: pull === null ? ['from-game'] : ['from-game', 'preview'],
  };
}

/** The address as a keyed hash: the only form in which it is ever stored. */
export function hashAddress(secret: string, address: string): string {
  return createHmac('sha256', secret).update(address).digest('hex');
}

export function feedbackRoutes(connection: Connection, options: FeedbackRoutesOptions = {}) {
  const now = options.now ?? Date.now;
  const routes = new Hono();
  const auth = options.auth ?? null;
  const feedback = options.feedback ?? null;

  const allowed = options.allowedOrigins ?? GAME_ORIGINS;

  // The game's origins (docs/feedback-plan.md, "Origin and CORS allow-list"). No login is needed,
  // and previews run without one, so this does not depend on `auth`.
  const origin = createMiddleware(async (c, next) => {
    const requestOrigin = c.req.header('Origin') ?? '';
    const fromGame = allowed.includes(requestOrigin) || PREVIEW_ORIGIN.test(requestOrigin);
    const headers: [string, string][] = [
      ['Cache-Control', 'no-store'],
      ['X-Content-Type-Options', 'nosniff'],
      ['Vary', 'Origin'],
    ];
    // Only the matched origin is echoed, never `*`.
    if (fromGame) headers.push(['Access-Control-Allow-Origin', requestOrigin]);
    for (const [name, value] of headers) c.header(name, value);
    if (!fromGame) return c.json({ error: 'origin_not_allowed' }, 403);
    if (c.req.method === 'OPTIONS') {
      c.header('Access-Control-Allow-Methods', 'POST');
      c.header('Access-Control-Allow-Headers', 'Content-Type');
      c.header('Access-Control-Max-Age', '600');
      return c.body(null, 204);
    }
    await next();
    for (const [name, value] of headers) c.res.headers.set(name, value);
  });

  routes.use(FEEDBACK_PATH, origin);

  // Second: with a secret missing nothing is read, not even the size of the body (decision 87).
  const enabled = createMiddleware(async (c, next) => {
    if (feedback === null) return c.json({ error: 'feedback_unavailable' }, 503);
    await next();
  });

  routes.post(FEEDBACK_PATH, enabled, tankBodyLimit(MAX_FEEDBACK_REQUEST_BYTES), async (c) => {
    if (feedback === null) return c.json({ error: 'feedback_unavailable' }, 503);

    const bad = (message: string) => c.json({ error: 'bad_body', message }, 400);
    let form: FormData;
    try {
      form = await c.req.formData();
    } catch {
      return bad('The body is multipart/form-data.');
    }
    const rawMessage = form.get('message');
    const rawDetails = form.get('details');
    const rawToken = form.get('turnstileToken');
    if (typeof rawMessage !== 'string') return bad('"message" is text.');
    const message = rawMessage.trim();
    const length = Array.from(message).length;
    if (length < 1 || length > MAX_MESSAGE_CHARACTERS)
      return bad(`"message" is 1 to ${MAX_MESSAGE_CHARACTERS} characters.`);
    let details: unknown;
    try {
      details = typeof rawDetails === 'string' ? JSON.parse(rawDetails) : undefined;
    } catch {
      details = undefined;
    }
    if (typeof details !== 'object' || details === null || Array.isArray(details))
      return bad('"details" is a JSON object.');

    const fetcher = options.feedbackFetch ?? fetch;
    // The backend sits behind Cloudflare (docs/feedback-plan.md, "Origin of requests"), so
    // `CF-Connecting-IP` is trusted. With a login configured its setting decides; a preview has no
    // login, so there the header is trusted when present, else the connection's address is used.
    const address = addressOf(c, auth?.behindCloudflare ?? true);

    // Turnstile first of the remaining work: a bot costs no row and no GitHub call.
    const token = typeof rawToken === 'string' ? rawToken : '';
    let human = false;
    if (token !== '') {
      try {
        const check = new URLSearchParams({ secret: feedback.turnstileSecret, response: token });
        if (address !== 'unknown') check.set('remoteip', address);
        const answer = await fetcher(TURNSTILE_URL, { method: 'POST', body: check });
        human =
          answer.ok && ((await answer.json()) as { success?: unknown } | null)?.success === true;
      } catch {
        human = false;
      }
    }
    if (!human) return c.json({ error: 'turnstile_failed' }, 403);

    // The rate limit, and the hit itself, in one step.
    const time = now();
    const hash = hashAddress(feedback.hashSecret, address);
    const limited = writeTransaction(connection, (tx) => {
      const count = (where: SQL | undefined) =>
        tx
          .select({ n: sql<number>`count(*)` })
          .from(feedbackHits)
          .where(where)
          .get()?.n ?? 0;
      const sameAddress = count(
        and(eq(feedbackHits.addressHash, hash), gt(feedbackHits.createdAt, time - HOUR_MS)),
      );
      const today = count(gt(feedbackHits.createdAt, time - DAY_MS));
      if (sameAddress >= FEEDBACK_PER_ADDRESS_PER_HOUR || today >= FEEDBACK_PER_DAY) return true;
      tx.delete(feedbackHits)
        .where(lt(feedbackHits.createdAt, time - DAY_MS))
        .run();
      tx.insert(feedbackHits).values({ addressHash: hash, createdAt: time }).run();
      return false;
    });
    if (limited) return c.json({ error: 'rate_limited' }, 429);

    const issue = feedbackIssue(
      message,
      details as Record<string, unknown>,
      c.req.header('Origin') ?? '',
    );
    try {
      const answer = await fetcher(GITHUB_ISSUES_URL, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${feedback.githubToken}`,
          Accept: 'application/vnd.github+json',
          'X-GitHub-Api-Version': '2022-11-28',
          'User-Agent': 'soaptank-backend',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(issue),
      });
      const created = answer.ok ? ((await answer.json()) as { number?: unknown } | null) : null;
      const number = wholeNumber(created?.number);
      if (number === null) return c.json({ error: 'github_failed' }, 502);
      return c.json({ issue: number }, 201);
    } catch {
      return c.json({ error: 'github_failed' }, 502);
    }
  });

  return routes;
}
