'use client';
import type { ReactNode } from 'react';
import { Panel, Pill } from '../kit/kit';

/**
 * A message in the middle of a workshop page: the workshop cannot be reached, a tank was removed, a
 * list is empty. A panel of the UI kit, with at most one button.
 */
export function WorkshopNotice({
  title,
  children,
  action,
  onAction,
  testId,
}: {
  title: string;
  children: ReactNode;
  /** The button's label; no button when absent. */
  action?: string;
  onAction?: () => void;
  testId?: string;
}) {
  return (
    <Panel className="wk-notice" role="status" data-testid={testId}>
      <strong>{title}</strong>
      <p>{children}</p>
      {action ? (
        <Pill tone="sun" onClick={onAction}>
          {action}
        </Pill>
      ) : null}
    </Panel>
  );
}
