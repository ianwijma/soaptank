'use client';
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { CREATOR_GUIDE, advanceCreatorGuide } from '@/game/core/creator-guide';
import { CreatorPrimitives } from './creator-controls';

/** The shape id of the guide's veil: a white rectangle at 10% opacity over the whole box. */
const VEIL_SHAPE = 595;
const isVeil = (piece: { id: number }) => piece.id === VEIL_SHAPE;

export function CreatorGuide({
  seen,
  onStart,
  onClose,
}: {
  seen: boolean;
  onStart?: () => void;
  onClose: () => void;
}) {
  const [frame, setFrame] = useState(() => (seen ? 1 : 2)),
    [hover, setHover] = useState<string | null>(null),
    reported = useRef(seen),
    root = useRef<HTMLElement>(null);
  useEffect(() => {
    root.current?.focus({ preventScroll: true });
  }, []);
  useEffect(() => {
    if (!reported.current) {
      reported.current = true;
      onStart?.();
    }
  }, [onStart]);
  if (frame === 1) return null;
  const page = CREATOR_GUIDE.frames.find((f) => f.frame === frame)!,
    m = CREATOR_GUIDE.parent;
  return (
    <section
      ref={root}
      role="dialog"
      aria-modal="true"
      tabIndex={-1}
      className="creator-guide"
      aria-label="Tank creator guide"
      data-guide-frame={frame}
      onKeyDown={(event) => {
        if (event.key !== 'Tab') return;
        const buttons = [...root.current!.querySelectorAll<HTMLButtonElement>('button')],
          current = buttons.indexOf(document.activeElement as HTMLButtonElement),
          next =
            current < 0
              ? event.shiftKey
                ? buttons.length - 1
                : 0
              : (current + (event.shiftKey ? -1 : 1) + buttons.length) % buttons.length;
        event.preventDefault();
        buttons[next]?.focus();
      }}
      style={
        {
          transform: `matrix(${m.a},${m.b},${m.c},${m.d},${m.tx / 20},${m.ty / 20})`,
          // Where the guide's own origin is in the box, for the veil (see below).
          '--guide-x': `${m.tx / 20}px`,
          '--guide-y': `${m.ty / 20}px`,
        } as CSSProperties
      }
    >
      <p className="sr-only" aria-live="polite">
        {page.text}
      </p>
      {/* The authored veil (a faint white rectangle behind the guide's text) covers the whole view
          instead of the 550x450 box, so no lighter box shows in a wider window. */}
      {page.art.some(isVeil) ? <div className="creator-guide-veil" /> : null}
      <svg viewBox="0 0 550 450" aria-hidden="true">
        <CreatorPrimitives pieces={page.art.filter((piece) => !isVeil(piece))} />
      </svg>
      {page.buttons
        .filter((b) => frame !== 2 || b.name !== 'back_tut')
        .map((button) => {
          const b = button.bounds,
            matrix = button.matrix,
            state = hover === button.name ? 2 : 1;
          return (
            <button
              key={button.name}
              type="button"
              className="creator-guide-button"
              aria-label={
                button.name === 'back_tut'
                  ? 'Previous creator guide page'
                  : 'Next creator guide page'
              }
              onPointerEnter={() => setHover(button.name)}
              onPointerLeave={() => setHover(null)}
              onFocus={() => setHover(button.name)}
              onBlur={() => setHover(null)}
              style={{
                left: matrix.tx / 20 + b.x,
                top: matrix.ty / 20 + b.y,
                width: b.width,
                height: b.height,
              }}
              onClick={() => {
                setHover(null);
                const next = advanceCreatorGuide(frame, button.name === 'back_tut');
                setFrame(next);
                if (next === 1) onClose();
              }}
            >
              <svg viewBox={`${b.x} ${b.y} ${b.width} ${b.height}`} aria-hidden="true">
                <CreatorPrimitives pieces={button.art[state - 1]} />
              </svg>
            </button>
          );
        })}
    </section>
  );
}
