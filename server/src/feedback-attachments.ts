/**
 * The files of a feedback report (docs/feedback-plan.md, sections 4 and 6, level 2): checked here
 * before anything counts, then committed to the `attachments` branch of the feedback repository
 * (decision 4) in one commit per report through GitHub's Git Data API.
 *
 * A report may carry at most these three files, each under its own field, each at most once
 * (decision 22 for the caps). What a file is comes from its first bytes, never from the type or
 * name the client sent. Every file is optional: a text-only report (level 1) sends none, and the
 * client leaves out a file over its cap (section 6).
 */

export const MAX_SCREENSHOT_BYTES = 250 * 1024;
export const MAX_SAVE_BYTES = 500 * 1024;
/** The unzipped size of a save may be 10 times its zipped cap, checked here (decision 22). */
export const MAX_SAVE_UNZIPPED_BYTES = 10 * MAX_SAVE_BYTES;

export const ATTACHMENT_BRANCH = 'attachments';
/** How often a commit is tried again when another report moved the branch first. UNCONFIRMED. */
export const MAX_REF_ATTEMPTS = 3;

export type AttachmentField = 'screenshot' | 'profile' | 'run';
export const ATTACHMENT_FIELDS: readonly AttachmentField[] = ['screenshot', 'profile', 'run'];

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

/** The screenshot's file name from its first bytes: WebP or JPEG (section 6), else null. */
function screenshotName(bytes: Uint8Array): string | null {
  if (bytes.length >= 12 && startsWith(bytes, RIFF) && startsWith(bytes, WEBP, 8))
    return 'screenshot.webp';
  if (startsWith(bytes, JPEG)) return 'screenshot.jpg';
  return null;
}

/**
 * Unzips a save and reads it as JSON, stopping as soon as it passes `limit` bytes: a small gzip
 * file cannot make the server unzip more than that. `too_large`, `invalid` or `ok`.
 */
async function checkSave(
  bytes: Uint8Array<ArrayBuffer>,
  limit: number,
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
    JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(whole));
    return 'ok';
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
      return bad('Files go only in "screenshot", "profile" and "run".');
    if (seen.has(name)) return bad(`"${name}" is one file.`);
    seen.add(name);
  }
  const attachments: Attachment[] = [];
  for (const field of ATTACHMENT_FIELDS) {
    const value = form.get(field);
    if (value === null) continue;
    if (typeof value === 'string') return bad(`"${field}" is a file.`);
    const cap = field === 'screenshot' ? MAX_SCREENSHOT_BYTES : MAX_SAVE_BYTES;
    if (value.size > cap) return { status: 413, error: 'attachment_too_large', field };
    const bytes = new Uint8Array(await value.arrayBuffer());
    if (field === 'screenshot') {
      const name = screenshotName(bytes);
      if (name === null) return bad('"screenshot" is a WebP or JPEG picture.');
      attachments.push({ field, name, bytes });
      continue;
    }
    const check = await checkSave(bytes, MAX_SAVE_UNZIPPED_BYTES);
    if (check === 'too_large') return { status: 413, error: 'attachment_too_large', field };
    if (check === 'invalid') return bad(`"${field}" is gzipped JSON.`);
    attachments.push({ field, name: `${field}.json.gz`, bytes });
  }
  return attachments;
}

/** The folder of a report on the branch: `attachments/<yyyy>/<mm>/<report-id>` (section 4). */
export function reportFolder(reportId: string, time: number): string {
  const date = new Date(time);
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  return `attachments/${date.getUTCFullYear()}/${month}/${reportId}`;
}

type Fetcher = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

/**
 * Commits the files to the `attachments` branch as one commit (section 4): blobs, a tree on top of
 * the branch's head, a commit, then the branch moves to it without force. When another report
 * moved the branch first, the tree and commit are made again from the new head. A missing branch
 * is created, with this commit as its first. True when the branch holds the files; false when
 * GitHub refused or the attempts ran out. A dropped connection throws.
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
      message: `Feedback report ${folder.split('/').pop()}`,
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
