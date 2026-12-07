import {
  BUILD_LIMITS,
  PLAYER_MIN_HIT,
  buildProblem,
  type BuildPart,
  type TankBuild,
} from './tank-build';

/**
 * The full tank code, format version 2 (today's encrypted codes are version 1). It holds one
 * canonical build and nothing else: no name, author or id (they travel beside the code), no
 * statistics (calculated from the build), no encryption, no compression.
 *
 * Text: `ST`, the format version, a dot, then URL-safe base64 (no padding) of these bytes. The
 * version comes first so a later format can be told apart and old codes can be upgraded.
 * - one byte of marks: bit 0 usable as enemy, bit 1 usable by player, bit 2 the parts carry hit
 *   sizes (set only when at least one part has one), the rest zero;
 * - the part count;
 * - per part, in placed order: type, x, y, rotation, scale, twin + 1 (0 = none), and, with bit 2,
 *   the hit size (0 = none, else the build's count).
 * Numbers are the whole counts of the canonical build. Non-negative ones are written as base-128
 * varints (low group first); signed ones (x, y, rotation) are zigzagged first.
 *
 * Hit sizes joined the format without a new version: a code of a tank without any has bit 2
 * clear and is byte for byte what it was before, so every code written earlier is still read and
 * every build without hit sizes still has the text it had. An older game meets a code with hit
 * sizes as one with "marks this game does not know" and refuses it.
 *
 * One build has exactly one text: decoding refuses any text that is not what encoding would write
 * (padding bits, longer-than-needed numbers). Pure and free of the browser: it needs no Web Crypto.
 */
export const TANK_CODE_VERSION = 2;
const PREFIX = /^ST(\d{1,3})\.([A-Za-z0-9_-]*)$/;
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const HIT_MARK = 4;
/** The longest part is 20 bytes: type 2, x and y 3 each, rotation 3, scale 3, twin 2, hit 4. */
const MAX_PART_BYTES = 20;
const MAX_BYTES = 1 + 2 + BUILD_LIMITS.maxParts * MAX_PART_BYTES;
/** Longest text a valid code can have; anything longer is refused before it is read. */
export const MAX_CODE_LENGTH = `ST${TANK_CODE_VERSION}.`.length + Math.ceil((MAX_BYTES * 4) / 3);
const MAX_VARINT_BYTES = 5;

const bad = (what: string) => new Error(`This tank code ${what}.`);

function writeVarint(out: number[], value: number) {
  while (value >= 128) {
    out.push((value % 128) | 128);
    value = Math.floor(value / 128);
  }
  out.push(value);
}
const zigzag = (n: number) => (n >= 0 ? 2 * n : -2 * n - 1);
const unzigzag = (n: number) => (n % 2 === 0 ? n / 2 : -(n + 1) / 2);

function toBase64Url(bytes: readonly number[]): string {
  let text = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const [a, b, c] = [bytes[i], bytes[i + 1], bytes[i + 2]];
    const group = (a << 16) | ((b ?? 0) << 8) | (c ?? 0);
    text += ALPHABET[(group >> 18) & 63] + ALPHABET[(group >> 12) & 63];
    if (b !== undefined) text += ALPHABET[(group >> 6) & 63];
    if (c !== undefined) text += ALPHABET[group & 63];
  }
  return text;
}
function fromBase64Url(text: string): number[] {
  if (text.length % 4 === 1) throw bad('is cut short');
  const bytes: number[] = [];
  for (let i = 0; i < text.length; i += 4) {
    const chunk = text.slice(i, i + 4);
    let group = 0;
    for (const char of chunk) group = (group << 6) | ALPHABET.indexOf(char);
    group <<= 6 * (4 - chunk.length);
    bytes.push((group >> 16) & 255);
    if (chunk.length > 2) bytes.push((group >> 8) & 255);
    if (chunk.length > 3) bytes.push(group & 255);
  }
  return bytes;
}

/**
 * The code of a canonical build. `minHit` is the smallest hit size the build may hold: the
 * player's by default, a lower one only for the built-in tank data.
 */
