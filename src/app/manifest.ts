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
    icons: [
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}
