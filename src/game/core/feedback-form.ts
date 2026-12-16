/**
 * The Feedback dialog's rules (docs/feedback-plan.md, section 9, level 1): the message cap, the
 * optional category, what a send's answer means and what the "Sent with your message" column
 * lists. Pure: no browser, no network; the dialog and the feedback service use it.
 */
import type { Settings } from './types';
import { isLiveRun, type FeedbackDetails, type FeedbackSettings } from './feedback-details';

/** Decision 22: at most 2,000 characters. Counted as the backend counts them, by code point. */
export const FEEDBACK_MAX_CHARACTERS = 2000;

/** Decision 107: Bug, Idea and Other; none has to be picked. The values are the backend's. */
export const FEEDBACK_CATEGORIES = [
  { value: 'bug', label: 'Bug' },
  { value: 'idea', label: 'Idea' },
  { value: 'other', label: 'Other' },
] as const;
export type FeedbackCategory = (typeof FEEDBACK_CATEGORIES)[number]['value'];

/** The message's length as the counter shows it and the backend checks it: code points. */
export function feedbackLength(text: string): number {
  return Array.from(text).length;
}

/** The text cut to the cap, without splitting a character made of two UTF-16 units. */
export function clipFeedback(text: string): string {
  return feedbackLength(text) <= FEEDBACK_MAX_CHARACTERS
    ? text
    : Array.from(text).slice(0, FEEDBACK_MAX_CHARACTERS).join('');
}

/** A message the backend takes: 1 to 2,000 characters once trimmed. */
export function canSendFeedback(text: string): boolean {
  const length = feedbackLength(text.trim());
  return length >= 1 && length <= FEEDBACK_MAX_CHARACTERS;
}

