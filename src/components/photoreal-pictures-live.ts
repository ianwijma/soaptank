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

/** A frame this slow (ms, the median of a few) is not healthy: a prewarm waits. */
export const HEALTHY_FRAME_MS = 24;

/** Whether the page draws its frames in time right now: the median of a few animation frames. */
async function framesHealthy(count = 6): Promise<boolean> {
  if (typeof requestAnimationFrame !== 'function') return true;
  const gaps: number[] = [];
  let last = await new Promise<number>((resolve) => requestAnimationFrame(resolve));
  for (let i = 0; i < count; i++) {
    const now = await new Promise<number>((resolve) => requestAnimationFrame(resolve));
    gaps.push(now - last);
    last = now;
  }
  gaps.sort((a, b) => a - b);
  return gaps[gaps.length >> 1]! <= HEALTHY_FRAME_MS;
}

export const livePictures = new PhotorealPictures(() => importPictureMaker(), {
  // With a run drawing behind, one gun texture a turn; with none, several.
  uploads: () => (gameBusy() ? 1 : 4),
  healthy: () => framesHealthy(),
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
}
