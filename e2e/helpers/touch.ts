import type { CDPSession } from '@playwright/test';
import tanks from '../../src/game/data/tanks.json' with { type: 'json' };
import type { TankDesign } from '../../src/game/core/types';

const STARTER = tanks.avatar_defaults[0] as TankDesign;
/** The starter with a secondary weapon, a shield. */
export const SHIELDED: TankDesign = {
  ...STARTER,
  parts: [...STARTER.parts, { ...STARTER.parts[1]!, key: 'shield', type: 3010, x: 0, y: 0 }],
};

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
