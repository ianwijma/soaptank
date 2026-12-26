/**
 * Where each menu screen lies in the reef behind the menus, and the camera that flies between them
 * (decision 296, "All directions"). The reef, the foam and the screens all ask it for the same place,
 * so they move as one. Distances are in windows from home, so a new window size changes nothing here.
 */
export type MenuPlace = 'home' | 'tanks' | 'workshop' | 'settings' | 'enemies';

interface Spot {
  x: number;
  y: number;
  /** World light there: 1 at the surface, 0 in the deep. */
  light: number;
  /** The size of its open sand; home's is 1. */
  clear: number;
}
/** How far two neighbours are apart: more than a window, so that they are never seen together. */
const ACROSS = 1.25,
  DOWN = 1.35;
export const MENU_PLACES: Readonly<Record<MenuPlace, Spot>> = {
  home: { x: 0, y: 0, light: 1, clear: 1 },
  tanks: { x: -ACROSS, y: 0, light: 0.94, clear: 1.5 },
  workshop: { x: ACROSS, y: 0, light: 0.9, clear: 0.7 },
  settings: { x: 0, y: -DOWN, light: 1, clear: 0.7 },
  enemies: { x: 0, y: DOWN, light: 0.22, clear: 0.6 },
};

/** Milliseconds a flight takes, and how many more for each window it covers. */
const LEAST_MS = 850,
  MS_PER_WINDOW = 260;

/** How far a flight is after this share of its time: quickly off, a long glide in. */
export function glide(t: number): number {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  return t < 0.4 ? 3.264 * t * t * (1 - 0.35 * t) : 1 - (1 - t) ** 3 * 2.55;
}

export class MenuCamera {
  place: MenuPlace = 'home';
  /** Whether there is a moving reef to fly over; without one a new place is there at once. */
  flies = false;
  private from = { x: 0, y: 0, light: 1 };
  private start = 0;
  /** 0: it is where it should be. */
  private length = 0;

  /** To another place, from wherever it is at `now` (ms). */
  go(place: MenuPlace, now: number) {
    if (place === this.place) return;
    this.from = this.at(now);
    this.place = place;
    const to = MENU_PLACES[place];
    this.start = now;
    this.length = this.flies
      ? LEAST_MS + MS_PER_WINDOW * Math.hypot(to.x - this.from.x, to.y - this.from.y)
      : 0;
  }
  /** Ends a flight: it is there. */
  settle() {
    this.length = 0;
  }
  /** Milliseconds until it is there. */
  left(now: number) {
    return this.length ? Math.max(0, this.start + this.length - now) : 0;
  }
  /** Its place in windows from home, and the light there. */
  at(now: number): { x: number; y: number; light: number } {
    const { x, y, light } = MENU_PLACES[this.place];
    if (!this.left(now)) return { x, y, light };
    const k = glide((now - this.start) / this.length),
      { from } = this;
    return {
      x: from.x + (x - from.x) * k,
      y: from.y + (y - from.y) * k,
      light: from.light + (light - from.light) * k,
    };
  }
  /** How far a place is from the window now (CSS pixels); 0 for the one the camera is at. */
  offset(place: MenuPlace, now: number, size: { width: number; height: number }) {
    const at = this.at(now),
      spot = MENU_PLACES[place];
    return { x: (spot.x - at.x) * size.width, y: (spot.y - at.y) * size.height };
  }
}

/** How much a spot's open sand counts, 0 to 1, from where the camera is: 0 from a window away. */
export const spotNearness = (spot: { x: number; y: number }, camera: { x: number; y: number }) =>
  Math.max(0, 1 - Math.hypot(spot.x - camera.x, spot.y - camera.y));

/** The one camera of the menus: the shell sends it, `MenuReef` says whether it may fly. */
export const menuCamera = new MenuCamera();

/**
 * How far home is from its place while the camera flies there or away, CSS pixels. Where nothing flies
 * home stays, and only fades; but once it is `left` for another screen it is out of the window, also
 * when the reef it flew over is suddenly gone.
 */
export function homeAway(
  camera: MenuCamera,
  left: boolean,
  now: number,
  size: { width: number; height: number },
) {
  return camera.flies || left ? camera.offset('home', now, size) : { x: 0, y: 0 };
}
