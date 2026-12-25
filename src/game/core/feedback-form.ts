/**
 * The Feedback dialog's rules (docs/feedback-plan.md, section 9, level 1): the message cap, the
 * optional category, what a send's answer means and what the "Sent with your message" column
 * lists. Pure: no browser, no network; the dialog and the feedback service use it.
 */
import { cutStacks } from './crash-report';
import type { Settings } from './types';
import type { FeedbackDetails, FeedbackSettings } from './feedback-details';

/** Decision 22: at most 2,000 characters. Counted as the backend counts them, by code point. */
export const FEEDBACK_MAX_CHARACTERS = 2000;

/**
 * Decision 107 (changed 2026-12-19, docs/preview-dev-tools-spec.md section 0): Bug, Idea, Other and
 * Performance; none has to be picked. The values are the backend's.
 */
export const FEEDBACK_CATEGORIES = [
  { value: 'bug', label: 'Bug' },
  { value: 'idea', label: 'Idea' },
  { value: 'performance', label: 'Performance' },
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
 * backend's own field: the picture of the game, the save (the profile) and the run checkpoint.
 */
export const FEEDBACK_FILE_FIELDS = ['screenshot', 'profile', 'run'] as const;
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
 * A performance recording (preview developer tools, docs/preview-dev-tools-spec.md, section 5):
 * its own field, attached by the performance panel's Send (`send`'s `performance`), never part of
 * `FEEDBACK_FILE_FIELDS`.
 */
export const FEEDBACK_PERFORMANCE_MAX_BYTES = 250 * 1024;
export const FEEDBACK_PERFORMANCE_MAX_UNZIPPED_BYTES = 2.5 * 1024 * 1024;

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
 * - `refused-too-large`: the backend answered that it is over its cap (413); the report was sent
 *   again without it;
 * - `refused`: the backend refused the report's files (400); it was sent again as text alone;
 * - `timed-out`: it was not ready within its time limit, so the report goes without it.
 */
export const FEEDBACK_LEFT_OUT_REASONS = [
  'none',
  'unreadable',
  'failed',
  'cannot-encode',
  'cannot-zip',
  'too-large',
  'refused-too-large',
  'refused',
  'timed-out',
] as const;
export type FeedbackLeftOutReason = (typeof FEEDBACK_LEFT_OUT_REASONS)[number];

/** How long each part of a report (picture, save, run) may take to be made. */
export const FEEDBACK_PART_LIMIT_MS = 5000;
/** The dialog's own limit, a little longer: for a set of files that never comes at all. */
export const FEEDBACK_FILES_LIMIT_MS = FEEDBACK_PART_LIMIT_MS + 1000;

/** One file left out of a report, and why (decision 130). */
export interface FeedbackLeftOut {
  file: FeedbackFileField;
  reason: FeedbackLeftOutReason;
}

/**
 * The files the backend refused in its answer, to be left out of the same report sent again: the
 * files are checked before the Turnstile token is (step 3 of the route), so the token still holds.
 * A 413 `attachment_too_large` names its file; any other 400 of a report that carried files is
 * taken to be about them, so the report goes again as text alone (level 1). Null: the answer is
 * the outcome. Every resend carries fewer files, so this ends.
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
  if (status === 400) return sent.map((file) => ({ file, reason: 'refused' }));
  return null;
}

/**
 * The most the details may weigh as JSON, as the backend checks them
 * (`MAX_FEEDBACK_DETAILS_BYTES`): over it the whole report is refused (413 `details_too_large`).
 */
export const FEEDBACK_DETAILS_MAX_BYTES = 32 * 1024;

/**
 * The details as the report sends them: JSON within the backend's limit. While the JSON is over the
 * limit, a crash report's oldest log line goes first, then the oldest error (decision 132), then the
 * ends of the stacks (photoreal-only spec, section 4b). Each error message is cut at 500 characters
 * (`clipErrorMessage`), so one error weighs at most about 3 KB and the newest alone cannot push out
 * all the others.
 */
