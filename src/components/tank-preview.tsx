'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { TankDesign } from '@/game/core/types';
import { cardKey, cardRenderer } from './tank-card-renderer';
/** A card's picture of a tank, drawn by the shared renderer once the card scrolls into view. */
export function TankPreview({ tank, size = 130 }: { tank: TankDesign; size?: number }) {
  const holder = useRef<HTMLSpanElement>(null),
    [near, setNear] = useState(false),
    // The picture is kept with the key it was drawn for, so a card that is given another tank
    // shows nothing, not the old tank, until the new picture is drawn.
    [shown, setShown] = useState({ key: '', src: '' }),
    key = useMemo(() => cardKey(tank, size), [tank, size]);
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
    if (near) setShown({ key, src: cardRenderer.picture(tank, size) });
  }, [near, key, tank, size]);
  return (
    <span ref={holder} className="tank-card-holder" style={{ width: size, height: size }}>
      {shown.key === key && shown.src ? (
        <img
          className="tank-preview"
          width={size}
          height={size}
          src={shown.src}
          alt={`${tank.name} tank`}
        />
      ) : null}
    </span>
  );
}
