/**
 * The files of a feedback report, in the browser (docs/feedback-plan.md, sections 4, 6 and 7,
 * level 2): the picture of the game, the save (the profile file) and the run checkpoint. Each is
 * made to fit the backend's cap (`core/feedback-form.ts`) or left out; nothing here throws, and a
 * file that cannot be made is simply not sent (the report goes as text, level 1). Each one left
 * out comes with its reason, which the game details list (decision 130).
 */
import {
  FEEDBACK_FILE_FIELDS,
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
import { runSaves } from './run-saves';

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
};

export function filesSent(files: FeedbackFiles): FeedbackFilesSent {
  return { screenshot: !!files.screenshot, profile: !!files.profile, run: !!files.run };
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

/** Encodes a picture at one try's size and quality as `type`; null when the browser gives none. */
export type PictureEncoder = (
  attempt: ScreenshotTry,
  type: 'image/webp' | 'image/jpeg',
) => Promise<Blob | null>;

/**
 * The first encoding that fits the cap (section 6): WebP, or JPEG when the browser cannot encode
 * WebP (iOS Safari answers a WebP request with a PNG, so the type is checked after encoding), from
 * the whole picture down through smaller sizes and lower qualities. Else why not: `too-large` when
 * none fits, `cannot-encode` when the browser gives no WebP or JPEG picture (or only empty ones).
 */
export async function fitScreenshot(
  width: number,
  height: number,
  encode: PictureEncoder,
  cap = FEEDBACK_SCREENSHOT_MAX_BYTES,
): Promise<Blob | 'too-large' | 'cannot-encode'> {
  let type: 'image/webp' | 'image/jpeg' = 'image/webp';
  let tooLarge = false;
  for (const attempt of screenshotTries(width, height)) {
    let blob = await encode(attempt, type);
    if (type === 'image/webp' && blob?.type !== type) {
      type = 'image/jpeg';
      blob = await encode(attempt, type);
    }
    if (!blob || blob.type !== type) return 'cannot-encode';
    if (blob.size > 0 && blob.size <= cap) return blob;
    if (blob.size > cap) tooLarge = true;
  }
  return tooLarge ? 'too-large' : 'cannot-encode';
}

/** A canvas encoder: the picture drawn at each try's size, then `toBlob`. */
export function canvasEncoder(picture: HTMLCanvasElement): PictureEncoder {
  let scaled: HTMLCanvasElement | null = null;
  return (attempt, type) => {
    let source = picture;
    if (attempt.width !== picture.width || attempt.height !== picture.height) {
      if (!scaled || scaled.width !== attempt.width || scaled.height !== attempt.height) {
        scaled = document.createElement('canvas');
        scaled.width = attempt.width;
        scaled.height = attempt.height;
        const context = scaled.getContext('2d');
        if (!context) return Promise.resolve(null);
        context.imageSmoothingQuality = 'high';
        context.drawImage(picture, 0, 0, attempt.width, attempt.height);
      }
      source = scaled;
    }
    return new Promise<Blob | null>((resolve) => {
      try {
        source.toBlob(resolve, type, attempt.quality);
      } catch {
        resolve(null);
      }
    });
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
): Promise<Blob | 'too-large' | 'cannot-zip' | 'failed'> {
  try {
    const bytes = new TextEncoder().encode(text);
    if (bytes.length > unzippedCap) return 'too-large';
    if (typeof CompressionStream === 'undefined') return 'cannot-zip';
    const zipped = new Blob([bytes]).stream().pipeThrough(new CompressionStream('gzip'));
    const blob = new Blob([await new Response(zipped).arrayBuffer()], { type: 'application/gzip' });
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

/** A save, gzipped, or why it is not sent. */
async function saveFile(save: Promise<SaveText>): Promise<Blob | FeedbackLeftOutReason> {
  try {
    const read = await save;
    return 'text' in read ? await gzipSave(read.text) : read.leftOut;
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
}: {
  picture: StageCapture;
  /** The profile file's text (the save). */
  profile: SaveText;
  /** The run checkpoint (`readRunSave`). */
  run: SaveText | Promise<SaveText>;
}): Promise<FeedbackFileSet> {
  const made: Record<FeedbackFileField, Promise<Blob | FeedbackLeftOutReason>> = {
    screenshot:
      'picture' in picture
        ? fitScreenshot(
            picture.picture.width,
            picture.picture.height,
            canvasEncoder(picture.picture),
          ).catch(() => 'failed' as const)
        : Promise.resolve(picture.leftOut),
    profile: saveFile(Promise.resolve(profile)),
    run: saveFile(Promise.resolve(run)),
  };
  const set: FeedbackFileSet = { files: {}, leftOut: [] };
  for (const file of FEEDBACK_FILE_FIELDS) {
    const result = await made[file];
    if (typeof result === 'string') set.leftOut.push({ file, reason: result });
    else set.files[file] = result;
  }
  return set;
}
