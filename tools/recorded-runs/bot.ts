import { PlaythroughPilot } from '../playthrough/pilot';
import type { Driver } from './run';

/** The playthrough bot as a driver: it plays until the run is won. Its choices are commands. */
export function botDriver(): Driver {
  const pilot = new PlaythroughPilot();
  return (world) => (world.mode === 'won' ? 'stop' : pilot.input(world));
}
