import type { Vec } from './types';

// The numbers of the touch sticks. All are plain starting values the maintainer has NOT confirmed.
// Stick sizes are CSS pixels of the screen, so a stick is as big as a thumb at every draw size.

/** How far from where it landed a thumb is a full push. Also the size of the drawn ring. */
export const TOUCH_STICK_RADIUS = 56;
/** The size of the drawn knob under the thumb. */
export const TOUCH_KNOB_RADIUS = 24;
/** A thumb this close to where it landed pushes nowhere. */
export const TOUCH_DEAD_ZONE = 8;
/** How far from the tank a stick aims, in game pixels. How far it is pushed does not change this. */
export const TOUCH_AIM_DISTANCE = 150;
/** The size of the secondary-fire button. A touch this close to its middle presses it. */
export const TOUCH_BUTTON_RADIUS = 28;
/** From where the aim thumb landed to the middle of the button: clear of the ring and the knob. */
export const TOUCH_BUTTON_DISTANCE = 112;

/**
 * Where the secondary-fire button stands for an aim stick that landed at `origin` on the picture
 * `area` (all CSS pixels): diagonally up, toward the middle of the screen, or down where up would
 * take it off the top.
 */
export function secondaryButtonAt(
  origin: Vec,
  area: { left: number; top: number; width: number },
): Vec {
  const step = TOUCH_BUTTON_DISTANCE * Math.SQRT1_2,
    x = origin.x + (origin.x < area.left + area.width / 2 ? step : -step),
    up = origin.y - step;
  return { x, y: up - TOUCH_BUTTON_RADIUS >= area.top ? up : origin.y + step };
}

/** One stick under a thumb, in the pixels of the events: where it landed and where it is now. */
export interface StickTouch {
  origin: Vec;
  at: Vec;
}

/** The way and length of a push: length 0 inside the dead zone, 1 from the stick's radius on. */
export function stickPush({ origin, at }: StickTouch): Vec {
  const dx = at.x - origin.x,
    dy = at.y - origin.y,
    distance = Math.sqrt(dx * dx + dy * dy);
  if (!(distance > TOUCH_DEAD_ZONE)) return { x: 0, y: 0 };
  const length = Math.min(1, (distance - TOUCH_DEAD_ZONE) / (TOUCH_STICK_RADIUS - TOUCH_DEAD_ZONE));
  let x = (dx / distance) * length,
    y = (dy / distance) * length;
  // The input record promises a length of at most 1, and rounding may give one bit more.
  while (Math.sqrt(x * x + y * y) > 1) {
    x *= 1 - Number.EPSILON;
    y *= 1 - Number.EPSILON;
  }
  // `|| 0`: never -0.
  return { x: x || 0, y: y || 0 };
}

/** Where the knob is drawn: under the thumb, but never outside the ring. */
export function stickKnob({ origin, at }: StickTouch): Vec {
  const dx = at.x - origin.x,
    dy = at.y - origin.y,
    distance = Math.sqrt(dx * dx + dy * dy);
  if (distance <= TOUCH_STICK_RADIUS) return { x: at.x, y: at.y };
  return {
    x: origin.x + (dx / distance) * TOUCH_STICK_RADIUS,
    y: origin.y + (dy / distance) * TOUCH_STICK_RADIUS,
  };
}
