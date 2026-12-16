/**
 * The files of a feedback report, in the browser (docs/feedback-plan.md, sections 4, 6 and 7,
 * level 2): the picture of the game, the save (the profile file) and the run checkpoint. Each is
 * made to fit the backend's cap (`core/feedback-form.ts`) or left out; nothing here throws, and a
 * file that cannot be made is simply not sent (the report goes as text, level 1). Each one left
 * out comes with its reason, which the game details list (decision 130).
 */
// Only the type: the builder is loaded when Feedback opens, not with the game.
import type { FeedbackDiagnostics } from '../core/feedback-diagnostics';
import {
  FEEDBACK_DIAGNOSTICS_TIMEOUT_MS,
  FEEDBACK_FILE_FIELDS,
  FEEDBACK_LOOKUP_TIMEOUT_MS,
  FEEDBACK_SCREENSHOT_TIMEOUT_MS,
  FEEDBACK_SAVE_MAX_BYTES,
  FEEDBACK_SAVE_MAX_UNZIPPED_BYTES,
  FEEDBACK_SCREENSHOT_MAX_BYTES,
  screenshotTries,
  type FeedbackFileField,
  type FeedbackFilesSent,
  type FeedbackLeftOut,
  type FeedbackLeftOutReason,
  type ScreenshotTry,
} from '../core/feedback-form';
import { TIMED_OUT, within } from './feedback-bound';
import { runSaves, type RunSave } from './run-saves';

/** The files ready to send, each under its field. A missing one is not sent. */
export type FeedbackFiles = Partial<Record<FeedbackFileField, Blob>>;

/** A report's files and the ones left out, with why (decision 130), in the fields' order. */
export interface FeedbackFileSet {
  files: FeedbackFiles;
  leftOut: FeedbackLeftOut[];
}

/** The picture of the stage, or why there is none. */
export type StageCapture = { picture: HTMLCanvasElement } | { leftOut: 'none' | 'failed' };

/** The file names the form gives them; the backend names the files by their bytes. */
export const FEEDBACK_FILE_NAMES: Record<FeedbackFileField, (file: Blob) => string> = {
  screenshot: (file) => (file.type === 'image/jpeg' ? 'screenshot.jpg' : 'screenshot.webp'),
  profile: () => 'profile.json.gz',
  run: () => 'run.json.gz',
  diagnostics: () => 'diagnostics.json.gz',
};

export function filesSent(files: FeedbackFiles): FeedbackFilesSent {
  return {
    screenshot: !!files.screenshot,
    profile: !!files.profile,
    run: !!files.run,
    diagnostics: !!files.diagnostics,
  };
}

/**
 * The stage's canvases, bottom to top: the particle background, the game (a run's WebGL canvas,
 * only while a run is on screen) and the screen flashes. Panels, the pause screen and the menu are
 * DOM over them, so they are not in the picture (section 7); the portraits inside panels are left
 * out on purpose.
 */
const STAGE_CANVASES = ['.main-background canvas', '.game-canvas canvas', 'canvas.main-flashes'];

/**
 * The picture of the game as it is on screen now, as one canvas: the stage's canvases drawn in
 * their order and places, over the part of the window they cover, at the finest resolution among
 * them. Read in the same task as the game's last render (a WebGL canvas keeps no picture after it
 * is shown), so the caller renders it first (`StageRuntime.presentPicture`). `none`: no canvas is
 * on screen; `failed`: the browser could not draw them into one.
 */
