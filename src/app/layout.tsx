import type { Metadata } from 'next';
import './globals.css';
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
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
