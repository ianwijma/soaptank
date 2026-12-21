/**
 * The files of a feedback report (docs/feedback-plan.md, sections 4 and 6, level 2): checked here
 * before anything counts, then committed to the `attachments` branch of the feedback repository
 * (decision 4) in one commit per report through GitHub's Git Data API, in the folder named after
 * the report's issue number (decision 122).
 *
 * A report may carry at most these three files, each under its own field, each at most once
 * (decision 22 for the caps). What a file is comes from its bytes, never from the type or name the
 * client sent: a screenshot's container is read far enough to find its size. Every file is
 * optional: a text-only report (level 1) sends none, and the client leaves out a file over its cap
 * (section 6).
 */

export const MAX_SCREENSHOT_BYTES = 250 * 1024;
export const MAX_SAVE_BYTES = 500 * 1024;
/** The unzipped size of a save may be 10 times its zipped cap, checked here (decision 22). */
export const MAX_SAVE_UNZIPPED_BYTES = 10 * MAX_SAVE_BYTES;

export const ATTACHMENT_BRANCH = 'attachments';
/** How often a write to the branch is tried when another report moved it first (decision 123). */
export const MAX_REF_ATTEMPTS = 3;

/**
 * A performance recording of the preview developer tools (docs/preview-dev-tools-spec.md,
 * section 5): gzipped JSON like a save, with its own caps.
 */
export const MAX_PERFORMANCE_BYTES = 250 * 1024;
export const MAX_PERFORMANCE_UNZIPPED_BYTES = 2.5 * 1024 * 1024;

export type AttachmentField = 'screenshot' | 'profile' | 'run' | 'performance';
export const ATTACHMENT_FIELDS: readonly AttachmentField[] = [
  'screenshot',
  'profile',
  'run',
  'performance',
];

/** A checked file: its name on the branch and its bytes. */
export interface Attachment {
  field: AttachmentField;
  name: string;
  bytes: Uint8Array;
}

export type AttachmentProblem =
  | { status: 400; message: string }
  | { status: 413; error: 'attachment_too_large'; field: AttachmentField };

const startsWith = (bytes: Uint8Array, prefix: readonly number[], at = 0) =>
  prefix.every((byte, i) => bytes[at + i] === byte);

const RIFF = [0x52, 0x49, 0x46, 0x46];
const WEBP = [0x57, 0x45, 0x42, 0x50];
const JPEG = [0xff, 0xd8, 0xff];
/** Gzip's magic number and its only compression method, deflate. */
const GZIP = [0x1f, 0x8b, 0x08];

const u16le = (bytes: Uint8Array, at: number) => bytes[at]! | (bytes[at + 1]! << 8);
const u24le = (bytes: Uint8Array, at: number) => u16le(bytes, at) | (bytes[at + 2]! << 16);
const u32le = (bytes: Uint8Array, at: number) => (u24le(bytes, at) | (bytes[at + 3]! << 24)) >>> 0;
const u16be = (bytes: Uint8Array, at: number) => (bytes[at]! << 8) | bytes[at + 1]!;
const fourCc = (bytes: Uint8Array, at: number) =>
  String.fromCharCode(...bytes.subarray(at, at + 4));

/**
 * A picture size a screenshot may have: at least 1 by 1. There is no upper limit in pixels
 * (decision 124); the file size cap is the only one, and each format can only express so much.
 */
const hasSize = (width: number, height: number) => width >= 1 && height >= 1;

/**
 * The fewest bytes a `VP8L` bitstream can have after its 5-byte header: even a one-colour picture
 * spends 3 bits on its flags and 4 bits on each of its five prefix codes, 23 bits in all.
 */
const MIN_VP8L_DATA = 3;

/**
 * Whether a WebP image chunk (`VP8 ` lossy or `VP8L` lossless) at `at`, `size` bytes long, starts
 * as a picture does, names a size and carries picture data behind its header: a file
 * that is only a header is refused.
 */
