/** The picture is drawn at most this many times a second, on every screen. A browser concern, not a rule. */
export const MAX_DRAWS_PER_SECOND = 60;

const INTERVAL = 1000 / MAX_DRAWS_PER_SECOND;

/**
 * A frame gap of at least this share of `INTERVAL` means the grid follows the screen. Many
 * "60 Hz" screens run slightly fast, and a grid kept on the clock would skip one of their frames
 * at regular intervals. So a screen within 2% of 60 Hz draws every frame, and may draw up to 2%
 * more than 60 times a second.
 */
const FOLLOW_SCREEN_RATIO = 0.98;

/**
 * Decides, from animation-frame times alone, whether a frame should draw.
 *
 * Draws are scheduled on a fixed grid of `INTERVAL` milliseconds. A frame draws when it is the
 * nearest one to the next grid point: it may be up to half a frame early (judged by the previous
 * frame gap, at most half an interval), so a 60 Hz screen with jitter never drops a frame, a
 * 120 Hz screen draws every second frame and 144 or 240 Hz screens draw about 60 times a second.
 * The grid keeps its phase after a draw (the remainder carries forward), with two exceptions.
 * When the frame gap is nearly a whole interval or more (`FOLLOW_SCREEN_RATIO`), the next grid
 * point is at most one interval after this frame. When a draw comes a whole interval late, after
 * a long pause or a slow screen, the grid restarts from that frame, so no backlog builds up and
 * nothing draws in a burst.
 */
export class DrawLimiter {
  private due = 0;
  private last = NaN;

  /** `now` is the animation-frame time in milliseconds. Returns true when this frame should draw. */
  shouldDraw(now: number): boolean {
    if (Number.isNaN(this.last)) {
      this.last = now;
      this.due = now + INTERVAL;
      return true;
    }
    const raw = now - this.last;
    const gap = Math.min(Math.max(raw, 0), INTERVAL);
    this.last = now;
    if (now + gap / 2 < this.due) return false;
    let next = this.due + INTERVAL;
    if (raw >= INTERVAL * FOLLOW_SCREEN_RATIO) next = Math.min(next, now + INTERVAL);
    this.due = next < now ? now + INTERVAL : next;
    return true;
  }
}
