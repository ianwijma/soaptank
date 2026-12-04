import type { NextConfig } from 'next';

const config: NextConfig = {
  // The container image runs `.next/standalone/server.js` (Dockerfile, docs/deployment.md).
  output: 'standalone',
  devIndicators: false,
  experimental: { useTypeScriptCli: false },
  // No browser or CDN may keep the service worker: a held copy would hide every new build.
  headers: async () => [
    {
      source: '/sw.js',
      headers: [{ key: 'Cache-Control', value: 'no-cache, no-store, must-revalidate' }],
    },
  ],
};
export default config;
