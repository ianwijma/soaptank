import {
  FLIGHT_EASING,
  FLIGHTS,
  flightOfHome,
  flightOfReef,
  flightOfScreen,
  type FlightPath,
  type FlightTo,
} from '@/game/render/menu-flight';

/** The last pictures of the live reef: the whole way of the flight, and the foam alone. */
export interface FlightPictures {
  reef: HTMLCanvasElement;
  foam: HTMLCanvasElement | null;
}
/** Takes them, of the reef as it is now; null when it cannot. The live reef's (`MenuReef`). */
type Camera = (path: FlightPath) => { box: HTMLElement; pictures: FlightPictures } | null;

/** After this share of its time a flight has less than a twentieth of the way to go. */
const AS_GOOD_AS_THERE = 0.7;

let camera: Camera | null = null;
let layer: HTMLElement | null = null;
let flying: Animation | null = null;

/** Home as it stands, words and all: a copy that only moves. */
function copyOfHome() {
  const home = document.querySelector<HTMLElement>('.foam-menu:not([inert])');
  if (!home) return null;
  const copy = home.cloneNode(true) as HTMLElement,
    from = home.querySelectorAll('canvas');
  copy.querySelectorAll('canvas').forEach((canvas, i) => {
    if (from[i]!.width && from[i]!.height) canvas.getContext('2d')?.drawImage(from[i]!, 0, 0);
  });
  for (const node of copy.querySelectorAll('[id]')) node.removeAttribute('id');
  return copy;
}

/**
 * Flies from home to a screen that needs the reef's graphics context (`menu-flight` in the renderer).
 * `leave` is called before the shell changes the screen: the reef is still live then.
 */
export const menuFlight = {
  /** The live reef lends itself; the returned call takes it back. */
  lend(mine: Camera) {
    camera = mine;
    return () => {
      if (camera === mine) camera = null;
    };
  },
  leave(to: FlightTo) {
    this.land();
    const path = FLIGHTS[to];
    let taken: ReturnType<Camera> = null;
    try {
      taken = camera?.(path) ?? null;
    } catch (problem) {
      // The screen is there at once, as without a live reef.
      console.warn('menu: no flight', problem);
    }
    if (!taken) return;
    const { box, pictures } = taken,
      timing = { duration: path.ms, easing: FLIGHT_EASING, fill: 'both' } as const,
      { style, frames } = flightOfReef(path);
    layer = document.createElement('div');
    layer.className = 'menu-flight';
    layer.inert = true;
    layer.dataset.flight = to;
    Object.assign(pictures.reef.style, style);
    layer.append(pictures.reef);
    const home = document.createElement('div'),
      copy = pictures.foam && copyOfHome();
    home.className = 'menu-flight-home';
    if (pictures.foam) home.append(pictures.foam);
    if (copy) home.append(copy);
    layer.append(home);
    box.append(layer);
    flying = pictures.reef.animate(frames, timing);
    home.animate(flightOfHome(path), timing);
    // A run and the arena end it with their first picture (`land`).
    if (to === 'editor') flying.onfinish = () => this.land();
  },
  /** A part of the screen flown to comes in with the flight, if there is one. */
  arrive(screen: Element) {
    if (layer?.dataset.flight !== 'editor' || !flying) return;
    const coming = screen.animate(flightOfScreen(FLIGHTS.editor), {
      duration: FLIGHTS.editor.ms,
      easing: FLIGHT_EASING,
    });
    // As one with the reef, however long the screen took to make.
    if (flying.startTime !== null) coming.startTime = flying.startTime;
  },
  /** Milliseconds until it is as good as there: a game that is ready sooner waits for that. */
  left() {
    const to = layer?.dataset.flight as FlightTo | undefined;
    if (!to || !flying) return 0;
    return Math.max(0, FLIGHTS[to].ms * AS_GOOD_AS_THERE - Number(flying.currentTime ?? 0));
  },
  /** It is over: what was flown to covers the reef. */
  land() {
    flying?.cancel();
    layer?.remove();
    layer = flying = null;
  },
};
