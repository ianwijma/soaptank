import {
  PHOTOREAL_CACHE,
  PHOTOREAL_FILE_LIST,
  photorealAddress,
  type PhotorealFileEntry,
} from '@/game/services/photoreal-files';

// What the service worker stores on a first visit (route.ts puts the list above worker.js) and
// which photoreal files it fetches when an update is installed.

/** The name of the cache of the photoreal files, shared by all builds (never starts with `soaptank-`). */
export { PHOTOREAL_CACHE };

/**
 * The pages, the icons and the build's files. The photoreal code is among them: every player runs
 * photoreal. (The photoreal pictures are not: the page's loader keeps those, see
 * `src/game/services/photoreal-files.ts`.)
 */
export function precacheList(pages: string[], builtFiles: string[]): string[] {
  return [...pages, ...builtFiles];
}

/** A photoreal file as the worker knows it: its address, with the hash, and its size. */
export interface WorkerPhotorealFile {
  url: string;
  size: number;
}

/** The files of `public/photoreal/` for the worker (route.ts hands the list to worker.js as text). */
export function workerPhotorealFiles(
  files: readonly PhotorealFileEntry[] = PHOTOREAL_FILE_LIST,
): WorkerPhotorealFile[] {
  return files.map((file) => ({ url: photorealAddress(file), size: file.size }));
}
