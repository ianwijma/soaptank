import { createHmac } from 'node:crypto';
import { and, eq, gt, lt, sql, type SQL } from 'drizzle-orm';
import { Hono } from 'hono';
import { createMiddleware } from 'hono/factory';
import packageJson from '../../../package.json';
import { addressKey, addressOf } from '../auth/address-limit';
import type { AuthConfig, FeedbackConfig } from '../config';
import { writeTransaction, type Connection } from '../db';
import {
  ATTACHMENT_BRANCH,
  ATTACHMENT_FIELDS,
  commitAttachments,
  issueFolder,
  readAttachments,
} from '../feedback-attachments';
import {
  MAX_FEEDBACK_DETAILS_BYTES,
  MAX_FEEDBACK_DETAILS_DEPTH,
  MAX_FEEDBACK_DETAILS_VALUES,
  MAX_FEEDBACK_PARTS,
  MAX_FEEDBACK_REQUEST_BYTES,
  tankBodyLimit,
} from '../limits';
import { feedbackHits } from '../schema';

/**
 * `POST /api/feedback` (docs/feedback-plan.md, sections 3, 5, 6 and 9, level 1): a player's report
 * becomes an issue in the feedback repository, which the deployment names (decision 119). No login.
 * In this order:
 *
 *   1. the `Origin` is the game's or a preview's (no login is needed, previews have none, so the
 *      login guard is not used): CORS for that origin alone, never cached;
 *   2. the three secrets and the repository are set (decisions 87 and 119), else 503;
 *   3. the body is within the limit, has one boundary and at most `MAX_FEEDBACK_PARTS` parts and
 *      is well formed,
 *      the details are bounded (bytes, depth, number of values), the optional files (level 2:
 *      screenshot, profile, run) are of the kind their bytes show and within their caps
 *      (`feedback-attachments.ts`), and the rendered issue is within GitHub's body limit (400,
 *      413): all before anything counts;
 *   4. Cloudflare Turnstile accepts the token, for the page's own host name (403);
 *   5. the rate limit (decisions 86, 111, 112, 197 and 198), 429: per address (an IPv6 address by
 *      its /64) behind Cloudflare, else one shared counter for all players; a preview's own
 *      instance (no login, preview origin) gets double the numbers;
 *   6. the issue is created (201 with its number, else 502; only a clear refusal, a 4xx, gives
 *      its hit back, as nothing has been written yet; a 5xx or a lost answer keeps it, as the
 *      issue may exist), labelled `from-game`, `release` or `preview`, the version and the
 *      optional category (decision 113);
 *   7. the files, if any, are committed to the `attachments` branch in the folder named after the
 *      issue's number (decisions 4 and 122), and the issue is edited to link them, or to say they
 *      could not be stored (decision 121). The report is sent either way: still 201.
 *
 * Nothing is logged here: no message, no details, no address, no secret. The request log holds the
 * method, path and status only (`request-log.ts`), and the address is only ever kept as a hash.
 */
export const FEEDBACK_PATH = '/api/feedback';

export interface FeedbackRoutesOptions {
  now?: () => number;
  auth?: AuthConfig | null;
  /** `SOAPTANK_BEHIND_CLOUDFLARE` read without a login (decision 197). The login's own wins. */
  behindCloudflare?: boolean;
  feedback?: FeedbackConfig | null;
  /** The exact origins allowed besides the preview pattern. Left out: `GAME_ORIGINS`. */
  allowedOrigins?: readonly string[];
  /** How the route calls Turnstile and GitHub: a test hands in a fake, the program uses `fetch`. */
  feedbackFetch?: (input: string | URL | Request, init?: RequestInit) => Promise<Response>;
  /** The backend's own version. Left out: `SERVER_VERSION`. A test hands in another. */
  feedbackVersion?: string;
}

/**
 * The backend's own version: `package.json`'s, baked into the bundle when the image is built, as
 * the game's image bakes in the same value (docs/deployment.md, "Version label"). A report's
 * version becomes a label only when it is this one, so no client can make up new labels.
 */
export const SERVER_VERSION: string = packageJson.version;

