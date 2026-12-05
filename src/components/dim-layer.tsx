import type { Ref } from 'react';

/** How a screen dims the live game view behind its panel: a colour and its strongest opacity. */
export type Dim = { color: string; strength: number };

/** The one dim every screen over the live game view uses: black at 50%. */
export const SCREEN_DIM: Dim = { color: 'rgb(0,0,0)', strength: 0.5 };

/** The opacity at `progress`, from 0 (no dim) to 1 (the full strength). */
export const dimOpacity = (dim: Dim, progress: number) =>
  dim.strength * Math.min(1, Math.max(0, progress));

/**
 * A flat colour over the whole of its positioned parent. It never takes the pointer. The owner
 * moves `ref.current.style.opacity` each frame with `dimOpacity`; `progress` only sets the first
 * paint.
 */
export function DimLayer({
  dim,
  progress = 0,
  ref,
  className = '',
}: {
  dim: Dim;
  progress?: number;
  ref?: Ref<HTMLDivElement>;
  className?: string;
}) {
  return (
    <div
      ref={ref}
      className={`dim-layer ${className}`.trim()}
      aria-hidden="true"
      style={{ background: dim.color, opacity: dimOpacity(dim, progress) }}
    />
  );
}
