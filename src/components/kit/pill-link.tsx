'use client';
import Link from 'next/link';
import type { ComponentProps } from 'react';
import { Pill, type PillTone } from './kit';

/**
 * A pill to another page of the site; a page made on the server can use it too. In a file of its own:
 * the kit is also drawn on the fixtures page of the browser tests, which has no Next.
 */
export function PillLink(props: Omit<ComponentProps<typeof Link>, 'as'> & { tone?: PillTone }) {
  return <Pill as={Link} {...props} />;
}
