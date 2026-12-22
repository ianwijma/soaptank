// What the service worker stores on a first visit (route.ts puts the list above worker.js) and
// which files it stores later, when the page asks for them.

/**
 * The photoreal look's own code (`photoreal/`, its thumbnail maker and any worker of it) is only
 * loaded by the New look (decision 267). Every dynamic `import()` of it names its chunk "photoreal"
 * (`webpackChunkName`), and webpack puts that name before the content hash, so the file is
 * `static/chunks/photoreal.<hash>.js`, whatever the hash. A worker or a split-off part of it
 * must carry the same name ("photoreal-…"). A Classic player never asks for these files, so they
 * must not be downloaded with the rest of the game: they are stored when the page first asks for
 * them (`cacheOnFetch`), so a New-look player has them offline after the first load.
 */
const PHOTOREAL_FILE = /^\/_next\/static\/(?:[^/]+\/)*photoreal[.-][^/]*$/;

/** The photoreal pictures, served from `public/photoreal/`. */
const PHOTOREAL_ASSET = /^\/photoreal\/[^/].*$/;

export function isPhotorealFile(path: string): boolean {
  return PHOTOREAL_FILE.test(path);
}

/** The source of the one pattern `cacheOnFetch` tests; route.ts hands it to worker.js as text. */
export const CACHE_ON_FETCH_PATTERN = `${PHOTOREAL_FILE.source}|${PHOTOREAL_ASSET.source}`;

const CACHE_ON_FETCH = new RegExp(CACHE_ON_FETCH_PATTERN);

/**
 * Whether the worker stores this file when the page asks for it: the photoreal chunks and the
 * files under `/photoreal/`, nothing else. A query string or fragment is not part of the path.
 */
export function cacheOnFetch(path: string): boolean {
  return CACHE_ON_FETCH.test(path.split(/[?#]/)[0]!);
}

/** The pages, the icons and the build's files, without the photoreal-only files. */
export function precacheList(pages: string[], builtFiles: string[]): string[] {
  return [...pages, ...builtFiles.filter((path) => !isPhotorealFile(path))];
}
