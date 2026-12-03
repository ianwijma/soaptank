import type { NextConfig } from 'next';

const config: NextConfig = {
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
