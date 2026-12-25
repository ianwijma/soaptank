import type { Viewport } from 'next';
import { CrashBoundary } from '@/components/crash-boundary';
import { CrashHost } from '@/components/crash-host';
import GameShell from '@/components/game-shell';

// The game fills the whole screen, notch and home indicator included (`viewportFit: 'cover'`); the
// stylesheet and the HUD layout keep content out of the safe-area insets. The page does not zoom:
// `touch-action` on `.site-shell` stops the gestures, and the scale limits also stop a browser
// that zooms by itself when a small text field takes focus.
export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  viewportFit: 'cover',
};

// The game frame lives in this group's layout, which stays mounted while the address changes
// between `/`, `/editor`, `/library` and `/arena`. The pages under it render nothing: each only gives its
// address a static page.
export default function FrameLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <CrashBoundary>
        <GameShell />
      </CrashBoundary>
      {/* Outside the boundary: it stays when the game's page part is gone. */}
      <CrashHost />
      {children}
    </>
  );
}