/** GitHub refuses an issue body over 65,536 characters. */
export const GITHUB_BODY_LIMIT = 65_536;

/**
 * The game's own origin. `https://soaptank.net` is left out on purpose: the domain is not owned
 * (docs/v2-plan.md, section 4), so it must not be allowed to post here.
 */
export const GAME_ORIGINS: readonly string[] = ['https://soaptank.wijma.cloud'];
/** A preview's game: `soaptank-pr-<n>.wijma.cloud`, n digits. */
const PREVIEW_ORIGIN = /^https:\/\/soaptank-pr-[1-9]\d{0,8}\.wijma\.cloud$/;

const TURNSTILE_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
/** The issues of the feedback repository (`owner/name`, from the deployment, decision 119). */
const issuesUrl = (repository: string) => `https://api.github.com/repos/${repository}/issues`;
const GAME_PULL_URL = 'https://github.com/ianwijma/soaptank/pull/';
/** A file on the `attachments` branch, by the branch's name, so links outlive a rewrite of it. */
const attachmentUrl = (repository: string) =>
  `https://github.com/${repository}/blob/${ATTACHMENT_BRANCH}/`;

export const MAX_MESSAGE_CHARACTERS = 2000;
const TITLE_PREFIX = 'From the game';
const TITLE_LINE_CHARACTERS = 60;

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
/** Decision 111: 10 reports per hour per address, 50 per day in total. */
export const FEEDBACK_PER_ADDRESS_PER_HOUR = 10;
export const FEEDBACK_PER_DAY = 50;
/** Decision 198: a preview's limits are double the release's, per player (decision 197). */
export const PREVIEW_FEEDBACK_PER_ADDRESS_PER_HOUR = 2 * FEEDBACK_PER_ADDRESS_PER_HOUR;
export const PREVIEW_FEEDBACK_PER_DAY = 2 * FEEDBACK_PER_DAY;
/**
 * Decision 112: without a trustworthy client address (the instance is not behind Cloudflare, the
 * `SOAPTANK_BEHIND_CLOUDFLARE` setting is not `true`; a preview sets it, decision 197) every player
 * shares one hourly counter, kept under this fixed key. It is not an address, so no address can collide with it.
 */
export const FEEDBACK_SHARED_KEY = 'shared-counter';

/** The categories a player may pick (decision 113, changed 2026-12-19). The category is optional. */
export const FEEDBACK_CATEGORIES = ['bug', 'idea', 'other', 'performance'] as const;
export type FeedbackCategory = (typeof FEEDBACK_CATEGORIES)[number];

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

/**
 * The text as a quoted code block, so GitHub shows it as plain text: no link, image, heading or
 * list is rendered from it. The fence is longer than any run of backticks in the text, so the
 * text cannot close it.
 */
