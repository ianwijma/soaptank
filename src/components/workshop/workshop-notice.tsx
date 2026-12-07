'use client';
import type { ReactNode } from 'react';

/**
 * A message in the middle of a workshop page: the workshop cannot be reached, a tank was removed, a
 * list is empty. A glass panel in the page's own look, with at most one button.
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
    <div className="wk-notice" role="status" data-testid={testId}>
      <strong>{title}</strong>
      <p>{children}</p>
      {action ? (
        <button type="button" className="editor-pill primary" onClick={onAction}>
          {action}
        </button>
      ) : null}
    </div>
  );
}
