import type { FoamSeat } from './menu-foam';

/** The buttons of the pause screen, in the order the keyboard walks them (decision 308). */
export type PauseAction = 'resume' | 'menu' | 'info' | 'settings' | 'feedback';

const SEATS: readonly FoamSeat[] = [
  { id: 'resume', x: 0, y: 0, r: 112, button: true, warm: true },
  { id: 'menu', x: -158, y: 22, r: 70, button: true },
  { id: 'info', x: 158, y: 22, r: 70, button: true },
  { id: 'settings', x: -72, y: 158, r: 66, button: true },
  { id: 'feedback', x: 72, y: 158, r: 66, button: true },
  // Small foam that fills the gaps, only there to pop.
  { id: 'suds-0', x: -160, y: 122, r: 24 },
  { id: 'suds-1', x: 160, y: 124, r: 27 },
  { id: 'suds-2', x: -104, y: -74, r: 26 },
  { id: 'suds-3', x: 100, y: -84, r: 22 },
  { id: 'suds-4', x: -68, y: -104, r: 18 },
];
/** Without Feedback the settings have the place below alone. */
const WITHOUT_FEEDBACK: readonly FoamSeat[] = SEATS.filter(({ id }) => id !== 'feedback').map(
  (seat) => (seat.id === 'settings' ? { ...seat, x: 0 } : seat),
);
/** The lump of the pause screen: the same list every time, so that it is not laid out anew. */
export const pauseSeats = (feedback: boolean) => (feedback ? SEATS : WITHOUT_FEEDBACK);

/** Room round the lump for its soft edge and for the droplets of what bursts, CSS pixels. */
const ROOM = 70;

/** Where the lump and the title lie in a view of this size, and the picture the lump is painted in. */
export function pauseLayout(width: number, height: number, feedback = true) {
  const scale = Math.max(0.6, Math.min((width - 20) / 470, (height - 90) / 380, 1.25)),
    x = width / 2,
    // A little lower where the title has hardly room above it.
    y = height / 2 - 20 * scale + (height < 500 ? 18 : 0),
    side = 230 * scale + ROOM,
    above = 130 * scale + ROOM,
    below = 226 * scale + ROOM;
  return {
    seats: pauseSeats(feedback),
    scale,
    x,
    y,
    title: { y: y - 168 * scale, size: 44 * Math.min(1, Math.max(0.7, scale)) },
    picture: { left: x - side, top: y - above, width: 2 * side, height: above + below },
  };
}