export function encodeBuildCode(build: TankBuild, minHit = PLAYER_MIN_HIT): string {
  const problem = buildProblem(build, minHit);
  if (problem) throw new Error(`Cannot encode this tank: ${problem}`);
  const hits = build.parts.some((part) => part.hit !== undefined);
  const bytes: number[] = [(build.enemy ? 1 : 0) | (build.player ? 2 : 0) | (hits ? HIT_MARK : 0)];
  writeVarint(bytes, build.parts.length);
  for (const part of build.parts) {
    writeVarint(bytes, part.type);
    writeVarint(bytes, zigzag(part.x));
    writeVarint(bytes, zigzag(part.y));
    writeVarint(bytes, zigzag(part.rotation));
    writeVarint(bytes, part.scale);
    writeVarint(bytes, part.twin + 1);
    if (hits) writeVarint(bytes, part.hit ?? 0);
  }
  return `ST${TANK_CODE_VERSION}.${toBase64Url(bytes)}`;
}

/** Shape test: a version-2 code has the right front and nothing after it that is not URL-safe. */
export function isBuildCode(code: string): boolean {
  const match = PREFIX.exec(code);
  return match !== null && Number(match[1]) === TANK_CODE_VERSION;
}

/**
 * The build a code holds. A code that is not exactly what encoding writes is refused, blanks
 * included: cleaning up pasted text is `readPastedTank`'s job. `minHit` is as for `encodeBuildCode`:
 * every code that enters through the game's doors is read with the default, so a code with a hit
 * size below the art (such as the Boss's own) is refused there.
 */
export function decodeBuildCode(text: string, minHit = PLAYER_MIN_HIT): TankBuild {
  if (text.length > MAX_CODE_LENGTH) throw bad('is too long');
  const match = PREFIX.exec(text);
  if (!match) throw new Error('Paste a complete tank code.');
  const version = Number(match[1]);
  if (version > TANK_CODE_VERSION) throw bad('is from a newer version of the game');
  if (version !== TANK_CODE_VERSION) throw bad('has a format this game cannot read');
  const bytes = fromBase64Url(match[2]);
  let at = 0;
  const varint = (): number => {
    let value = 0,
      scale = 1;
    for (let i = 0; i < MAX_VARINT_BYTES; i++, scale *= 128) {
      if (at >= bytes.length) throw bad('is cut short');
      const byte = bytes[at++];
      value += (byte & 127) * scale;
      if (byte < 128) return value;
    }
    throw bad('has a number that is too long');
  };
  if (bytes.length < 1) throw bad('is cut short');
  const marks = bytes[at++];
  if (marks > 3 + HIT_MARK) throw bad('has marks this game does not know');
  const count = varint();
  if (count < 1 || count > BUILD_LIMITS.maxParts)
    throw bad(`has ${count} parts, but a tank has 1 to ${BUILD_LIMITS.maxParts}`);
  const parts: BuildPart[] = [];
  for (let i = 0; i < count; i++) {
    const part: BuildPart = {
      type: varint(),
      x: unzigzag(varint()),
      y: unzigzag(varint()),
      rotation: unzigzag(varint()),
      scale: varint(),
      twin: varint() - 1,
    };
    if ((marks & HIT_MARK) !== 0) {
      const hit = varint();
      if (hit > 0) part.hit = hit;
    }
    parts.push(part);
  }
  if (at !== bytes.length) throw bad('has more after the last part');
  const build: TankBuild = { enemy: (marks & 1) !== 0, player: (marks & 2) !== 0, parts };
  const problem = buildProblem(build, minHit);
  if (problem) throw bad(`is not a valid tank (${problem.replace(/\.$/, '')})`);
  if (encodeBuildCode(build, minHit) !== text) throw bad('is not written in its one standard form');
  return build;
}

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
  if (text.length > MAX_CODE_LENGTH + 1024) throw bad('is too long');
  const clean = text.trim();
  const reference = parseWorkshopReference(clean);
  if (reference) return { kind: 'reference', reference };
  return { kind: 'code', build: decodeBuildCode(clean) };
}
