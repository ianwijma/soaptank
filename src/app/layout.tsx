import type { Metadata } from 'next';
import GameShell from '@/components/game-shell';
import './globals.css';
export const metadata: Metadata = {
  title: 'Soap Tank',
  description: "Build a tank out of bubbles. Fight everyone else's.",
};
// The game frame lives in the layout, which stays mounted while the address changes. The pages
// under it (`/`, `/editor`, `/library`) render nothing: each only gives its address a static page.
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <GameShell />
        {children}
      </body>
    </html>
  );
}
