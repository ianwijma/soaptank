import type { Metadata } from 'next';
import { preload } from 'react-dom';
import './globals.css';
import './loading-reef.css';
import { LOADING_ICON } from '@/components/loading-pictures';
import { STARTUP_IMAGES } from './startup-images';
export const metadata: Metadata = {
  title: 'Soap Tank',
  description: "Build a tank out of bubbles. Fight everyone else's.",
  // From the iPhone Home Screen the game runs without browser chrome, and the clock and battery
  // strip floats over the game (the safe-area insets keep content clear of it).
  appleWebApp: {
    capable: true,
    statusBarStyle: 'black-translucent',
    title: 'Soap Tank',
    // Shown while the app loads: one picture per iPhone screen size.
    startupImage: STARTUP_IMAGES.map(({ file, media }) => ({ url: `/startup/${file}`, media })),
  },
  // The older name for the same switch, which iOS versions before the standard name still read.
  other: { 'apple-mobile-web-app-capable': 'yes' },
};
// A plain document shell. The game frame lives in the `(frame)` route group's layout, so a
// path the frame has no area for (the not-found page) shows only its own page.
export default function RootLayout({ children }: { children: React.ReactNode }) {
  // The loading screen's icon is asked for from the page's head, before the stylesheets are done.
  // (The reef needs no hint: its file is chosen by the picture element, which the browser reads
  // early; the small reef is in the stylesheet.)
  preload(LOADING_ICON, { as: 'image', fetchPriority: 'high' });
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