/** "0 / 2,000". */
export function feedbackCounter(text: string): string {
  const group = (n: number) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${group(feedbackLength(text))} / ${group(FEEDBACK_MAX_CHARACTERS)}`;
}

/**
 * What a send ended in (decision 108). `unavailable`: the game cannot reach the feedback service
 * (no site key, no API address, no network, or the backend has no feedback secrets: 503).
 * `error`: anything else that is not a created issue.
 */
export type FeedbackOutcome =
  { kind: 'sent'; issue: number } | { kind: 'error' } | { kind: 'unavailable' };

/** The backend's answer (`POST /api/feedback`): 201 with `{ issue }`, 503 without its secrets. */
export function feedbackOutcome(status: number, body: unknown): FeedbackOutcome {
  if (status === 503) return { kind: 'unavailable' };
  if (status !== 201 || typeof body !== 'object' || body === null) return { kind: 'error' };
  const issue = (body as { issue?: unknown }).issue;
  return typeof issue === 'number' && Number.isSafeInteger(issue) && issue > 0
    ? { kind: 'sent', issue }
    : { kind: 'error' };
}

/**
 * The files a report may carry (docs/feedback-plan.md, sections 4 and 6, level 2), each under the
 * backend's own field: the picture of the game, the save (the profile), the run checkpoint and the
 * diagnostics (decision 175). The diagnostics file has the cap of a save.
 */
export const FEEDBACK_FILE_FIELDS = ['screenshot', 'profile', 'run', 'diagnostics'] as const;
export type FeedbackFileField = (typeof FEEDBACK_FILE_FIELDS)[number];

/**
 * Decision 22, as the backend checks them (`server/src/feedback-attachments.ts`): the game keeps
 * to them, so it never sends a file the backend would refuse. A file over its cap is left out.
 */
export const FEEDBACK_SCREENSHOT_MAX_BYTES = 250 * 1024;
export const FEEDBACK_SAVE_MAX_BYTES = 500 * 1024;
/** A save's unzipped size may be 10 times its zipped cap. */
export const FEEDBACK_SAVE_MAX_UNZIPPED_BYTES = 10 * FEEDBACK_SAVE_MAX_BYTES;

/**
 * Why a file was left out of a report (decision 130), as the game details list it:
 *
 * - `none`: there is nothing to send (no picture on screen, no run saved for the slot);
 * - `unreadable`: the run store holds something for the slot, but no checkpoint that can be read;
 * - `failed`: the browser failed to read or make it (the storage, the canvas or the zip threw; the
 *   picture may not be read, a tainted canvas; the game's graphics context is lost, so its canvas
 *   is blank);
 * - `cannot-encode`: the browser makes neither a WebP nor a JPEG picture;
 * - `cannot-zip`: the browser cannot zip (no `CompressionStream`);
 * - `too-large`: over its cap (section 6): a save zipped or unzipped, the picture at every size;
 * - `timed-out`: the browser did not answer in time (`FEEDBACK_FILE_DEADLINE_MS`: the file's
 *   read, zip or encoding took too long); the report went without it;
 * - `refused-too-large`: the backend answered that it is over its cap (413); the report was sent
 *   again without it;
 * - `refused`: the backend refused the report's files (400); it was sent again as text alone.
 */
export const FEEDBACK_LEFT_OUT_REASONS = [
  'none',
  'unreadable',
  'failed',
  'cannot-encode',
  'cannot-zip',
  'too-large',
  'timed-out',
  'refused-too-large',
  'refused',
] as const;

/**
 * The longest one single lookup inside the details or the diagnostics file may take (the storage
 * estimate, the cache names, the database names). Past it only that part is left out and noted
 * (`app.collectErrors`, `omitted`), and the send never waits for it.
 */
export const FEEDBACK_LOOKUP_TIMEOUT_MS = 2000;
/**
 * The longest any one file of a report may take, all its steps together, measured from the start
 * of its preparation (when Feedback opens): the screenshot's tries, the profile and the run (read
 * and zip), the diagnostics file (source, builder load, trims and zips). Past it the file is
 * `timed-out`.
 */
export const FEEDBACK_FILE_DEADLINE_MS = 10_000;
export type FeedbackLeftOutReason = (typeof FEEDBACK_LEFT_OUT_REASONS)[number];

/** One file left out of a report, and why (decision 130). */
export interface FeedbackLeftOut {
  file: FeedbackFileField;
  reason: FeedbackLeftOutReason;
}

/**
 * The `bad_body` messages the backend gives for the files (`server/src/feedback-attachments.ts`
 * `readAttachments`, and the part count of `routes/feedback.ts`, which another file can pass), the
 * same on the backend before the diagnostics file (its field list and part count differ).
 */
const NAMED_FILE_REFUSALS = [
  /^"(\w+)" is one file\.$/,
  /^"(\w+)" is a file\.$/,
  /^"(screenshot)" is a WebP or JPEG picture\.$/,
  /^"(\w+)" is gzipped JSON\.$/,
];
/**
 * The refusals that name no file: a field the backend does not know (what an old backend says to
 * the diagnostics field) and the part count.
 */
const UNNAMED_FILE_REFUSALS = [/^Files go only in /, /^At most \d+ parts\.$/];

/**
 * The files the backend refused in its answer, to be left out of the same report sent again: the
 * files are checked before the Turnstile token is (step 3 of the route), so the token still holds.
 * Only answers a file can have caused are taken, never an invalid message, category, token or
 * details (a resend could not mend them):
 *
 * - 413 `attachment_too_large` and a 400 `bad_body` that name a file (a field that was sent): that
 *   file goes alone;
 * - a 400 `bad_body` that names none (unknown field, too many parts) and a 413 `too_large` (an old
 *   backend's whole-body cap, which names no file): the diagnostics file goes alone when sent,
 *   because that is what an old backend cannot take; a 400 of those without it sends the text
 *   alone (as the report did before the diagnostics file), a 413 `too_large` is the outcome.
 *
 * Null: the answer is the outcome. Never a 2xx, a 5xx or a missing answer. Every resend carries
 * fewer files, so this ends.
 */
export function refusedFiles(
  status: number,
  body: unknown,
  sent: readonly FeedbackFileField[],
): FeedbackLeftOut[] | null {
  if (sent.length === 0) return null;
  const answer = typeof body === 'object' && body !== null ? (body as Record<string, unknown>) : {};
  if (status === 413 && answer.error === 'attachment_too_large') {
    const field = sent.find((name) => name === answer.field);
    return (field === undefined ? sent : [field]).map((file) => ({
      file,
      reason: 'refused-too-large',
    }));
  }
  // A backend from before the diagnostics file answers 400 to its field, and its whole-body cap
  // (413, which names no file) may be passed once four files are in (decision 175). Both answers
  // come before the issue exists (server `routes/feedback.ts`: the body limit and the field
  // checks), so a resend can make no second issue.
  const diagnostics: FeedbackLeftOut[] = sent.includes('diagnostics')
    ? [{ file: 'diagnostics', reason: 'refused' }]
    : [];
  if (status === 413)
    return answer.error === 'too_large' && diagnostics.length ? diagnostics : null;
  if (status !== 400 || answer.error !== 'bad_body' || typeof answer.message !== 'string')
    return null;
  for (const pattern of NAMED_FILE_REFUSALS) {
    const name = pattern.exec(answer.message)?.[1];
    const file = sent.find((field) => field === name);
    if (file) return [{ file, reason: 'refused' }];
  }
  if (!UNNAMED_FILE_REFUSALS.some((pattern) => pattern.test(answer.message as string))) {
    // A refusal that names a file this report did not send is still a file refusal.
    return NAMED_FILE_REFUSALS.some((pattern) => pattern.test(answer.message as string))
      ? sent.map((file) => ({ file, reason: 'refused' }))
      : null;
  }
  return diagnostics.length ? diagnostics : sent.map((file) => ({ file, reason: 'refused' }));
}

/**
 * The most the details may weigh as JSON, as the backend checks them
 * (`MAX_FEEDBACK_DETAILS_BYTES`): over it the whole report is refused (413 `details_too_large`).
 */
export const FEEDBACK_DETAILS_MAX_BYTES = 32 * 1024;

/**
 * The details as the report sends them: JSON within the backend's limit. The errors are the part
 * that grows with what the page logs, so while the JSON is over the limit the oldest error goes
 * first (decision 132). Each message is cut at 500 characters (`clipErrorMessage`), so one error
 * weighs at most about 3 KB and the newest alone cannot push out all the others. If it is still
 * over, the verbose summaries go in turn: the `upgrade` group, then `library.upgradePool.byTier`,
 * then `graphics` (each is dropped whole and only while the JSON is over the limit).
 */
export function detailsJson(details: FeedbackDetails, max = FEEDBACK_DETAILS_MAX_BYTES): string {
  const bytes = (text: string) => new TextEncoder().encode(text).length;
  let fitted = details;
  let json = JSON.stringify(fitted);
  while (bytes(json) > max && fitted.errors && fitted.errors.length > 0) {
    fitted = { ...fitted, errors: fitted.errors.slice(1) };
    json = JSON.stringify(fitted);
  }
  const trims: ((from: FeedbackDetails) => FeedbackDetails | null)[] = [
    ({ upgrade, ...rest }) => (upgrade ? rest : null),
    ({ library, ...rest }) => {
      if (!library?.upgradePool) return null;
      const { byTier: _byTier, ...pool } = library.upgradePool;
      return { ...rest, library: { ...library, upgradePool: { ...pool, byTier: {} } } };
    },
    ({ graphics, ...rest }) => (graphics ? rest : null),
  ];
  for (const trim of trims) {
    if (bytes(json) <= max) break;
    const next = trim(fitted);
    if (!next) continue;
    fitted = next;
    json = JSON.stringify(fitted);
  }
  return json;
}

/**
 * The details with these files added to the list of files left out (decision 130). The list is
 * always there once a report is sent, empty when every file goes.
 */
export function addLeftOut(
  details: FeedbackDetails,
  leftOut: readonly FeedbackLeftOut[],
): FeedbackDetails {
  return { ...details, files: { leftOut: [...(details.files?.leftOut ?? []), ...leftOut] } };
}

/**
 * The most a whole feedback request may weigh on the OLD backend (develop 61b89b22,
 * `server/src/limits.ts` `MAX_FEEDBACK_REQUEST_BYTES`): the screenshot (250 KB), two saves (500 KB
 * each), the text (2,000 characters) and 64 KB for the framing and the details. That backend
 * judges the whole body before it reads a field, and its native body limit answers an empty 413
 * without CORS headers, so the browser may see only a network error and no resend could follow.
 * The game therefore leaves the diagnostics file out (`too-large`) when the request would pass it.
 */
export const FEEDBACK_OLD_SERVER_BODY_MAX_BYTES = 250 * 1024 + 2 * 500 * 1024 + 2000 + 64 * 1024;

/**
 * A safety margin kept under the old backend's cap: the body is an estimate (the framing of each
 * part is over-counted by a fixed amount, not measured), and a request that lands just under the
 * cap by the estimate but over it on the wire gets the empty 413 this check exists to avoid. A
 * report is sent with diagnostics only when its estimate is at most the cap minus this margin.
 */
export const FEEDBACK_OLD_SERVER_BODY_MARGIN_BYTES = 8 * 1024;

/**
 * A safe over-count of what one multipart part adds around its content: the boundary line (at
 * most about 80 bytes in any browser), the `Content-Disposition` line with the field and file name
 * (about 120), the `Content-Type` line (about 40) and the line breaks. The closing boundary adds
 * `FEEDBACK_MULTIPART_END_BYTES`.
 */
export const FEEDBACK_MULTIPART_PART_BYTES = 300;
export const FEEDBACK_MULTIPART_END_BYTES = 100;

/**
 * The size of a report's multipart body, as an over-count: the bytes of the text fields (message,
 * details JSON, token, category) and of the files, and the framing of each part.
 */
export function feedbackRequestBytes(
  texts: readonly string[],
  fileSizes: readonly number[],
): number {
  const encoder = new TextEncoder();
  // Multipart encoding turns every line break of a text field (LF, CR or CRLF) into CRLF, so each
  // one weighs 2 bytes on the wire, not the 1 (LF) or 2 (CRLF) of the string.
  const content =
    texts.reduce(
      (sum, text) => sum + encoder.encode(text.replace(/\r\n|\r|\n/g, '\r\n')).length,
      0,
    ) + fileSizes.reduce((sum, size) => sum + size, 0);
  return (
    content +
    (texts.length + fileSizes.length) * FEEDBACK_MULTIPART_PART_BYTES +
    FEEDBACK_MULTIPART_END_BYTES
  );
}

/** Which files a report sends: what the "Sent with your message" column lists. */
export type FeedbackFilesSent = Partial<Record<FeedbackFileField, boolean>>;

/**
 * The sizes and qualities a screenshot is encoded at, in turn, until one fits its cap: the whole
 * picture first, then smaller (section 6: scaled down first), each size at a high and a lower
 * quality. There is no side limit in pixels (decision 124); the smallest try is still a picture.
 */
export const SCREENSHOT_SCALES = [1, 0.7, 0.5, 0.35, 0.25, 0.18, 0.12, 0.08, 0.05];
export const SCREENSHOT_QUALITIES = [0.82, 0.6];

export interface ScreenshotTry {
  width: number;
  height: number;
  quality: number;
}

export function screenshotTries(width: number, height: number): ScreenshotTry[] {
  const tries: ScreenshotTry[] = [];
  let last = '';
  for (const scale of SCREENSHOT_SCALES) {
    const size = {
      width: Math.max(1, Math.round(width * scale)),
      height: Math.max(1, Math.round(height * scale)),
    };
    const key = `${size.width}x${size.height}`;
    if (key === last) continue;
    last = key;
    for (const quality of SCREENSHOT_QUALITIES) tries.push({ ...size, quality });
  }
  return tries;
}

/**
 * One row of the "Sent with your message" column (mockup B, decision 106: screenshot, save, game
 * details). Only what is really sent is listed: a file that could not be made, or is over its
 * cap, has no row.
 */
export interface FeedbackSentItem {
  id: string;
  title: string;
  text: string;
}

/**
 * The main groups, named in the "Game details" row. The row's text does not grow with the report
 * (decisions 131 and 175: two lines on a desktop, a phone's dialog as tall as before), so the
 * smaller groups are not listed one by one.
 */
const GROUP_WORDS: [keyof FeedbackDetails, string][] = [
  ['build', 'game version'],
  ['device', 'browser'],
  ['screen', 'screen'],
  ['settings', 'settings'],
  ['tank', 'tank'],
  ['run', 'run'],
];

const capitalised = (words: string[]) => {
  const text = words.join(', ');
  return text ? text[0].toUpperCase() + text.slice(1) : '';
};

/**
 * The rows for what is really sent, in mockup B's order: the screenshot, the save (the profile and
 * the run, whichever are sent) and the game details, of which only the groups they hold are named.
 */
export function feedbackSentItems(
  details: FeedbackDetails,
  files: FeedbackFilesSent = {},
): FeedbackSentItem[] {
  const items: FeedbackSentItem[] = [];
  if (files.screenshot) items.push({ id: 'screenshot', title: 'Screenshot', text: '' });
  const save = [...(files.profile ? ['profile'] : []), ...(files.run ? ['run'] : [])];
  if (save.length > 0) items.push({ id: 'save', title: 'Save', text: capitalised(save) });
  // A run group holding only the saved run's frame count is not a run in progress: no "run" word.
  const present = (group: keyof FeedbackDetails) =>
    group === 'run' ? isLiveRun(details.run) : details[group] !== undefined;
  const words = GROUP_WORDS.filter(([group]) => present(group)).map(([, w]) => w);
  items.push({ id: 'details', title: 'Game details', text: capitalised(words) });
  // The diagnostics file has no row: it is part of the game details and goes with them
  // (decisions 131 and 175: a row more makes the phone's dialog taller).
  return items;
}

/** The settings as a report carries them: the values and the bindings, nothing else. */
export function feedbackSettings(settings: Settings): FeedbackSettings {
  const bindings: Record<string, string> = {};
  for (const prefix of ['h', 'g'] as const)
    for (let n = 1; n <= 9; n++) {
      const key = `${prefix}${n}` as keyof Settings;
      bindings[key] = String(settings[key]);
    }
  return {
    drawSize: settings.drawSize,
    soundVolume: settings.soundVolume,
    musicVolume: settings.musicVolume,
    shake: settings.shake,
    efficient: settings.efficient,
    swapSticks: settings.swapSticks,
    aimAssist: settings.aimAssist,
    bindings,
  };
}
