import type { Metadata } from 'next';
import { ModerationScreen } from '@/components/moderation/moderation-screen';

// Moderators and the owner only, and nothing for a search engine to list.
export const metadata: Metadata = {
  title: 'Moderation – Soap Tank',
  robots: { index: false, follow: false },
};

// A page outside the game frame, like `/terms` and `/privacy`: the frame has no area for it, and a
// moderator needs none of the game's artwork. Who may use it is decided by the server on every call
// (`components/moderation/moderation-screen.tsx`).
export default function Page() {
  return <ModerationScreen />;
}