export function captureStage(
  root: ParentNode,
  window: { width: number; height: number } = { width: innerWidth, height: innerHeight },
): StageCapture {
  try {
    const layers = STAGE_CANVASES.flatMap((selector) => [
      ...root.querySelectorAll<HTMLCanvasElement>(selector),
    ])
      .map((canvas) => ({ canvas, rect: canvas.getBoundingClientRect() }))
      .filter(
        ({ canvas, rect }) =>
          canvas.width > 0 && canvas.height > 0 && rect.width > 0 && rect.height > 0,
      );
    if (layers.length === 0) return { leftOut: 'none' };
    const left = Math.max(0, Math.min(...layers.map(({ rect }) => rect.left)));
    const top = Math.max(0, Math.min(...layers.map(({ rect }) => rect.top)));
    const right = Math.min(window.width, Math.max(...layers.map(({ rect }) => rect.right)));
    const bottom = Math.min(window.height, Math.max(...layers.map(({ rect }) => rect.bottom)));
    if (right <= left || bottom <= top) return { leftOut: 'none' };
    const ratio = Math.max(...layers.map(({ canvas, rect }) => canvas.width / rect.width));
    const picture = document.createElement('canvas');
    picture.width = Math.max(1, Math.round((right - left) * ratio));
    picture.height = Math.max(1, Math.round((bottom - top) * ratio));
    const context = picture.getContext('2d');
    if (!context) return { leftOut: 'failed' };
    for (const { canvas, rect } of layers)
      context.drawImage(
        canvas,
        (rect.left - left) * ratio,
        (rect.top - top) * ratio,
        rect.width * ratio,
        rect.height * ratio,
      );
    return { picture };
  } catch {
    return { leftOut: 'failed' };
  }
}

/**
 * Encodes a picture at one try's size and quality as `type`; null when the browser gives none. It
 * throws when the browser refuses to read the picture: a `SecurityError` for a tainted canvas.
 */
export type PictureEncoder = (
  attempt: ScreenshotTry,
  type: 'image/webp' | 'image/jpeg',
) => Promise<Blob | null>;

/** The browser will not let the picture be read (a tainted canvas): no size can help. */
const isSecurityError = (error: unknown) =>
  typeof error === 'object' &&
  error !== null &&
  (error as { name?: unknown }).name === 'SecurityError';

/**
 * The first encoding that fits the cap (section 6): WebP, or JPEG when the browser cannot encode
 * WebP (iOS Safari answers a WebP request with a PNG, so the type is checked after encoding), from
 * the whole picture down through smaller sizes and lower qualities. A try that gives no picture at
 * all (a canvas too large for the browser, no memory) tries JPEG at that size, then the next size;
 * only a picture of another type switches to JPEG for good. Else why not: `too-large` when none
 * fits; `failed` when the browser will not let the picture be read (a tainted canvas) or every
 * try that gave nothing threw; `cannot-encode` when the browser gives no WebP or JPEG picture (or
 * only empty ones).
 */
export async function fitScreenshot(
  width: number,
  height: number,
  encode: PictureEncoder,
  cap = FEEDBACK_SCREENSHOT_MAX_BYTES,
  ms = FEEDBACK_SCREENSHOT_TIMEOUT_MS,
): Promise<Blob | 'too-large' | 'cannot-encode' | 'failed' | 'timed-out'> {
  let type: 'image/webp' | 'image/jpeg' = 'image/webp';
  let tooLarge = false;
  let threw = false;
  // One deadline for all the tries together: nine sizes at two qualities, each also as JPEG,
  // could add up to far more than any one of them takes.
  const deadline = performance.now() + ms;
  /** One try (bounded: a `toBlob` that never calls back); `tainted` when the picture cannot be read. */
  const encodeOnce = async (attempt: ScreenshotTry, as: typeof type) => {
    try {
      const left = deadline - performance.now();
      if (left <= 0) return 'timed-out' as const;
      const made = await within(encode(attempt, as), left);
      return made === TIMED_OUT ? ('timed-out' as const) : made;
    } catch (error) {
      if (isSecurityError(error)) return 'tainted' as const;
      threw = true;
      return null;
    }
  };
  for (const attempt of screenshotTries(width, height)) {
    let asked = type;
    let blob = await encodeOnce(attempt, asked);
    if (blob === 'tainted') return 'failed';
    if (blob === 'timed-out') return 'timed-out';
    if (asked === 'image/webp' && blob?.type !== asked) {
      // A picture of another type: this browser has no WebP, JPEG from now on. No picture at all
      // may be this size alone, so JPEG is tried for this size only.
      if (blob) type = 'image/jpeg';
      asked = 'image/jpeg';
      blob = await encodeOnce(attempt, asked);
      if (blob === 'tainted') return 'failed';
      if (blob === 'timed-out') return 'timed-out';
    }
    if (blob === null) continue;
    // It answers, but with neither WebP nor JPEG: no size changes that.
    if (blob.type !== asked) return 'cannot-encode';
    if (blob.size > 0 && blob.size <= cap) return blob;
    if (blob.size > cap) tooLarge = true;
  }
  return tooLarge ? 'too-large' : threw ? 'failed' : 'cannot-encode';
}

