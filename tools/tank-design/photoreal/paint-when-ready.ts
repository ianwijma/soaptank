import type {
  PictureMaker,
  PictureRequest,
  PictureTarget,
} from '../../../src/game/render/photoreal/picture-request';

/*
 * Pure: asks the picture maker again until the guns are in, so no picture is ever without one.
 */

export const READY_TIMEOUT_MS = 30000;
const MAX_FAILURES = 3;

export async function paintWhenReady(
  maker: Pick<PictureMaker, 'paint'>,
  target: PictureTarget,
  request: PictureRequest,
  name: string,
  wait: () => Promise<void>,
  now: () => number,
  timeoutMs = READY_TIMEOUT_MS,
): Promise<void> {
  const started = now();
  // The maker asks a failed gun again at once and answers "waiting" meanwhile, so a wait does not
  // end the run of failures; only a painted picture does.
  let failures = 0;
  const error = (what: string) =>
    new Error(`${name}: ${what} (weapon types ${request.circles.weapons.join(', ') || 'none'})`);
  for (;;) {
    const result = maker.paint(target, request);
    if (result === 'ready') return;
    if (result === 'failed' && ++failures >= MAX_FAILURES)
      throw error(`a gun failed to load ${MAX_FAILURES} times in a row`);
    if (now() - started >= timeoutMs) throw error(`the guns did not load in ${timeoutMs / 1000} s`);
    await wait();
  }
}
