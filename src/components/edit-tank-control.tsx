'use client';
import { useEffect, useRef } from 'react';
import { editButtonRect, type HudLayout } from '@/game/core/hud-layout';
import type { World } from '@/game/simulation/world';

/** The model owns motion; this transparent native button follows the painted hit bounds each frame. */
export function EditTankControl({
  world,
  onEdit,
  layout,
}: {
  world: World;
  onEdit: () => void;
  layout: HudLayout;
}) {
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    let frame = 0;
    let lastBounds = '';
    const update = () => {
      const button = ref.current,
        { x, y, width, height } = editButtonRect(layout, world.editSlider);
      if (button) {
        const bounds = `left:${x}px;top:${y}px;width:${width}px;height:${height}px`;
        if (bounds !== lastBounds) {
          button.style.cssText = bounds;
          lastBounds = bounds;
        }
        const disabled = !world.canEdit || x + width <= 0;
        if (button.disabled !== disabled) button.disabled = disabled;
      }
      frame = requestAnimationFrame(update);
    };
    update();
    return () => cancelAnimationFrame(frame);
  }, [world, layout]);
  return (
    <button
      ref={ref}
      className="edit-hit"
      aria-label="Edit your tank"
      onClick={() => {
        if (world.canEdit) onEdit();
      }}
      onPointerEnter={() => {
        world.editSlider.hovered = true;
      }}
      onPointerLeave={(event) => {
        if (!event.currentTarget.matches(':focus-visible')) world.editSlider.hovered = false;
      }}
      onFocus={() => {
        world.editSlider.hovered = true;
      }}
      onBlur={(event) => {
        if (!event.currentTarget.matches(':hover')) world.editSlider.hovered = false;
      }}
      onKeyDown={(event) => {
        if (event.code === 'Space') {
          event.preventDefault();
          event.stopPropagation();
          if (!event.repeat && world.canEdit) onEdit();
        }
      }}
    />
  );
}
