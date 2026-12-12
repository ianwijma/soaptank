import { execFileSync } from 'node:child_process';
import type { NextConfig } from 'next';
import pkg from './package.json';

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
    // When this build ran (ISO 8601, UTC), for feedback reports (docs/feedback-plan.md, section 5).
    NEXT_PUBLIC_BUILD_TIME: new Date().toISOString(),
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
export default config;