function webpPicture(bytes: Uint8Array, kind: string, at: number, size: number): boolean {
  if (kind === 'VP8 ') {
    // The 3-byte frame tag: a key frame (bit 0 is 0), a version of 0 to 3, shown (bit 4), and the
    // size of the first partition (bits 5 to 23). Then the start code 9d 01 2a and two 14-bit
    // sizes. The first partition follows those 10 bytes, and at least one byte of coefficient
    // data follows it, all inside the chunk.
    if (size < 10) return false;
    const tag = u24le(bytes, at);
    const firstPartition = tag >>> 5;
    if ((tag & 1) !== 0 || ((tag >>> 1) & 7) > 3 || ((tag >>> 4) & 1) !== 1) return false;
    if (firstPartition < 1 || 10 + firstPartition >= size) return false;
    if (!startsWith(bytes, [0x9d, 0x01, 0x2a], at + 3)) return false;
    return hasSize(u16le(bytes, at + 6) & 0x3fff, u16le(bytes, at + 8) & 0x3fff);
  }
  if (kind === 'VP8L') {
    // The signature 2f, then width - 1 and height - 1 in 14 bits each, then a version of 0, then
    // the bitstream.
    if (size < 5 + MIN_VP8L_DATA || bytes[at] !== 0x2f) return false;
    const bits = u32le(bytes, at + 1);
    if (bits >>> 29 !== 0) return false;
    return hasSize((bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1);
  }
  return false;
}

/**
 * Whether the bytes are a whole WebP still picture: the RIFF size is the file's, every chunk fits,
 * and the picture's own header (behind a `VP8X` header, if any) names a size. An
 * animation is no screenshot and is refused.
 */
function isWebp(bytes: Uint8Array): boolean {
  if (bytes.length < 30 || !startsWith(bytes, RIFF) || !startsWith(bytes, WEBP, 8)) return false;
  if (u32le(bytes, 4) + 8 !== bytes.length) return false;
  let at = 12;
  while (at + 8 <= bytes.length) {
    const kind = fourCc(bytes, at);
    const size = u32le(bytes, at + 4);
    const data = at + 8;
    if (data + size > bytes.length) return false;
    if (kind === 'VP8 ' || kind === 'VP8L') return webpPicture(bytes, kind, data, size);
    if (at === 12) {
      // The first chunk is the picture or the extended header; the header names the canvas.
      if (kind !== 'VP8X' || size < 10) return false;
      if (!hasSize(u24le(bytes, data + 4) + 1, u24le(bytes, data + 7) + 1)) return false;
    } else if (kind === 'ANIM' || kind === 'ANMF') return false;
    at = data + size + (size & 1);
  }
  // No picture chunk at all.
  return false;
}

/**
 * Whether the bytes are a whole JPEG picture: every segment before the scan has a length that
 * fits, exactly one frame header names a size and well-formed components, the tables a
 * picture needs come before the scan (quantisation, and Huffman unless the frame is arithmetic
 * coded), the scan header names 1 to that many components, coded data follows it, and the file
 * ends with the end-of-image marker. A file of headers alone is refused.
 */
function isJpeg(bytes: Uint8Array): boolean {
  const end = bytes.length;
  if (end < 6 || !startsWith(bytes, JPEG.slice(0, 2))) return false;
  if (bytes[end - 2] !== 0xff || bytes[end - 1] !== 0xd9) return false;
  let at = 2;
  let frame = false;
  let components = 0;
  let arithmetic = false;
  let quantisation = false;
  let huffman = false;
  while (at + 4 <= end) {
    if (bytes[at] !== 0xff) return false;
    // Any number of fill bytes may come before a marker.
    while (bytes[at + 1] === 0xff && at + 2 < end) at++;
    const marker = bytes[at + 1]!;
    at += 2;
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    if (marker === 0x00 || marker === 0xd8 || marker === 0xd9) return false;
    if (at + 2 > end) return false;
    const length = u16be(bytes, at);
    if (length < 2 || at + length > end) return false;
    // A frame header: every SOFn, which leaves out DHT (c4), JPG (c8) and DAC (cc).
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      components = bytes[at + 7] ?? 0;
      if (frame || components < 1 || components > 4 || length !== 8 + 3 * components) return false;
      if (!hasSize(u16be(bytes, at + 5), u16be(bytes, at + 3))) return false;
      frame = true;
      // SOF9 to SOF11 and SOF13 to SOF15 are arithmetic coded: they need no Huffman tables.
      arithmetic = marker >= 0xc9;
    }
    if (marker === 0xdb) quantisation = true;
    if (marker === 0xc4) huffman = true;
    // The scan: its header names 1 to `components` components, two bytes each, and its coded
    // data runs from there to the end-of-image marker checked above.
    if (marker === 0xda) {
      const scanned = bytes[at + 2] ?? 0;
      return (
        frame &&
        quantisation &&
        (huffman || arithmetic) &&
        scanned >= 1 &&
        scanned <= components &&
        length === 6 + 2 * scanned &&
        at + length < end - 2
      );
    }
    at += length;
  }
  return false;
}

