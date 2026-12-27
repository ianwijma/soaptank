/**
 * The flights from home to a run, the arena and the editor (decision 296). Those need the reef's
 * graphics context, or the time it takes to draw, at once. So the reef is pictured one last time, wide
 * enough for the whole way, and the browser moves that picture while the screen is being made.
 */
export type FlightTo = 'run' | 'arena' | 'editor';

export interface FlightPath {
  /** How far the camera goes, in windows. */
  x: number;
  y: number;
  /** How much nearer it comes on the way. */
  zoom: number;
  /** The size of the open sand there (`MENU_PLACES`). */
  clear: number;
  ms: number;
}
/** Build lies down to the left of home and the arena down to the right, as their bubbles do. */
export const FLIGHTS: Readonly<Record<FlightTo, FlightPath>> = {
  // A dive, through the foam, into where the run begins.
  run: { x: 0, y: 0, zoom: 1.45, clear: 1, ms: 1100 },
  arena: { x: 1.25, y: 1.35, zoom: 1, clear: 0.9, ms: 1300 },
  // (No more open sand than leaves the coral at home as it was: the picture has to begin as home is.)
  editor: { x: -1.25, y: 1.35, zoom: 1, clear: 1, ms: 1300 },
};
/** Quickly off, a long glide in. */
export const FLIGHT_EASING = 'cubic-bezier(0.3, 0, 0.15, 1)';

/** The part of the reef a flight sees, in windows, from the window's own corner. */
export const flightSpan = ({ x, y }: Pick<FlightPath, 'x' | 'y'>) => ({
  left: Math.min(0, x),
  top: Math.min(0, y),
  width: 1 + Math.abs(x),
  height: 1 + Math.abs(y),
});

const percent = (part: number) => `${+(part * 100).toFixed(3)}%`;
/** Where the wide picture lies in the window at the start, and how it is moved. */
export function flightOfReef(path: FlightPath) {
  const { left, top, width, height } = flightSpan(path);
  return {
    style: {
      left: percent(left),
      top: percent(top),
      width: percent(width),
      height: percent(height),
    },
    // (Of the picture's own size.)
    frames: [
      { transform: 'none' },
      {
        transform: `translate(${percent(-path.x / width)}, ${percent(-path.y / height)}) scale(${path.zoom})`,
      },
    ],
  };
}
/** How home goes: past the window's other side, or, in a dive, round the camera. */
export const flightOfHome = (path: FlightPath) =>
  path.zoom > 1
    ? [
        { transform: 'none', opacity: 1 },
        { opacity: 0, offset: 0.4 },
        { transform: 'scale(2.6)', opacity: 0 },
      ]
    : [
        { transform: 'none', opacity: 1 },
        { transform: `translate(${percent(-path.x)}, ${percent(-path.y)})`, opacity: 1 },
      ];
/** How the screen flown to comes in, from its own side. */
export const flightOfScreen = (path: FlightPath) => [
  { transform: `translate(${percent(path.x)}, ${percent(path.y)})` },
  { transform: 'none' },
];
