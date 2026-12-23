/**
 * Makes the list of the photoreal files: `src/game/render/photoreal/files.json`, one entry (path,
 * size, content hash) for every file in `public/photoreal/`. The game bundles the list, so its code
 * and the files it loads always match; the loader (`src/game/services/photoreal-files.ts`) checks
 * every file against it, and the service worker takes its list of files from it.
 *   bun tools/photoreal-files.ts          writes the list
 *   bun tools/photoreal-files.ts --check  exits 1 when the list is out of date
 * Rerun after changing anything in `public/photoreal/`. A unit test fails when the list is old.
 */
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

const root = join(import.meta.dir, '..');

export const PHOTOREAL_DIR = join(root, 'public/photoreal');
export const PHOTOREAL_LIST = join(root, 'src/game/render/photoreal/files.json');

/** One file: its path under `/photoreal/`, its size in bytes and the first 16 hex digits of its SHA-256. */
export interface PhotorealFileEntry {
  path: string;
  size: number;
  hash: string;
}

export interface PhotorealFileList {
  files: PhotorealFileEntry[];
}

/** The list for the files in `dir`, sorted by path. */
export function photorealFileList(dir = PHOTOREAL_DIR): PhotorealFileList {
  const files = readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => {
      const bytes = readFileSync(join(entry.parentPath, entry.name));
      return {
        path: relative(dir, join(entry.parentPath, entry.name)).split(sep).join('/'),
        size: bytes.length,
        hash: createHash('sha256').update(bytes).digest('hex').slice(0, 16),
      };
    })
    .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  return { files };
}

/** The text of the list file. */
export const photorealFileListText = (list: PhotorealFileList) =>
  `${JSON.stringify(list, null, 2)}\n`;

if (import.meta.main) {
  const text = photorealFileListText(photorealFileList());
  if (process.argv.includes('--check')) {
    const stale = readFileSync(PHOTOREAL_LIST, 'utf8') !== text;
    if (stale)
      console.error('photoreal files.json is out of date: run `bun tools/photoreal-files.ts`');
    process.exit(stale ? 1 : 0);
  }
  writeFileSync(PHOTOREAL_LIST, text);
  console.log(`wrote ${PHOTOREAL_LIST}`);
}