function quote(text: string): string {
  const longestRun = Math.max(0, ...(text.match(/`+/g) ?? []).map((run) => run.length));
  const fence = '`'.repeat(Math.max(3, longestRun + 1));
  return [`${fence}text`, ...text.split(/\r\n|\r|\n/), fence]
    .map((line) => (line === '' ? '>' : `> ${line}`))
    .join('\n');
}

/**
 * Whether `details` stays within the bounds: at most `MAX_FEEDBACK_DETAILS_DEPTH` levels and
 * `MAX_FEEDBACK_DETAILS_VALUES` values in all. Stops at the first excess, so it costs at most
 * what the bounds allow.
 */
function withinBounds(details: unknown): boolean {
  let values = 0;
  const visit = (value: unknown, depth: number): boolean => {
    if (++values > MAX_FEEDBACK_DETAILS_VALUES) return false;
    if (typeof value !== 'object' || value === null) return true;
    if (depth >= MAX_FEEDBACK_DETAILS_DEPTH) return false;
    for (const child of Object.values(value)) if (!visit(child, depth + 1)) return false;
    return true;
  };
  return visit(details, 0);
}

/** Pretty JSON that cannot close its own fence. */
function fencedJson(details: Record<string, unknown>): string {
  const text = JSON.stringify(details, null, 2).replace(/```/g, `\`${ZWSP}\`\``);
  return '```json\n' + text + '\n```';
}

function wholeNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : null;
}

/**
 * The preview a report comes from: the game's host name alone (`soaptank-pr-<n>`, at most nine
 * digits), which the origin allow-list and Turnstile's host name check have vouched for. The
 * backend's image has no PR number of its own (only the game's image gets `BUILD_PREVIEW_PR`), and
 * the `previewPr` in the details is the client's word: it stays in the body as information only.
 */
function previewPull(origin: string): number | null {
  const match = /^soaptank-pr-([1-9]\d{0,8})\.wijma\.cloud$/.exec(new URL(origin).hostname);
  return match ? Number(match[1]) : null;
}

/** A plain version, `x.y.z`: no prefix, no pre-release or build tail. */
const VERSION = /^\d{1,6}\.\d{1,6}\.\d{1,6}$/;

/**
 * The version label (`v2.0.1`): only when the report's version is a plain version and is the
 * backend's own. Anything else (an old cached game, a made-up value) gets no version label.
 */
function releaseVersion(details: Record<string, unknown>, serverVersion: string): string | null {
  const build = details.build;
  if (typeof build !== 'object' || build === null) return null;
  const version = (build as Record<string, unknown>).version;
  if (typeof version !== 'string' || !VERSION.test(version) || !VERSION.test(serverVersion))
    return null;
  return version === serverVersion ? `v${serverVersion}` : null;
}

/**
 * The labels of an issue (decision 113): `from-game`, the kind (`preview` or `release`), the
 * version (`pr-<n>` or the backend's own version) and the category when one was picked. Every
 * label comes from a bounded set the route knows itself, never from text the client sent.
 */
function issueLabels(
  pull: number | null,
  details: Record<string, unknown>,
  category: FeedbackCategory | null,
  serverVersion: string,
): string[] {
  const version = pull !== null ? `pr-${pull}` : releaseVersion(details, serverVersion);
  return [
    'from-game',
    pull !== null ? 'preview' : 'release',
    ...(version === null ? [] : [version]),
    ...(category === null ? [] : [category]),
  ];
}

/**
 * A report's files as the issue names them. `pending`: the issue is made before the files are
 * stored, as their folder is its number (decision 122); `stored`: they are in `folder`; `failed`:
 * they could not be stored (decision 121).
 */
export type IssueAttachments =
  | { names: readonly string[]; state: 'pending' }
  | { names: readonly string[]; state: 'failed' }
  | { names: readonly string[]; state: 'stored'; folder: string; repository: string };

/**
 * The files the game details list as left out (`files.leftOut`, decision 130), by field, or null
 * when the details hold no such list. Only the field names are read, and only to compare them.
 */
function listedLeftOut(details: Record<string, unknown>): Set<string> | null {
  const files = details.files;
  if (typeof files !== 'object' || files === null) return null;
  const list = (files as Record<string, unknown>).leftOut;
  if (!Array.isArray(list)) return null;
  const fields = new Set<string>();
  for (const entry of list) {
    const file = typeof entry === 'object' && entry !== null ? (entry as { file?: unknown }) : {};
    if (typeof file.file === 'string') fields.add(file.file);
  }
  return fields;
}

/**
 * The attachments part of the body (docs/feedback-plan.md, section 4): a link to each file on the
 * `attachments` branch, the screenshot shown inline, and the files that were not sent (the client
 * leaves out a file over its cap, section 6). Before the files are stored, or when they could not
 * be, the issue says so instead. Every name and path is the route's own, never text from the
 * client. The game details list the files left out and why (decision 130): when that list names
 * exactly the files missing here, the line points to it instead of naming them again; otherwise
 * the line names what the backend itself did not get.
 */
function attachmentsPart(attachments: IssueAttachments, listed: Set<string> | null): string {
  const { names } = attachments;
  const lines = ['**Attachments**', ''];
  if (attachments.state === 'pending') {
    // Stays only when the edit after the upload fails: it says where to look.
    lines.push(
      `Files sent: ${names.join(', ')}. Their links are added here once they are stored, in the folder named after this issue's number on the \`${ATTACHMENT_BRANCH}\` branch.`,
    );
  } else if (attachments.state === 'failed') {
    lines.push(`The files could not be stored: ${names.join(', ')}.`);
  } else {
    const { folder, repository } = attachments;
    const link = (name: string) => `${attachmentUrl(repository)}${folder}/${name}`;
    const picture = names.find((name) => name.startsWith('screenshot.'));
    if (picture !== undefined) lines.push(`![Screenshot](${link(picture)}?raw=true)`, '');
    for (const name of names) lines.push(`- [${name}](${link(name)})`);
  }
  // The performance recording is optional: a report without it does not list it as missing. A
  // report with it still lists a screenshot or save the client did not send (it sends them too).
  const missing = ATTACHMENT_FIELDS.filter(
    (field) => field !== 'performance' && !names.some((name) => name.startsWith(`${field}.`)),
  );
  if (missing.length > 0) {
    const same =
      listed !== null &&
      listed.size === missing.length &&
      missing.every((field) => listed.has(field));
    lines.push(
      '',
      same
        ? 'Not sent: see `files.leftOut` in the game details for which files and why.'
        : `Not sent: ${missing.join(', ')}.`,
    );
  }
  return lines.join('\n');
}

export function feedbackIssue(
  message: string,
  details: Record<string, unknown>,
  origin: string,
  category: FeedbackCategory | null = null,
  serverVersion: string = SERVER_VERSION,
  attachments: IssueAttachments | null = null,
) {
  const clean = sanitiseMessage(message);
  const firstLine = (clean.split(/\r\n|\r|\n/)[0] ?? '').trim();
  const title = firstLine
    ? `${TITLE_PREFIX}: ${Array.from(firstLine).slice(0, TITLE_LINE_CHARACTERS).join('')}`
    : TITLE_PREFIX;
  const pull = previewPull(origin);
  const parts = [quote(clean)];
  if (pull !== null) parts.push(`Preview: ${GAME_PULL_URL}${pull}`);
  if (attachments !== null && attachments.names.length > 0)
    parts.push(attachmentsPart(attachments, listedLeftOut(details)));
  parts.push(fencedJson(details));
  return {
    title,
    body: parts.join('\n\n'),
    labels: issueLabels(pull, details, category, serverVersion),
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
    const contentType = c.req.header('Content-Type') ?? '';
    // Exactly one boundary parameter: with two, the parser and the count below could each take
    // another one (Bun takes the first), and the count would see no parts at all.
    if ((contentType.match(/boundary\s*=/gi) ?? []).length !== 1)
      return bad('The body is multipart/form-data.');
    const boundary =
      /^multipart\/form-data\s*;.*\bboundary=(?:"([^"]{1,70})"|([^\s;"]{1,70}))/i.exec(contentType);
    if (boundary === null) return bad('The body is multipart/form-data.');
    const tooMany = () => bad(`At most ${MAX_FEEDBACK_PARTS} parts.`);
    let form: FormData;
    try {
      // The parts are counted in the raw body before it is parsed. Every part, and the closing
      // line, starts with the delimiter; the boundary may not occur inside a part.
      const raw = Buffer.from(await c.req.arrayBuffer());
      const delimiter = Buffer.from(`--${boundary[1] ?? boundary[2]}`);
      let delimiters = 0;
      for (let at = raw.indexOf(delimiter); at !== -1; at = raw.indexOf(delimiter, at + 1))
        if (++delimiters > MAX_FEEDBACK_PARTS + 1) return tooMany();
      form = await new Response(raw, { headers: { 'Content-Type': contentType } }).formData();
    } catch {
      return bad('The body is multipart/form-data.');
    }
    // And again on what the parser made of it, so the limit holds whatever the raw count missed.
    let parts = 0;
    for (const _ of form.keys()) if (++parts > MAX_FEEDBACK_PARTS) return tooMany();
    const rawMessage = form.get('message');
    const rawDetails = form.get('details');
    const rawToken = form.get('turnstileToken');
    const rawCategory = form.get('category');
    if (typeof rawMessage !== 'string') return bad('"message" is text.');
    // Optional. Absent is no category; anything but exactly these three is refused, before
    // anything counts.
    let category: FeedbackCategory | null = null;
    if (rawCategory !== null) {
      const picked = FEEDBACK_CATEGORIES.find((name) => name === rawCategory);
      if (picked === undefined)
        return bad('"category" is bug, idea, other or performance, or left out.');
      category = picked;
    }
    const message = rawMessage.trim();
    const length = Array.from(message).length;
    if (length < 1 || length > MAX_MESSAGE_CHARACTERS)
      return bad(`"message" is 1 to ${MAX_MESSAGE_CHARACTERS} characters.`);
    // The details are bounded before anything is counted: bytes first, then the shape, then the
    // issue they render to (GitHub refuses a body that is too long).
    if (
      typeof rawDetails === 'string' &&
      new TextEncoder().encode(rawDetails).length > MAX_FEEDBACK_DETAILS_BYTES
    )
      return c.json({ error: 'details_too_large' }, 413);
    let details: unknown;
    try {
      details = typeof rawDetails === 'string' ? JSON.parse(rawDetails) : undefined;
    } catch {
      details = undefined;
    }
    if (typeof details !== 'object' || details === null || Array.isArray(details))
      return bad('"details" is a JSON object.');
    if (!withinBounds(details)) return c.json({ error: 'details_too_large' }, 413);
    // The files (level 2), checked by their bytes, caps and count before anything counts. A
    // text-only report has none.
    const files = await readAttachments(form);
    if (!Array.isArray(files))
      return files.status === 413
        ? c.json({ error: files.error, field: files.field }, 413)
        : bad(files.message);
    const requestOrigin = c.req.header('Origin') ?? '';
    const names = files.map((file) => file.name);
    const render = (attachments: IssueAttachments) =>
      feedbackIssue(
        message,
        details as Record<string, unknown>,
        requestOrigin,
        category,
        options.feedbackVersion ?? SERVER_VERSION,
        attachments,
      );
    // Rendered before anything is counted, and refused when GitHub would refuse it: the escaping,
    // the quote and the pretty print can grow a report that is within the bounds past GitHub's
    // body limit. `length` counts UTF-16 units, never fewer than GitHub's characters. Every form
    // of the attachments part is checked, the stored one with the longest issue number, as which
    // one is sent is known only later.
    const longest = Math.max(
      ...[
        render({ names, state: 'pending' }),
        render({ names, state: 'failed' }),
        render({
          names,
          state: 'stored',
          folder: issueFolder(Number.MAX_SAFE_INTEGER),
          repository: feedback.repository,
        }),
      ].map((issue) => issue.body.length),
    );
    if (longest > GITHUB_BODY_LIMIT) return c.json({ error: 'details_too_large' }, 413);

    const fetcher = options.feedbackFetch ?? fetch;
    // `CF-Connecting-IP` is Cloudflare's only when every request comes through the tunnel, which
    // `SOAPTANK_BEHIND_CLOUDFLARE` says (docs/backend-security.md, section 8), the one setting the
    // whole backend uses. It is read with the login (`auth`) or, in a preview with no login, on its
    // own (`options.behindCloudflare`, decision 197). Without it (not behind the tunnel) there is
    // no trustworthy client address: the header is ignored, the hourly limit is one counter for
    // all players (decision 112), and no address goes on to Turnstile.
    const trusted = (auth?.behindCloudflare ?? options.behindCloudflare) === true;
    const address = trusted ? addressOf(c, true) : 'unknown';

    // Turnstile first of the remaining work: a bot costs no row and no GitHub call.
    const token = typeof rawToken === 'string' ? rawToken : '';
    let human = false;
    if (token !== '') {
      try {
        const check = new URLSearchParams({ secret: feedback.turnstileSecret, response: token });
        if (address !== 'unknown') check.set('remoteip', address);
        const answer = await fetcher(TURNSTILE_URL, { method: 'POST', body: check });
        const verdict = answer.ok
          ? ((await answer.json()) as { success?: unknown; hostname?: unknown } | null)
          : null;
        // A token is for the page that solved it: its host name must be the request's own (an
        // allowed game or preview host, checked by the origin step).
        human = verdict?.success === true && verdict.hostname === new URL(requestOrigin).hostname;
      } catch {
        human = false;
      }
    }
    if (!human) return c.json({ error: 'turnstile_failed' }, 403);

    // The rate limit, and the hit itself, in one step. An address is counted by the key the login
    // and use-report limits use (an IPv6 address by its /64), so one machine cannot hop addresses.
    const time = now();
    const hash = hashAddress(
      feedback.hashSecret,
      trusted ? addressKey(address) : FEEDBACK_SHARED_KEY,
    );
    // Decision 198: the doubled limits are for a preview's own instance only. The preview origin
    // alone is not enough: the release's API accepts preview origins too, and the `Origin` header
    // is the client's word (a token solved on a public preview would pass the host name check). The
    // release always has a login (a production start without one needs `SOAPTANK_NO_LOGIN=true`,
    // and that is refused next to a login) and a preview never does, so the doubled limits need
    // both: no login and a preview origin. The request's body is never asked.
    const preview = auth === null && previewPull(requestOrigin) !== null;
    const perHour = preview ? PREVIEW_FEEDBACK_PER_ADDRESS_PER_HOUR : FEEDBACK_PER_ADDRESS_PER_HOUR;
    const perDay = preview ? PREVIEW_FEEDBACK_PER_DAY : FEEDBACK_PER_DAY;
    const hit = writeTransaction(connection, (tx) => {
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
      if (sameAddress >= perHour || today >= perDay) return null;
      tx.delete(feedbackHits)
        .where(lt(feedbackHits.createdAt, time - DAY_MS))
        .run();
      return (
        tx
          .insert(feedbackHits)
          .values({ addressHash: hash, createdAt: time })
          .returning({ id: feedbackHits.id })
          .get()?.id ?? null
      );
    });
    if (hit === null) return c.json({ error: 'rate_limited' }, 429);

    // The issue first: its number names the files' folder (decision 122), so nothing is written
    // to the branch before GitHub has made the issue.
    const failed = () => c.json({ error: 'github_failed' }, 502);
    const headers = {
      Authorization: `Bearer ${feedback.githubToken}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'soaptank-backend',
      'Content-Type': 'application/json',
    };
    let answer: Response;
    try {
      answer = await fetcher(issuesUrl(feedback.repository), {
        method: 'POST',
        headers,
        body: JSON.stringify(render({ names, state: 'pending' })),
      });
    } catch {
      return failed();
    }
    // Only a clear refusal gives the hit back: a complete 4xx answer, so GitHub surely made no
    // issue, and no file was written. A 5xx (GitHub's own error, or a gateway's 502 or 504 after
    // GitHub may have made it), a timeout, a dropped connection or an unreadable answer keeps it,
    // since the issue may exist, and a retry must not make a second one uncounted. No later step
    // gives the hit back: from here on the issue may exist.
    if (!answer.ok) {
      if (answer.status >= 400 && answer.status < 500)
        writeTransaction(connection, (tx) => {
          tx.delete(feedbackHits).where(eq(feedbackHits.id, hit)).run();
        });
      return failed();
    }
    let number: number | null;
    try {
      number = wholeNumber(((await answer.json()) as { number?: unknown } | null)?.number);
    } catch {
      return failed();
    }
    if (number === null) return failed();
    if (files.length === 0) return c.json({ issue: number }, 201);

    // Then the files, and the issue is edited to link them. The report's text matters most: when
    // the files cannot be stored the issue says so (decision 121) and the report still counts as
    // sent. When the edit fails, the issue keeps its first text, which says where the files are.
    const folder = issueFolder(number);
    let stored: boolean;
    try {
      stored = await commitAttachments(
        fetcher,
        feedback.repository,
        feedback.githubToken,
        folder,
        files,
      );
    } catch {
      stored = false;
    }
    try {
      await fetcher(`${issuesUrl(feedback.repository)}/${number}`, {
        method: 'PATCH',
        headers,
        body: JSON.stringify({
          body: render(
            stored
              ? { names, state: 'stored', folder, repository: feedback.repository }
              : { names, state: 'failed' },
          ).body,
        }),
      });
    } catch {
      // The issue exists; its first text stays.
    }
    return c.json({ issue: number }, 201);
  });

  return routes;
}
