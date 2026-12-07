'use client';
import { useEffect, useState } from 'react';
import { canvasPixelRatio } from '@/game/render/sharpness';

/**
 * The device pixels per CSS pixel for a canvas of the editor, kept up to date: a window dragged
 * to another display, or a browser zoom, changes it without changing the canvas's CSS size.
 */
export function usePixelRatio(): number {
  const [ratio, setRatio] = useState(canvasPixelRatio);
  useEffect(() => {
    // A query for the ratio now in use stops matching when it changes.
    const query = window.matchMedia(`(resolution: ${ratio}dppx)`);
    const change = () => setRatio(canvasPixelRatio());
    query.addEventListener('change', change);
    return () => query.removeEventListener('change', change);
  }, [ratio]);
  return ratio;
}
