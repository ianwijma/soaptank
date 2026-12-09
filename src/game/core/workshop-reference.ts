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
/**
 * The form of an id the server issues (`newId` in `server/src/ids.ts`: 16 random bytes as URL-safe
 * text without padding; the plan's "Ids are 22 URL-safe characters"): 22 characters of `A-Za-z0-9_-`, and the last
 * one carries only four bits, so it is one of `A`, `Q`, `g`, `w`. This is the one definition of it;
 * `tests/tank-code-v2.test.ts` checks it against `newId`. (The addresses accept a wider shape, `ID`
 * above, which the older tests and links use; only a bare id pasted into the code window is held to
 * this one.)
 */
const ISSUED_ID = /^[A-Za-z0-9_-]{21}[AQgw]$/;
export const isIssuedId = (text: string): boolean => ISSUED_ID.test(text);

/**
 * A bare workshop tank id, as a player pastes it into the "enter tank code" window (decision 191):
 * exactly the form the server issues and nothing else, no blanks, no host, no path. Text that is
 * not that is never an id, so no tank code is: a new code starts `ST<n>.` and holds a point, an old
 * code is hex text of 38 characters or more, and a piece of a code (`ST3`, the text after the
 * point of a short code) is neither 22 characters ending in one of four letters nor, mostly, an
 * id. The text is read as it is: blanks are the caller's to trim.
 */
export function bareTankId(text: string): string | null {
  return isIssuedId(text) ? text : null;
}
/** The address path of a reference, the form a link carries. */
export function workshopReferencePath(ref: WorkshopReference): string {
  return `/workshop/tank/${ref.id}${ref.version === undefined ? '' : `/version/${ref.version}`}`;
}

/** What a pasted text is: a full code, a workshop reference, or neither. */
export type PastedTank =
  { kind: 'code'; build: TankBuild } | { kind: 'reference'; reference: WorkshopReference };
/**
 * Reads pasted text: blanks around it are cleaned up, then it is a full code or a reference (a link
 * or address, or a bare tank id: decision 191). A bad full code throws its message; text that is
 * neither throws the plain one. Text far longer than any code is refused before it is cleaned.
 */
export function readPastedTank(text: string): PastedTank {
  if (text.length > MAX_CODE_LENGTH + 1024) throw new Error('This tank code is too long.');
  const clean = text.trim();
  const reference = referenceOf(clean);
  if (reference) return { kind: 'reference', reference };
  return { kind: 'code', build: decodeBuildCode(clean) };
}
/** A trimmed text as a reference: a link or address first, else a bare tank id. */
function referenceOf(clean: string): WorkshopReference | null {
  const link = parseWorkshopReference(clean);
  if (link) return link;
  const id = bareTankId(clean);
  return id === null ? null : { id };
}
/**
 * The workshop reference in pasted text, or null for anything else: a full code, an old code (which
 * `readPastedTank` cannot read, and the code window converts), or text that is neither. It reads
 * the text exactly as `readPastedTank` does for a reference, without decoding a code, and never
 * throws, so the window can ask it of every keystroke and go on to read the text as a code.
 */
export function pastedReference(text: string): WorkshopReference | null {
  if (text.length > MAX_CODE_LENGTH + 1024) return null;
  return referenceOf(text.trim());
}
/** Whether pasted text is a bare tank id (so the window can say so, not "a link"). */
export function isPastedBareId(text: string): boolean {
  return text.length <= MAX_CODE_LENGTH + 1024 && bareTankId(text.trim()) !== null;
}
