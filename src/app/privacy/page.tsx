import type { Metadata } from 'next';
import { LegalPage } from '@/components/legal-page';

export const metadata: Metadata = { title: 'Privacy – Soap Tank' };

// A document page outside the game frame: the frame has no area for `/privacy`. The text is a
// placeholder (see `legal-text.ts`).
export default function Page() {
  return <LegalPage page="privacy" />;
}
