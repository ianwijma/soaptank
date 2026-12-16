'use client';
import type { Ref } from 'react';
import {
  stickKnob,
  TOUCH_BUTTON_RADIUS,
  TOUCH_KNOB_RADIUS,
  TOUCH_STICK_RADIUS,
} from '@/game/core/touch-stick';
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
      <g data-button="secondary">
        <circle className="touch-button" r={TOUCH_BUTTON_RADIUS} />
        <text className="touch-button-label">2ND</text>
      </g>
    </svg>
  );
}

/** Shows the held sticks where their thumbs are, with the button; null hides them all. A null button (no secondary weapon) is hidden too. */
export function paintTouchSticks(layer: SVGSVGElement, sticks: TouchSticks | null) {
  // Read once, and only when there is something to place.
  let box: DOMRect | undefined;
  const measured = () => {
    if (!box) {
      box = layer.getBoundingClientRect();
      // One unit of the drawing is one CSS pixel of the screen, whatever scale the stage has.
      layer.setAttribute('viewBox', `0 0 ${box.width} ${box.height}`);
    }
    return box;
  };
  const place = (node: Element, x: string, y: string, point: { x: number; y: number }) => {
    const { left, top } = measured();
    node.setAttribute(x, `${point.x - left}`);
    node.setAttribute(y, `${point.y - top}`);
  };
  for (const side of SIDES) {
    const group = layer.querySelector<SVGGElement>(`[data-stick="${side}"]`)!,
      stick = sticks?.[side];
    group.toggleAttribute('data-held', !!stick);
    if (!stick) continue;
    const [ring, knob] = group.children;
    place(ring!, 'cx', 'cy', stick.origin);
    place(knob!, 'cx', 'cy', stickKnob(stick));
  }
  const group = layer.querySelector<SVGGElement>('[data-button]')!,
    button = sticks?.button;
  group.toggleAttribute('data-held', !!button);
  group.toggleAttribute('data-pressed', !!button?.pressed);
  if (!button) return;
  const [circle, label] = group.children;
  place(circle!, 'cx', 'cy', button.at);
  place(label!, 'x', 'y', button.at);
}
