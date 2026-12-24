'use client';
import type { ComponentProps } from 'react';
import { Panel } from '../kit/kit';

/**
 * The one area beside the inbox (decision 96): a panel of the UI kit round the section that holds
 * the report (or the user) and the log. Its windows go outside it: a panel blurs what is behind it,
 * which would keep a window inside the panel's box.
 */
export function Area({ className, ...props }: ComponentProps<'section'>) {
  return (
    <Panel className={className ? `mod-area ${className}` : 'mod-area'}>
      <section {...props} className="mod-halves" />
    </Panel>
  );
}
