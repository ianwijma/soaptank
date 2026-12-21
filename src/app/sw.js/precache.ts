// What the service worker stores on a first visit (route.ts puts the list above worker.js).

/**
 * The photoreal test's own code (`photoreal/`, its thumbnail maker and any worker of it) is only
 * for the hidden switch. Every dynamic `import()` of it names its chunk "photoreal"
 * (`webpackChunkName`), and webpack puts that name before the content hash, so the file is
 * `static/chunks/photoreal.<hash>.js`, whatever the hash. A worker or a split-off part of it
 * must carry the same name ("photoreal-…"). Without the switch these files are never asked for, so
 * they must not be downloaded with the rest of the game.
 */
const PHOTOREAL_FILE = /^\/_next\/static\/(?:[^/]+\/)*photoreal[.-][^/]*$/;

export function isPhotorealFile(path: string): boolean {
  return PHOTOREAL_FILE.test(path);
}

/** The pages, the icons and the build's files, without the photoreal-only files. */
export function precacheList(pages: string[], builtFiles: string[]): string[] {
  return [...pages, ...builtFiles.filter((path) => !isPhotorealFile(path))];
}
