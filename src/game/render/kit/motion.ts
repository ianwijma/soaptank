/** The movement of a kit part: springs, without the page or the clock. Times are in seconds. */
export interface KitMotion {
  /** 0 to 1 while the pointer or the keyboard is on it. */
  lit: number;
  /** The wobble of its sides and its speed; at rest both are 0. */
  sway: number;
  swaySpeed: number;
  /** Where the bubble inside it lies (a share of the width) and half its width, layout pixels. */
  at: number;
  atSpeed: number;
  half: number;
}
export type KitTouch = 'none' | 'over' | 'down';
export interface KitGoal {
  at: number;
  half: number;
}

export const restingMotion = (goal: KitGoal): KitMotion => ({
  lit: 0,
  sway: 0,
  swaySpeed: 0,
  at: goal.at,
  atSpeed: 0,
  half: goal.half,
});

/** The kick that a change of touch gives the sides. */
const KICK: Record<KitTouch, number> = { down: -26, over: 15, none: 9 };
export const kick = (motion: KitMotion, touch: KitTouch) => {
  motion.swaySpeed += KICK[touch];
};

/** The longest step the springs stay stable at; a slower frame moves them this much. */
const LONGEST_STEP = 1 / 30;

/** Moves the part on by `seconds`; false once it lies still (and then exactly at its goal). */
export function stepMotion(
  motion: KitMotion,
  touch: KitTouch,
  goal: KitGoal,
  seconds: number,
): boolean {
  const dt = Math.min(seconds, LONGEST_STEP),
    light = touch === 'none' ? 0 : 1;
  motion.lit += (light - motion.lit) * (1 - Math.exp(-12 * dt));
  motion.swaySpeed = (motion.swaySpeed - motion.sway * 420 * dt) * Math.exp(-7 * dt);
  motion.sway += motion.swaySpeed * dt;
  motion.atSpeed = (motion.atSpeed + (goal.at - motion.at) * 380 * dt) * Math.exp(-26 * dt);
  motion.at += motion.atSpeed * dt;
  motion.half += (goal.half - motion.half) * (1 - Math.exp(-18 * dt));
  const moving =
    Math.abs(light - motion.lit) > 0.01 ||
    Math.abs(motion.sway) > 0.01 ||
    Math.abs(motion.swaySpeed) > 0.1 ||
    Math.abs(goal.at - motion.at) > 0.001 ||
    Math.abs(motion.atSpeed) > 0.01 ||
    Math.abs(goal.half - motion.half) > 0.1;
  if (!moving) Object.assign(motion, restingMotion(goal), { lit: light });
  return moving;
}