export function detailsJson(details: FeedbackDetails, max = FEEDBACK_DETAILS_MAX_BYTES): string {
  const bytes = (text: string) => new TextEncoder().encode(text).length;
  let fitted = details;
  let json = JSON.stringify(fitted);
  while (bytes(json) > max) {
    if (fitted.crash?.log?.length)
      fitted = { ...fitted, crash: { ...fitted.crash, log: fitted.crash.log.slice(1) } };
    else if (fitted.errors?.length) fitted = { ...fitted, errors: fitted.errors.slice(1) };
    else {
      const crash = fitted.crash && cutStacks(fitted.crash);
      if (!crash) break;
      fitted = { ...fitted, crash };
    }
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

/** Which files a report sends: what the "Sent with your message" column lists. */
export type FeedbackFilesSent = Partial<Record<FeedbackFileField | 'performance', boolean>>;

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
  /** A line under the value that says what the value may hold. */
  note?: string;
  /** A part that was to be sent and is not: its row stays, without the tick. */
  notIncluded?: boolean;
}

const LEFT_OUT_TITLES: Record<FeedbackFileField, string> = {
  screenshot: 'Screenshot',
  profile: 'Profile',
  run: 'Run',
};

/**
 * The row of a part that could not be made. `none` is no failure: there was nothing of it, so it
 * has no row.
 */
const notIncluded = (
  leftOut: readonly FeedbackLeftOut[],
  files: readonly FeedbackFileField[],
): FeedbackSentItem[] =>
  files
    .filter((file) => leftOut.some((left) => left.file === file && left.reason !== 'none'))
    .map((file) => ({
      id: `left-out-${file}`,
      title: LEFT_OUT_TITLES[file],
      text: 'Not included',
      notIncluded: true,
    }));

/** The line under the Error row of a loading or crash report (photoreal-only spec, section 4b). */
export const FEEDBACK_ERROR_NOTE =
  'Error text is sent as it is. It can hold web addresses or file names.';

const GROUP_WORDS: [keyof FeedbackDetails, string][] = [
  ['build', 'game version'],
  ['page', 'page'],
  ['device', 'browser'],
  ['screen', 'screen'],
  ['graphics', 'graphics'],
  ['input', 'input'],
  ['settings', 'settings'],
  ['tank', 'tank'],
  ['run', 'run'],
  ['profile', 'profile'],
  ['loading', 'loading'],
  ['crash', 'the crash'],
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
  leftOut: readonly FeedbackLeftOut[] = [],
): FeedbackSentItem[] {
  const items: FeedbackSentItem[] = [];
  if (files.screenshot) items.push({ id: 'screenshot', title: 'Screenshot', text: '' });
  items.push(...notIncluded(leftOut, ['screenshot']));
  const save = [...(files.profile ? ['profile'] : []), ...(files.run ? ['run'] : [])];
  if (save.length > 0) items.push({ id: 'save', title: 'Save', text: capitalised(save) });
  items.push(...notIncluded(leftOut, ['profile', 'run']));
  if (files.performance)
    items.push({ id: 'performance', title: 'Performance recording', text: 'Frame times, memory' });
  // A report about loading or a crash names the values it is most likely to hold something private
  // or personal in, each with its value (photoreal-only spec, sections 3 and 4b).
  const { loading, crash } = details;
  if (loading || crash) {
    // The crash's own error; else the one that ended the start, else the film shader's log, else
    // the last error caught.
    const error = crash
      ? [crash.name, crash.message].filter(Boolean).join(': ')
      : (loading!.error ?? (loading!.shaderLog || details.errors?.at(-1)?.message) ?? '');
    items.push({
      id: 'error',
      title: 'Error',
      text: error || 'none caught',
      note: FEEDBACK_ERROR_NOTE,
    });
    items.push({
      id: 'graphics-chip',
      title: 'Graphics chip',
      text:
        details.graphics?.renderer ||
        (loading?.deviceChecked === false ? 'not checked yet' : 'not available'),
    });
    const browser = [details.device?.browser, details.device?.browserVersion].filter(Boolean);
    items.push({ id: 'browser', title: 'Browser', text: browser.join(' ') || 'unknown' });
    items.push({ id: 'version', title: 'Game version', text: details.build.version });
    // "Level", never "Wave": a normal run has no wave number.
    if (crash && details.run?.level !== undefined)
      items.push({ id: 'level', title: 'Level', text: String(details.run.level) });
    if (crash && details.tank?.code)
      items.push({ id: 'tank', title: 'Tank', text: details.tank.code });
  }
  const words = GROUP_WORDS.filter(([group]) => details[group] !== undefined).map(([, w]) => w);
  items.push({ id: 'details', title: 'Game details', text: capitalised(words) });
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
