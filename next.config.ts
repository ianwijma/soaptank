import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import type { NextConfig } from 'next';
import pkg from './package.json';
import { TEST_LOOK_DIR, wantsTestLook } from './tools/test-look/build';

// The menu's version label (src/components/version-label.ts, docs/deployment.md, "Version label").
// BUILD_COMMIT comes from the image build (the Dockerfile has no .git), VERCEL_GIT_COMMIT_SHA from
// Vercel; a local build asks git and shows no hash when there is none.
function gitCommit(): string {
  try {
    return execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8', stdio: 'pipe' }).trim();
  } catch {
    return '';
  }
}
const commit = process.env.BUILD_COMMIT || process.env.VERCEL_GIT_COMMIT_SHA || gitCommit();
// When this build ran. The page and the service worker compare it to know whether they are of the
// same build, so the processes that `next build` starts, which each read this file, share one value.
const buildTime = (process.env.SOAPTANK_BUILD_TIME ??= new Date().toISOString());

const config: NextConfig = {
  // The container image runs `.next/standalone/server.js` (Dockerfile, docs/deployment.md).
  output: 'standalone',
  devIndicators: false,
  experimental: { useTypeScriptCli: false },
  env: {
    NEXT_PUBLIC_APP_VERSION: pkg.version,
    NEXT_PUBLIC_BUILD_COMMIT: commit,
    // Only release.yml's image build sets BUILD_RELEASE=1 (the commit tagged vX.Y.Z).
    NEXT_PUBLIC_BUILD_RELEASE: process.env.BUILD_RELEASE === '1' ? '1' : '',
    // ISO 8601, UTC; also for feedback reports (docs/feedback-plan.md, section 5).
    NEXT_PUBLIC_BUILD_TIME: buildTime,
    // A preview image's pull request number (`BUILD_PREVIEW_PR`); empty for every other build.
    NEXT_PUBLIC_BUILD_PREVIEW_PR: process.env.BUILD_PREVIEW_PR ?? '',
  },
  // No browser or CDN may keep the service worker: a held copy would hide every new build.
  headers: async () => [
    {
      source: '/sw.js',
      headers: [{ key: 'Cache-Control', value: 'no-cache, no-store, must-revalidate' }],
    },
  ],
};

// The build of the browser tests (docs/photoreal-only-spec.md, section 7): the light start,
// pictures and renderer of `tools/test-look` in the place of `src/game/render/look`, in a folder of
// its own. No other build holds that code. The types are checked by `bun run typecheck` and by the
// normal build.
if (wantsTestLook(process.env)) {
  config.distDir = TEST_LOOK_DIR;
  config.typescript = { ignoreBuildErrors: true };
  config.webpack = (webpackConfig, { webpack }) => {
    webpackConfig.plugins.push(
      new webpack.NormalModuleReplacementPlugin(
        /^@\/game\/render\/look$/,
        join(import.meta.dirname, 'tools/test-look/index.ts'),
      ),
    );
    return webpackConfig;
  };
} else {
  // `sw.js/route.ts` names both folders, so a test build left in the checkout would be copied into
  // `.next/standalone`.
  config.outputFileTracingExcludes = { '/*': [`${TEST_LOOK_DIR}/**/*`] };
}
export default config;