/**
 * A canvas encoder: the picture drawn at each try's size, then `toBlob`. A `SecurityError` (a
 * tainted canvas) or any other throw reaches `fitScreenshot`.
 */
export function canvasEncoder(picture: HTMLCanvasElement): PictureEncoder {
  let scaled: HTMLCanvasElement | null = null;
  return async (attempt, type) => {
    let source = picture;
    if (attempt.width !== picture.width || attempt.height !== picture.height) {
      if (!scaled || scaled.width !== attempt.width || scaled.height !== attempt.height) {
        // Kept only once drawn, so a later try at this size never reads an empty canvas.
        scaled = null;
        const canvas = document.createElement('canvas');
        canvas.width = attempt.width;
        canvas.height = attempt.height;
        const context = canvas.getContext('2d');
        if (!context) return null;
        context.imageSmoothingQuality = 'high';
        context.drawImage(picture, 0, 0, attempt.width, attempt.height);
        scaled = canvas;
      }
      source = scaled;
    }
    return new Promise<Blob | null>((resolve) => source.toBlob(resolve, type, attempt.quality));
  };
}

/**
 * A save as the backend takes it: the JSON text gzipped in the browser (`CompressionStream`). Else
 * why not: `too-large` over a cap (zipped, or unzipped at 10 times that), `cannot-zip` when the
 * browser cannot zip, `failed` when zipping fails.
 */
export async function gzipSave(
  text: string,
  cap = FEEDBACK_SAVE_MAX_BYTES,
  unzippedCap = FEEDBACK_SAVE_MAX_UNZIPPED_BYTES,
  ms = FEEDBACK_LOOKUP_TIMEOUT_MS,
): Promise<Blob | 'too-large' | 'cannot-zip' | 'failed' | 'timed-out'> {
  try {
    const bytes = new TextEncoder().encode(text);
    if (bytes.length > unzippedCap) return 'too-large';
    if (typeof CompressionStream === 'undefined') return 'cannot-zip';
    const zipped = new Blob([bytes]).stream().pipeThrough(new CompressionStream('gzip'));
    const buffer = await within(new Response(zipped).arrayBuffer(), ms);
    if (buffer === TIMED_OUT) return 'timed-out';
    const blob = new Blob([buffer], { type: 'application/gzip' });
    return blob.size <= cap ? blob : 'too-large';
  } catch {
    return 'failed';
  }
}

/** A save's JSON text, or why there is none to send. */
export type SaveText = { text: string } | { leftOut: 'none' | 'unreadable' | 'failed' };

/**
 * The slot's run checkpoint as the run store holds it (IndexedDB `soaptank.runs`), or why there is
 * none: `none` (nothing saved for the slot), `unreadable` or `failed` (the store's own answers).
 */
export async function readRunSave(slot: number): Promise<SaveText> {
  try {
    const read = await runSaves.read(slot);
    return read.status === 'ok'
      ? { text: JSON.stringify(read.checkpoint) }
      : { leftOut: read.status };
  } catch {
    return { leftOut: 'failed' };
  }
}

/**
 * The frame count of a saved run, from the text `readRunSave` gives: the stored record, a
 * `RunSave` (`{ profileId, checkpoint: { stats: { frames } } }`). Null for anything else.
 */
export function savedRunFrames(text: string): number | null {
  try {
    const save: Partial<RunSave> | null = JSON.parse(text);
    const frames: unknown = save?.checkpoint?.stats?.frames;
    return typeof frames === 'number' && Number.isFinite(frames) ? frames : null;
  } catch {
    return null;
  }
}

/** A save, gzipped, or why it is not sent. */
async function saveFile(
  save: Promise<SaveText>,
  ms: number,
): Promise<Blob | FeedbackLeftOutReason> {
  try {
    const read = await within(save, ms);
    if (read === TIMED_OUT) return 'timed-out';
    return 'text' in read ? await gzipSave(read.text, undefined, undefined, ms) : read.leftOut;
  } catch {
    return 'failed';
  }
}

