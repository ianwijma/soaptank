/**
 * Whether the preview developer tools exist in this build (docs/preview-dev-tools-spec.md,
 * section 2): in a preview image (`BUILD_PREVIEW_PR` set at build time) and in `next dev`; never
 * in a production build. Each read stays a literal `process.env.NAME` so Next inlines it and the
 * minifier folds this to a constant, which leaves the tools' chunk out of the bundle. Bundlers
 * that define nothing (the Bun browser fixtures) leave `process` undefined, so a failed read
 * counts as off, like not set (tests).
 */
function read(get: () => string | undefined): string | undefined {
  try {
    return get();
  } catch {
    return undefined;
  }
}

export const DEV_TOOLS_ENABLED: boolean =
  (read(() => process.env.NEXT_PUBLIC_BUILD_PREVIEW_PR) ?? '') !== '' ||
  read(() => process.env.NODE_ENV) === 'development';
