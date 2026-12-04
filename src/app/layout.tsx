import type { Metadata } from 'next';
import OfflineSupport from '@/components/offline-support';
import './globals.css';
export const metadata: Metadata = {
  title: 'Soap Tank',
  description: "Build a tank out of bubbles. Fight everyone else's.",
};
// A plain document shell. The game frame lives in the `(frame)` route group's layout, so a
// path the frame has no area for (the not-found page) shows only its own page.
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <OfflineSupport />
        {children}
      </body>
    </html>
  );
}
