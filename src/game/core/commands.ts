/**
 * A choice made outside the per-step input, as plain serialisable data. `World.command` is the
 * one way the browser changes state a rule reads, so that each step's input and commands can be
 * recorded.
 */
export type WorldCommand =
  | { type: 'pause' }
  | { type: 'resume' }
  | { type: 'cycle-map' }
  | { type: 'cycle-lock' }
  | { type: 'release-fire' };
