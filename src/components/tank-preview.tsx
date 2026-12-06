'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { TankDesign } from '@/game/core/types';
import { cardKey, cardRenderer } from './tank-card-renderer';
/**
 * A card's picture of a tank, drawn by the shared renderer once the card scrolls into view. It
 * is a still picture. It plays while the pointer is over it, and on a touch screen a tap on it
 * plays it (a second tap, or a tap on another card, stops it), so a tap on the picture does not
 * press the card's own button there.
 */
export function TankPreview({ tank, size = 130 }: { tank: TankDesign; size?: number }) {
  const holder = useRef<HTMLSpanElement>(null),
    stopPlay = useRef<(() => void) | null>(null),
    touched = useRef(false),
    [near, setNear] = useState(false),
    // The picture is kept with the key it was drawn for, so a card that is given another tank
    // shows nothing, not the old tank, until the new picture is drawn.
    [shown, setShown] = useState({ key: '', src: '' }),
    // The picture of the frame being played; empty when the card shows its still picture.
    [frame, setFrame] = useState(''),
    key = useMemo(() => cardKey(tank, size), [tank, size]),
    ready = shown.key === key && !!shown.src;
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
  // Another tank or size ends the play; so does leaving the screen.
  useEffect(() => () => stopPlay.current?.(), [key]);
  const play = () => {
    if (!ready || stopPlay.current) return;
    stopPlay.current = cardRenderer.play(tank, size, setFrame, () => {
      stopPlay.current = null;
      setFrame('');
    });
  };
  const stop = () => stopPlay.current?.();
  return (
    <span
      ref={holder}
      className="tank-card-holder"
      data-playing={frame ? 'true' : 'false'}
      style={{ width: size, height: size }}
      onPointerDown={(e) => {
        touched.current = e.pointerType === 'touch';
      }}
      onPointerEnter={(e) => e.pointerType !== 'touch' && play()}
      onPointerLeave={(e) => e.pointerType !== 'touch' && stop()}
      onClick={(e) => {
        if (!touched.current) return;
        touched.current = false;
        // A tap plays the card; it does not also press the button the picture sits in.
        e.stopPropagation();
        if (stopPlay.current) stop();
        else play();
      }}
    >
      {ready ? (
        <img
          className="tank-preview"
          width={size}
          height={size}
          src={frame || shown.src}
          alt={`${tank.name} tank`}
        />
      ) : null}
    </span>
  );
}
