'use client';
import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react';
import { offscreenResolution, UNSCALED } from '@/game/render/sharpness';
import type { RenderScaleSource } from '@/game/services/render-scale';

/**
 * The resolution an offscreen tank app of `width` by `height` stage pixels should draw at now, as a
 * ref: the apps read it on their next draw, so a change neither restarts them nor their clocks.
 */
export function useOffscreenResolution(
  renderScale: RenderScaleSource | undefined,
  efficient: boolean,
  width: number,
  height: number,
) {
  const subscribe = useCallback(
    (listener: () => void) => renderScale?.subscribe(listener) ?? (() => {}),
    [renderScale],
  );
  const read = () =>
    offscreenResolution({
      ...(renderScale?.current ?? UNSCALED),
      efficient,
      stageWidth: width,
      stageHeight: height,
    });
  const resolution = useSyncExternalStore(subscribe, read, read);
  const ref = useRef(resolution);
  useEffect(() => {
    ref.current = resolution;
  }, [resolution]);
  return ref;
}
