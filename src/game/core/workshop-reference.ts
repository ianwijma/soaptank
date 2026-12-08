import type { TankBuild } from './tank-build';
import { MAX_CODE_LENGTH, decodeBuildCode } from './tank-code-v2';

/**
 * Pasted text and tank links. Kept apart from the code format (`tank-code-v2.ts`) because it reads
 * addresses with `URL`, and the built-in tank data reads codes from the catalog, which has to
 * compile without the DOM.
 */

/** A published tank named by its id, and the version if the text names one. */
export interface WorkshopReference {
  id: string;
  version?: number;
}
/** Characters and size of an id (UNCONFIRMED: the backend has not fixed its id shape yet). */
const ID = /^[A-Za-z0-9_-]{1,64}$/;
const VERSION = /^[1-9]\d{0,5}$/;
/** A link with a host of 253 characters, a 64-character id and a version fits (UNCONFIRMED). */
const MAX_REFERENCE_LENGTH = 2048;
function reference(id: string | null | undefined, version?: string | null) {
  if (!id || !ID.test(id)) return null;
  if (version === undefined || version === null) return { id };
  return VERSION.test(version) ? { id, version: Number(version) } : null;
}

/**
 * Reads a tank link or address as a workshop reference: `/workshop/tank/<id>`,
 * `/workshop/tank/<id>/version/<n>`, or an editor or arena address `?tank=<id>[&version=<n>]`,
 * with or without a host in front; the query form only on its own or on `/editor` and `/arena`.
 * A local tank (`local:<id>`), a full code or anything else is not a workshop reference: null.
 * The text is read as it is: no blanks anywhere.
 */
export function parseWorkshopReference(text: string): WorkshopReference | null {
  if (text === '' || /\s/.test(text) || text.length > MAX_REFERENCE_LENGTH) return null;
  let url: URL;
  try {
    url = new URL(text, 'https://soaptank.invalid');
  } catch {
    return null;
  }
  if (!/^https?:$/.test(url.protocol)) return null;
  const path = /^\/workshop\/tank\/([^/]+)(?:\/version\/([^/]+))?\/?$/.exec(url.pathname);
  if (path) return url.search === '' ? reference(path[1], path[2]) : null;
  if (!text.startsWith('?') && !/^\/(?:editor|arena)\/?$/.test(url.pathname)) return null;
  const tank = url.searchParams.getAll('tank'),
    version = url.searchParams.getAll('version');
  if (tank.length !== 1 || version.length > 1) return null;
  return reference(tank[0], version[0]);
}
/** The address path of a reference, the form a link carries. */
export function workshopReferencePath(ref: WorkshopReference): string {
  return `/workshop/tank/${ref.id}${ref.version === undefined ? '' : `/version/${ref.version}`}`;
}

/** What a pasted text is: a full code, a workshop reference, or neither. */
export type PastedTank =
  { kind: 'code'; build: TankBuild } | { kind: 'reference'; reference: WorkshopReference };
/**
 * Reads pasted text: blanks around it are cleaned up, then it is a full code or a reference. A bad
 * full code throws its message; text that is neither throws the plain one. Text far longer than any
 * code is refused before it is cleaned.
 */
export function readPastedTank(text: string): PastedTank {
  if (text.length > MAX_CODE_LENGTH + 1024) throw new Error('This tank code is too long.');
  const clean = text.trim();
  const reference = parseWorkshopReference(clean);
  if (reference) return { kind: 'reference', reference };
  return { kind: 'code', build: decodeBuildCode(clean) };
}
/**
 * The workshop reference in pasted text, or null for anything else: a full code, an old code (which
 * `readPastedTank` cannot read, and the code window converts), or text that is neither. It reads
 * the text exactly as `readPastedTank` does for a reference, without decoding a code, and never
 * throws, so the window can ask it of every keystroke and go on to read the text as a code.
 */
export function pastedReference(text: string): WorkshopReference | null {
  if (text.length > MAX_CODE_LENGTH + 1024) return null;
  return parseWorkshopReference(text.trim());
}
