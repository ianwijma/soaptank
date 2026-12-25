/**
 * The part of the reef that the loading picture shows and that the menus show live (decision 296).
 * One table for both: `tools/loading-reef.ts` draws the still pictures from it, `MenuReefView` the
 * moving one, so the pieces lie at the same places and the still picture seems to come to life.
 */
export interface MenuReefShape {
  name: 'upright' | 'wide';
  /** The part of the reef the picture covers, in reef pixels. */
  stage: { width: number; height: number };
  /** Where the reef's origin lies in the picture (reef pixels): it moves the pieces about. */
  origin: { x: number; y: number };
  /**
   * The open sand in the middle (reef pixels, the picture's own frame): the same rule the game uses
   * for its start area, where the reef thins toward the arena's middle and the floor is mostly sand
   * (decision 289).
   */
  arena: { x: number; y: number; radius: number };
}

export const MENU_REEF_SHAPES: readonly MenuReefShape[] = [
  {
    name: 'upright',
    stage: { width: 430, height: 932 },
    origin: { x: 40, y: 120 },
    // The icon's middle: 45 % of the height, in the middle of the width.
    arena: { x: 215, y: 419, radius: 470 },
  },
  {
    name: 'wide',
    stage: { width: 720, height: 450 },
    origin: { x: 90, y: 60 },
    arena: { x: 360, y: 202, radius: 300 },
  },
];

/** The picture reaches this far past every edge of the window (CSS pixels), so its blur has none. */
export const MENU_REEF_BLEED = 8;

/** Where a window of `width` x `height` CSS pixels shows the reef, exactly as the still picture lies. */
export function menuReefPlace(width: number, height: number) {
  const shape = MENU_REEF_SHAPES[width >= height ? 1 : 0]!,
    // `object-fit: cover`, centred.
    scale = Math.max(
      (width + 2 * MENU_REEF_BLEED) / shape.stage.width,
      (height + 2 * MENU_REEF_BLEED) / shape.stage.height,
    ),
    left = (width / scale - shape.stage.width) / 2,
    top = (height / scale - shape.stage.height) / 2;
  return {
    /** CSS pixels per reef pixel. */
    scale,
    width: width / scale,
    height: height / scale,
    origin: { x: left + shape.origin.x, y: top + shape.origin.y },
    arena: { x: left + shape.arena.x, y: top + shape.arena.y, radius: shape.arena.radius },
  };
}

/** This many frames are timed; slower than `SLOW_MS` in the middle one, and the device is too slow. */
export const TIMED_FRAMES = 20;
const SLOW_MS = 60;
/** This many frames in a row over `CRAWL_MS`: no need to wait for the rest, the menu hardly moves. */
const CRAWL_FRAMES = 5,
  CRAWL_MS = 100;

/**
 * Whether the graphics are worked out by the processor (from the name of the graphics chip): a
 * window full of moving reef then holds the whole menu up, so it gets the still picture only.
 */
export const softwareGraphics = (renderer: string): boolean =>
  /swiftshader|llvmpipe|softpipe|software|basic render/i.test(renderer);

/**
 * Whether a moving reef is too much for this device, from the time between its first frames (ms). The
 * middle one counts, so a hitch or two (shaders, a busy start) do not decide it. Null: not yet known.
 */
export function reefTooSlow(gaps: readonly number[]): boolean | null {
  if (gaps.length >= CRAWL_FRAMES && gaps.slice(-CRAWL_FRAMES).every((gap) => gap > CRAWL_MS))
    return true;
  if (gaps.length < TIMED_FRAMES) return null;
  const sorted = gaps.slice(0, TIMED_FRAMES).sort((a, b) => a - b);
  return sorted[TIMED_FRAMES / 2]! > SLOW_MS;
}

/** How far the camera drifts by itself and leans with the pointer at most, CSS pixels. */
const DRIFT = 8,
  LEAN = 12;
/** Seconds until the camera moves fully: it starts exactly where the still picture lies. */
const EASE_IN = 3;

/** How far the camera is from its place (CSS pixels). `lean` is the pointer, -1 to 1 each way. */
export function menuReefSway(seconds: number, lean: { x: number; y: number }) {
  const t = Math.min(1, Math.max(0, seconds / EASE_IN)),
    ease = t * t * (3 - 2 * t);
  return {
    x: ease * (DRIFT * Math.sin(seconds * 0.23) + LEAN * lean.x),
    y: ease * (DRIFT * 0.8 * Math.sin(seconds * 0.31) + LEAN * lean.y),
  };
}