/** The diagnostics as built, or why there are none (a builder that failed is `failed`). */
export type DiagnosticsSource =
  { diagnostics: FeedbackDiagnostics } | { leftOut: 'none' | 'failed' };

/**
 * The diagnostics file: gzipped, and while it is over a cap (zipped, or unzipped at 10 times that)
 * the parts go in the order of `DIAGNOSTICS_TRIMS`. Still too large: `too-large`.
 */
export async function diagnosticsFile(
  source: DiagnosticsSource | Promise<DiagnosticsSource>,
  cap = FEEDBACK_SAVE_MAX_BYTES,
  unzippedCap = FEEDBACK_SAVE_MAX_UNZIPPED_BYTES,
  ms = FEEDBACK_DIAGNOSTICS_TIMEOUT_MS,
): Promise<Blob | FeedbackLeftOutReason> {
  // One deadline for everything: the source (the storage names and the builder's load), the
  // import, the trims and every zip. Each step gets what is left of it.
  const deadline = performance.now() + ms;
  const left = () => Math.max(1, deadline - performance.now());
  const work = async (): Promise<Blob | FeedbackLeftOutReason> => {
    const read = await within(Promise.resolve(source), left());
    if (read === TIMED_OUT) return 'timed-out';
    if (!('diagnostics' in read)) return read.leftOut;
    let last: Awaited<ReturnType<typeof gzipSave>> = 'failed';
    // Already loaded with the source, so this costs no wait; a failed load is `failed` below.
    const { trimDiagnostics } = await import('../core/feedback-diagnostics');
    const trimmed = await trimDiagnostics(read.diagnostics, async (json) => {
      last = await gzipSave(json, cap, unzippedCap, left());
      return last === 'too-large';
    });
    return trimmed.fits ? last : 'too-large';
  };
  try {
    const made = await within(work(), ms);
    return made === TIMED_OUT ? 'timed-out' : made;
  } catch {
    return 'failed';
  }
}

/**
 * The report's files, each made on its own: one that fails or is over its cap is left out, with
 * its reason, and the others still go. Never rejects.
 */
export async function collectFeedbackFiles({
  picture,
  profile,
  run,
  diagnostics = { leftOut: 'none' },
  boundMs = FEEDBACK_LOOKUP_TIMEOUT_MS,
  screenshotMs = FEEDBACK_SCREENSHOT_TIMEOUT_MS,
  diagnosticsMs = FEEDBACK_DIAGNOSTICS_TIMEOUT_MS,
}: {
  picture: StageCapture;
  /** The profile file's text (the save). */
  profile: SaveText;
  /** The run checkpoint (`readRunSave`). */
  run: SaveText | Promise<SaveText>;
  /** The diagnostics file's content (`buildFeedbackDiagnostics`). */
  diagnostics?: DiagnosticsSource | Promise<DiagnosticsSource>;
  /** The bound of each lookup and each save's zip (`FEEDBACK_LOOKUP_TIMEOUT_MS`); small in tests. */
  boundMs?: number;
  /** The one deadline of all the screenshot's tries together; small in tests. */
  screenshotMs?: number;
  /** The one deadline of the whole diagnostics file; small in tests. */
  diagnosticsMs?: number;
}): Promise<FeedbackFileSet> {
  const made: Record<FeedbackFileField, Promise<Blob | FeedbackLeftOutReason>> = {
    screenshot:
      'picture' in picture
        ? fitScreenshot(
            picture.picture.width,
            picture.picture.height,
            canvasEncoder(picture.picture),
            undefined,
            screenshotMs,
          ).catch(() => 'failed' as const)
        : Promise.resolve(picture.leftOut),
    profile: saveFile(Promise.resolve(profile), boundMs),
    run: saveFile(Promise.resolve(run), boundMs),
    diagnostics: diagnosticsFile(diagnostics, undefined, undefined, diagnosticsMs),
  };
  const set: FeedbackFileSet = { files: {}, leftOut: [] };
  for (const file of FEEDBACK_FILE_FIELDS) {
    const result = await made[file];
    if (typeof result === 'string') set.leftOut.push({ file, reason: result });
    else set.files[file] = result;
  }
  return set;
}
