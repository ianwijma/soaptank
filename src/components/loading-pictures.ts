// The loading screen's pictures (`tools/loading-reef.ts`, `tools/app-icons.ts`). Each name carries
// its version: new art gets a new name, so the service worker and every cache fetch it. They are in
// the worker's list (`app/sw.js/route.ts`). Kept apart from the screen itself, which is a client
// component: the page's head (a server component) needs the icon's address.
export const LOADING_ICON = '/loading/icon-1.webp';
export const LOADING_REEF_UPRIGHT = '/loading/reef-upright-2.webp';
export const LOADING_REEF_WIDE = '/loading/reef-wide-2.webp';

/**
 * How the reef looks on the loading screen (decisions 278 and 289): as bright as the game's
 * starting area, and dark only in the strip behind the words, the bar and the buttons. The CSS in
 * globals.css (`.loading-reef`, `.loading-overlay`) has the same numbers, the iPhone launch pictures
 * (`app/startup/[file]/route.ts`) draw them in pixels, and `tests/loading-look.test.ts` checks that
 * all of them agree.
 */
export const LOADING_LOOK = {
  brightness: 1.07,
  saturate: 0.8,
  /** In screen pixels. */
  blur: 1.25,
  overlay: {
    colour: [4, 24, 36],
    alpha: 0.55,
    /** Clear down to `from` of the height, full `alpha` from `to` on. */
    tall: { from: 0.56, to: 0.8 },
    /** An upright window at most 780 screen pixels high (an iPhone SE or 8 Plus): both buttons push the words up. */
    low: { from: 0.38, to: 0.58 },
    /** A window at most 520 screen pixels high (a phone on its side): the words sit higher. */
    short: { from: 0.36, to: 0.58 },
  },
} as const;
