// What the photoreal look's first picture needs: the reef, the arena film, the bubble atlas and the
// guns of the field. The canvas stays unseen until then, however long it takes (`render/repair`
// holds the run meanwhile). Render side only: nothing here reads or changes the rules.

/** `wait`: something it needs is still loading; `ready`: all in; `failed`: it will not come. */
export type Readiness = 'wait' | 'ready' | 'failed';

/** What the first picture needs, as the handle knows it. */
export interface FirstFrameParts {
  /** The reef and arena pictures: loaded, still loading, or failed. */
  pictures: 'loading' | 'loaded' | 'failed';
  /** The bubble atlas: the gun collars come from it, so a failed one fails the look. */
  atlas: 'loading' | 'loaded' | 'failed';
  /** The reef and the arena film hold their pictures. */
  reefReady: boolean;
  filmReady: boolean;
  /** Guns of the field whose model is not up on the GPU yet (loading or warming). */
  gunsPending: boolean;
}

export function firstFrameReadiness(parts: FirstFrameParts): Readiness {
  if (parts.pictures === 'failed' || parts.atlas === 'failed') return 'failed';
  if (parts.pictures === 'loading' || !parts.reefReady || !parts.filmReady) return 'wait';
  if (parts.atlas === 'loading' || parts.gunsPending) return 'wait';
  return 'ready';
}
