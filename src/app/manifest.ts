import type { MetadataRoute } from 'next';

// What an installed copy is called and how it opens (docs/v2-plan.md, workstream B).
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: '/',
    name: 'Soap Tank',
    short_name: 'Soap Tank',
    description: "Build a tank out of bubbles. Fight everyone else's.",
    start_url: '/',
    // The game fills the window. A system without `fullscreen` falls back to `standalone`.
    display: 'fullscreen',
    // The page's own background colour (globals.css).
    background_color: '#08171e',
    theme_color: '#08171e',
    // New art needs new file names, so installed apps and caches fetch it (tools/app-icons.ts).
    icons: [
      { src: '/icons/soaptank-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icons/soaptank-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      {
        src: '/icons/soaptank-maskable-512.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'maskable',
      },
    ],
  };
}
