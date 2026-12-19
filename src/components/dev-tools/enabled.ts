/**
 * Whether the preview developer tools exist in this build (docs/preview-dev-tools-spec.md,
 * section 2): in a preview image (`BUILD_PREVIEW_PR` set at build time) and in `next dev`; never
 * in a production build. Each read stays a literal `process.env.NAME` so Next inlines it and the
 * minifier folds this to a constant, which leaves the tools' chunk out of the bundle. Not set
 * (tests, fixtures) counts as off.
 */
export const DEV_TOOLS_ENABLED: boolean =
  (process.env.NEXT_PUBLIC_BUILD_PREVIEW_PR ?? '') !== '' || process.env.NODE_ENV === 'development';