/**
 * The screenshot's file name: WebP or JPEG (section 6), read from the container far enough to find
 * a picture size, else null. A file that only starts like a picture is refused.
 */
function screenshotName(bytes: Uint8Array): string | null {
  if (isWebp(bytes)) return 'screenshot.webp';
  if (isJpeg(bytes)) return 'screenshot.jpg';
  return null;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * A light shape check of a performance recording, the fields `src/game/services/perf-report.ts`
 * writes (`format` "soaptank-perf", version 1): the right kinds of value, not their sense. Extra
 * members are fine, so a later version of the game can add some.
 */
export function isPerformanceReport(json: unknown): boolean {
  if (!isRecord(json)) return false;
  if (json.format !== 'soaptank-perf' || json.version !== 1) return false;
  if (typeof json.startedAt !== 'string') return false;
  if (typeof json.durationMs !== 'number' || !Number.isFinite(json.durationMs)) return false;
  for (const key of ['build', 'device', 'start', 'end', 'summary'])
    if (!isRecord(json[key])) return false;
  const { frameTimesMs, samples } = json;
  if (!Array.isArray(frameTimesMs) || !frameTimesMs.every((ms) => typeof ms === 'number'))
    return false;
  return Array.isArray(samples) && samples.every(isRecord);
}

/**
 * Unzips a save and reads it as JSON, stopping as soon as it passes `limit` bytes: a small gzip
 * file cannot make the server unzip more than that. `too_large`, `invalid` or `ok`.
 */
async function checkSave(
  bytes: Uint8Array<ArrayBuffer>,
  limit: number,
  shape?: (json: unknown) => boolean,
): Promise<'ok' | 'too_large' | 'invalid'> {
  if (!startsWith(bytes, GZIP)) return 'invalid';
  const reader = new Blob([bytes])
    .stream()
    .pipeThrough(new DecompressionStream('gzip'))
    .getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > limit) {
        await reader.cancel().catch(() => {});
        return 'too_large';
      }
      chunks.push(value);
    }
    const whole = new Uint8Array(size);
    let at = 0;
    for (const chunk of chunks) {
      whole.set(chunk, at);
      at += chunk.length;
    }
    const json: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(whole));
    return shape && !shape(json) ? 'invalid' : 'ok';
  } catch {
    return 'invalid';
  }
}

/**
 * The report's files, checked: only the three known fields carry files, each at most once, within
 * its cap, of the kind its bytes show (a WebP or JPEG screenshot, gzipped JSON saves). A problem
 * is returned instead, before anything is counted or sent.
 */
export async function readAttachments(form: FormData): Promise<Attachment[] | AttachmentProblem> {
  const bad = (message: string): AttachmentProblem => ({ status: 400, message });
  const seen = new Set<string>();
  for (const [name, value] of form.entries()) {
    if (typeof value === 'string') continue;
    if (!ATTACHMENT_FIELDS.includes(name as AttachmentField))
      return bad('Files go only in "screenshot", "profile", "run" and "performance".');
    if (seen.has(name)) return bad(`"${name}" is one file.`);
    seen.add(name);
  }
  const attachments: Attachment[] = [];
  for (const field of ATTACHMENT_FIELDS) {
    const value = form.get(field);
    if (value === null) continue;
    if (typeof value === 'string') return bad(`"${field}" is a file.`);
    const cap =
      field === 'screenshot'
        ? MAX_SCREENSHOT_BYTES
        : field === 'performance'
          ? MAX_PERFORMANCE_BYTES
          : MAX_SAVE_BYTES;
    if (value.size > cap) return { status: 413, error: 'attachment_too_large', field };
    const bytes = new Uint8Array(await value.arrayBuffer());
    if (field === 'screenshot') {
      const name = screenshotName(bytes);
      if (name === null) return bad('"screenshot" is a WebP or JPEG picture.');
      attachments.push({ field, name, bytes });
      continue;
    }
    const check = await checkSave(
      bytes,
      field === 'performance' ? MAX_PERFORMANCE_UNZIPPED_BYTES : MAX_SAVE_UNZIPPED_BYTES,
      field === 'performance' ? isPerformanceReport : undefined,
    );
    if (check === 'too_large') return { status: 413, error: 'attachment_too_large', field };
    if (check === 'invalid')
      return bad(
        field === 'performance'
          ? '"performance" is a gzipped performance recording (JSON).'
          : `"${field}" is gzipped JSON.`,
      );
    attachments.push({ field, name: `${field}.json.gz`, bytes });
  }
  return attachments;
}

