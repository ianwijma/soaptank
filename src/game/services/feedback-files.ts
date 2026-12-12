/**
 * The files of a feedback report, in the browser (docs/feedback-plan.md, sections 4, 6 and 7,
 * level 2): the picture of the game, the save (the profile file) and the run checkpoint. Each is
 * made to fit the backend's cap (`core/feedback-form.ts`) or left out; nothing here throws, and a
 * file that cannot be made is simply not sent (the report goes as text, level 1).
 */
import {
  FEEDBACK_SAVE_MAX_BYTES,
  FEEDBACK_SAVE_MAX_UNZIPPED_BYTES,
  FEEDBACK_SCREENSHOT_MAX_BYTES,
  screenshotTries,
  type FeedbackFileField,
  type FeedbackFilesSent,
  type ScreenshotTry,
} from '../core/feedback-form';
import { runSaves } from './run-saves';

/** The files ready to send, each under its field. A missing one is not sent. */
export type FeedbackFiles = Partial<Record<FeedbackFileField, Blob>>;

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
 * The picture of the game as it is on screen now, as one canvas, or null when there is none: the
 * stage's canvases drawn in their order and places, over the part of the window they cover, at the
 * finest resolution among them. Read in the same task as the game's last render (a WebGL canvas
 * keeps no picture after it is shown), so the caller renders it first (`StageRuntime.presentPicture`).
 */
export function captureStage(
  root: ParentNode,
  window: { width: number; height: number } = { width: innerWidth, height: innerHeight },
): HTMLCanvasElement | null {
  try {
    const layers = STAGE_CANVASES.flatMap((selector) => [
      ...root.querySelectorAll<HTMLCanvasElement>(selector),
    ])
      .map((canvas) => ({ canvas, rect: canvas.getBoundingClientRect() }))
      .filter(
        ({ canvas, rect }) =>
          canvas.width > 0 && canvas.height > 0 && rect.width > 0 && rect.height > 0,
      );
    if (layers.length === 0) return null;
    const left = Math.max(0, Math.min(...layers.map(({ rect }) => rect.left)));
    const top = Math.max(0, Math.min(...layers.map(({ rect }) => rect.top)));
    const right = Math.min(window.width, Math.max(...layers.map(({ rect }) => rect.right)));
    const bottom = Math.min(window.height, Math.max(...layers.map(({ rect }) => rect.bottom)));
    if (right <= left || bottom <= top) return null;
    const ratio = Math.max(...layers.map(({ canvas, rect }) => canvas.width / rect.width));
    const picture = document.createElement('canvas');
    picture.width = Math.max(1, Math.round((right - left) * ratio));
    picture.height = Math.max(1, Math.round((bottom - top) * ratio));
    const context = picture.getContext('2d');
    if (!context) return null;
    for (const { canvas, rect } of layers)
      context.drawImage(
        canvas,
        (rect.left - left) * ratio,
        (rect.top - top) * ratio,
        rect.width * ratio,
        rect.height * ratio,
      );
    return picture;
  } catch {
    return null;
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
 * the whole picture down through smaller sizes and lower qualities. Null when none fits.
 */
export async function fitScreenshot(
  width: number,
  height: number,
  encode: PictureEncoder,
  cap = FEEDBACK_SCREENSHOT_MAX_BYTES,
): Promise<Blob | null> {
  let type: 'image/webp' | 'image/jpeg' = 'image/webp';
  for (const attempt of screenshotTries(width, height)) {
    let blob = await encode(attempt, type);
    if (type === 'image/webp' && blob?.type !== type) {
      type = 'image/jpeg';
      blob = await encode(attempt, type);
    }
    if (!blob || blob.type !== type) return null;
    if (blob.size > 0 && blob.size <= cap) return blob;
  }
  return null;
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
 * A save as the backend takes it: the JSON text gzipped in the browser (`CompressionStream`), or
 * null when it is over a cap (zipped, or unzipped at 10 times that) or the browser cannot zip.
 */
export async function gzipSave(
  text: string,
  cap = FEEDBACK_SAVE_MAX_BYTES,
  unzippedCap = FEEDBACK_SAVE_MAX_UNZIPPED_BYTES,
): Promise<Blob | null> {
  try {
    const bytes = new TextEncoder().encode(text);
    if (bytes.length > unzippedCap || typeof CompressionStream === 'undefined') return null;
    const zipped = new Blob([bytes]).stream().pipeThrough(new CompressionStream('gzip'));
    const blob = new Blob([await new Response(zipped).arrayBuffer()], { type: 'application/gzip' });
    return blob.size <= cap ? blob : null;
  } catch {
    return null;
  }
}

/** The slot's run checkpoint as the run store holds it (IndexedDB `soaptank.runs`), or null. */
export async function readRunSave(slot: number): Promise<string | null> {
  try {
    const read = await runSaves.read(slot);
    return read.status === 'ok' ? JSON.stringify(read.checkpoint) : null;
  } catch {
    return null;
  }
}

/**
 * The report's files, each made on its own: one that fails or is over its cap is left out, the
 * others still go. Never rejects.
 */
export async function collectFeedbackFiles({
  picture,
  profile,
  run,
}: {
  picture: HTMLCanvasElement | null;
  /** The profile file's text (the save). */
  profile: string | null;
  run: Promise<string | null> | null;
}): Promise<FeedbackFiles> {
  const [screenshot, profileFile, runFile] = await Promise.all([
    picture
      ? fitScreenshot(picture.width, picture.height, canvasEncoder(picture)).catch(() => null)
      : null,
    profile === null ? null : gzipSave(profile),
    run ? run.then((text) => (text === null ? null : gzipSave(text))).catch(() => null) : null,
  ]);
  const files: FeedbackFiles = {};
  if (screenshot) files.screenshot = screenshot;
  if (profileFile) files.profile = profileFile;
  if (runFile) files.run = runFile;
  return files;
}
