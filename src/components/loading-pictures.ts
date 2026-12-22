// The loading screen's pictures (`tools/loading-reef.ts`, `tools/app-icons.ts`). Each name carries
// its version: new art gets a new name, so the service worker and every cache fetch it. They are in
// the worker's list (`app/sw.js/route.ts`). Kept apart from the screen itself, which is a client
// component: the page's head (a server component) needs the icon's address.
export const LOADING_ICON = '/loading/icon-1.webp';
export const LOADING_REEF_UPRIGHT = '/loading/reef-upright-1.webp';
export const LOADING_REEF_WIDE = '/loading/reef-wide-1.webp';
