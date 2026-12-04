import type { CDPSession } from '@playwright/test';

export type Finger = { x: number; y: number; id: number };
/**
 * Raw touch events: `fingers` are the ones on the screen for a start or a move, and the ones that
 * lift for an end (none lifts them all). A cancel takes none.
 */
export const touch = (
  session: CDPSession,
  type: 'touchStart' | 'touchMove' | 'touchEnd' | 'touchCancel',
  ...fingers: Finger[]
) => session.send('Input.dispatchTouchEvent', { type, touchPoints: fingers });