/**
 * The folder of a report on the branch: `attachments/<issue number>` (decision 122). The release
 * and every preview file into the one feedback repository, so the number is unique across them.
 */
export function issueFolder(issue: number): string {
  return `attachments/${issue}`;
}

type Fetcher = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

/**
 * Commits the files to the `attachments` branch as one commit (section 4): blobs, a tree on top of
 * the branch's head, a commit, then the branch moves to it without force. When another report
 * moved the branch first, the tree and commit are made again from the new head, at most
 * `MAX_REF_ATTEMPTS` tries in all (decision 123). A missing branch is created, with this commit as
 * its first. True when the branch holds the files; false when GitHub refused or the attempts ran
 * out. A dropped connection throws.
 */
export async function commitAttachments(
  fetcher: Fetcher,
  repository: string,
  token: string,
  folder: string,
  files: readonly Attachment[],
): Promise<boolean> {
  const api = async (method: string, path: string, body?: unknown) => {
    const answer = await fetcher(`https://api.github.com/repos/${repository}/git/${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'soaptank-backend',
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const json = answer.ok ? ((await answer.json()) as Record<string, unknown>) : null;
    return { status: answer.status, json };
  };
  const shaOf = (value: unknown): string | null => {
    const sha = (value as { sha?: unknown } | null)?.sha;
    return typeof sha === 'string' && /^[0-9a-f]{40,64}$/.test(sha) ? sha : null;
  };

  const tree: { path: string; mode: '100644'; type: 'blob'; sha: string }[] = [];
  for (const file of files) {
    const blob = await api('POST', 'blobs', {
      content: Buffer.from(file.bytes).toString('base64'),
      encoding: 'base64',
    });
    const sha = shaOf(blob.json);
    if (sha === null) return false;
    tree.push({ path: `${folder}/${file.name}`, mode: '100644', type: 'blob', sha });
  }

  for (let attempt = 0; attempt < MAX_REF_ATTEMPTS; attempt++) {
    const ref = await api('GET', `ref/heads/${ATTACHMENT_BRANCH}`);
    let head: string | null = null;
    let baseTree: string | null = null;
    if (ref.status !== 404) {
      head = shaOf(ref.json?.object);
      if (head === null) return false;
      const commit = await api('GET', `commits/${head}`);
      baseTree = shaOf(commit.json?.tree);
      if (baseTree === null) return false;
    }
    const made = await api('POST', 'trees', {
      ...(baseTree === null ? {} : { base_tree: baseTree }),
      tree,
    });
    const treeSha = shaOf(made.json);
    if (treeSha === null) return false;
    const commit = await api('POST', 'commits', {
      message: `Files of feedback issue ${folder.split('/').pop()}`,
      tree: treeSha,
      parents: head === null ? [] : [head],
    });
    const commitSha = shaOf(commit.json);
    if (commitSha === null) return false;
    const moved =
      head === null
        ? await api('POST', 'refs', { ref: `refs/heads/${ATTACHMENT_BRANCH}`, sha: commitSha })
        : await api('PATCH', `refs/heads/${ATTACHMENT_BRANCH}`, { sha: commitSha, force: false });
    if (moved.json !== null) return true;
    // 422: not a fast forward, or the branch was just created by another report; 409: a conflict.
    if (moved.status !== 422 && moved.status !== 409) return false;
  }
  return false;
}
