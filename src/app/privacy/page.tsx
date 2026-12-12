import type { Metadata } from 'next';
import { LegalPage } from '@/components/legal-page';

export const metadata: Metadata = { title: 'Privacy – Soap Tank' };

// A document page outside the game frame: the frame has no area for `/privacy`. The text lives in
// `legal-text.ts` and has had no legal review (decision 91).
export default function Page() {
  return <LegalPage page="privacy" />;
}
