import { importPictureMaker } from '@/game/render/look';
import { gameBusy } from '@/game/render/game-busy';
import { PhotorealPictures } from './photoreal-pictures';

/*
 * The browser's photoreal picture maker (decision 237). Only this file brings in the maker, by
 * `importPictureMaker` of `render/look` (the test build gives it a very light one). Made at the
 * first hold, ask or play; its GL context is let go when the page is hidden and, by the queue,
 * 10 s after the last use. A failure here never marks the game's photoreal as failed
 * (`game-viewport.tsx` alone does that).
 */

export const livePictures = new PhotorealPictures((givenUp) => importPictureMaker(givenUp), {
  // With a run drawing behind, one gun texture a turn; with none, several.
  uploads: () => (gameBusy() ? 1 : 4),
  busy: () => gameBusy(),
});

if (typeof document !== 'undefined') {
  const follow = () => {
    if (document.visibilityState === 'hidden') livePictures.suspend();
    else livePictures.unsuspend();
  };
  document.addEventListener('visibilitychange', follow);
  window.addEventListener('pagehide', () => livePictures.suspend());
  window.addEventListener('pageshow', follow);
  // Back on the network: what was given up is tried again.
  window.addEventListener('online', () => livePictures.retry());
}
