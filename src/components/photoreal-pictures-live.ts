import { markPhotorealFailed } from '@/game/services/photoreal-store';
import { PhotorealPictures } from './photoreal-pictures';

/*
 * The browser's photoreal picture maker (decision 237). Only this file brings in the GL code, and
 * it is only fetched, by `import()`, where photoreal is wanted (never in the Classic look). Made on
 * the first ask; the GL context it draws on is let go when the page is hidden (and, by the queue,
 * when idle). No WebGL2 or a lost context marks photoreal as failed in this tab (decision 268).
 */
export const livePictures = new PhotorealPictures(
  async () => {
    const { createThumbnailMaker } = await import(
      /* webpackChunkName: "photoreal" */ '@/game/render/photoreal/thumbnail'
    );
    return createThumbnailMaker();
  },
  undefined,
  undefined,
  undefined,
  markPhotorealFailed,
);

if (typeof document !== 'undefined') {
  const letGo = () => {
    if (document.visibilityState === 'hidden') livePictures.release();
  };
  document.addEventListener('visibilitychange', letGo);
  window.addEventListener('pagehide', () => livePictures.release());
}
