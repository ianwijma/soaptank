'use client';
import type { Ref } from 'react';
import { stickKnob, TOUCH_KNOB_RADIUS, TOUCH_STICK_RADIUS } from '@/game/core/touch-stick';
import type { TouchSticks } from '@/game/services/touch-device';

const SIDES = ['move', 'aim'] as const;

/**
 * The drawn touch sticks: a layer over the game picture that takes no pointer events. The game
 * screen paints it on every drawn frame with `paintTouchSticks`, not through React.
 */
export function TouchSticksLayer({ ref }: { ref: Ref<SVGSVGElement> }) {
  return (
    <svg ref={ref} className="touch-sticks" aria-hidden="true">
      {SIDES.map((side) => (
        <g key={side} data-stick={side}>
          <circle className="touch-stick-ring" r={TOUCH_STICK_RADIUS} />
          <circle className="touch-stick-knob" r={TOUCH_KNOB_RADIUS} />
        </g>
      ))}
    </svg>
  );
}

/** Shows the held sticks where their thumbs are; null hides both. */
export function paintTouchSticks(layer: SVGSVGElement, sticks: TouchSticks | null) {
  // Read once, and only when there is something to place.
  let box: DOMRect | undefined;
  for (const side of SIDES) {
    const group = layer.querySelector<SVGGElement>(`[data-stick="${side}"]`)!,
      stick = sticks?.[side];
    group.toggleAttribute('data-held', !!stick);
    if (!stick) continue;
    if (!box) {
      box = layer.getBoundingClientRect();
      // One unit of the drawing is one CSS pixel of the screen, whatever scale the stage has.
      layer.setAttribute('viewBox', `0 0 ${box.width} ${box.height}`);
    }
    const [ring, knob] = group.children,
      at = stickKnob(stick);
    ring!.setAttribute('cx', `${stick.origin.x - box.left}`);
    ring!.setAttribute('cy', `${stick.origin.y - box.top}`);
    knob!.setAttribute('cx', `${at.x - box.left}`);
    knob!.setAttribute('cy', `${at.y - box.top}`);
  }
}
