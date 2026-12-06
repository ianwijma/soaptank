'use client';
import { useEffect, useRef, useState } from 'react';
import type { TankDesign } from '@/game/core/types';
import { cardRenderer } from './tank-card-renderer';
/** A card's picture of a tank, drawn by the shared renderer once the card scrolls into view. */
export function TankPreview({ tank, size = 130 }: { tank: TankDesign; size?: number }) {
  const holder = useRef<HTMLSpanElement>(null),
    [near, setNear] = useState(false),
    [src, setSrc] = useState('');
  useEffect(() => {
    const node = holder.current;
    if (!node) return;
    if (typeof IntersectionObserver === 'undefined') return setNear(true);
    const watch = new IntersectionObserver(
      (seen) => {
        if (seen.some((s) => s.isIntersecting)) {
          setNear(true);
          watch.disconnect();
        }
      },
      { rootMargin: '120px' },
    );
    watch.observe(node);
    return () => watch.disconnect();
  }, []);
  useEffect(() => {
    if (near) setSrc(cardRenderer.picture(tank, size));
  }, [near, tank, size]);
  return (
    <span ref={holder} className="tank-card-holder" style={{ width: size, height: size }}>
      {src ? (
        <img
          className="tank-preview"
          width={size}
          height={size}
          src={src}
          alt={`${tank.name} tank`}
        />
      ) : null}
    </span>
  );
}
