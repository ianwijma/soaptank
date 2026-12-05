'use client';
import { useState } from 'react';
import type { World } from '@/game/simulation/world';
import { HUD } from '@/game/core/hud';
import { MINIMAP, mapModeName, mapCenter } from '@/game/core/minimap';
import type { Vec } from '@/game/core/types';
import { holdHint } from '@/game/services/press-hold';
export function WorldMap({
  world,
  onCycle,
  offset,
}: {
  world: World;
  onCycle: () => void;
  /** The HUD layout's minimap offset. */
  offset: Vec;
}) {
  const center = mapCenter(world);
  const [held, setHeld] = useState(false);
  const left = MINIMAP.origin.x + offset.x,
    top = MINIMAP.origin.y + offset.y,
    title = `Map: ${mapModeName(world.mapMode)}. Click to cycle compact, large, and hidden.`,
    // Under the map as it is now and the edit button that sits below it (12 up and 24 high).
    below = offset.y + HUD.edit.modes[world.mapMode - 1].y + 18;
  return (
    <>
      <button
        className="map-hit"
        style={{ left, top }}
        aria-label="Change map size"
        aria-describedby="map-description"
        aria-expanded={world.mapMode === 2}
        title={title}
        // A finger has no tooltip: held, it gets the same words below the map.
        ref={holdHint(
          () => {
            world.mapHovered = true;
            setHeld(true);
          },
          () => {
            world.mapHovered = false;
            setHeld(false);
          },
        )}
        onClick={onCycle}
        onPointerEnter={() => {
          world.mapHovered = true;
        }}
        onPointerLeave={(event) => {
          if (!event.currentTarget.matches(':focus-visible')) world.mapHovered = false;
        }}
        onFocus={() => {
          world.mapHovered = true;
        }}
        onBlur={(event) => {
          if (!event.currentTarget.matches(':hover')) world.mapHovered = false;
        }}
        onKeyDown={(event) => {
          if (event.code === 'Space') {
            event.preventDefault();
            event.stopPropagation();
            if (!event.repeat) onCycle();
          }
        }}
      />
      {held ? (
        <p className="map-held-hint" role="status" style={{ left, top: below }}>
          {title}
        </p>
      ) : null}
      <p className="sr-only" id="map-description">
        Map: {mapModeName(world.mapMode)}. Position ({center.col}, {center.row}).{' '}
        {world.fields.size} fields, {world.connections.size} traveled paths.
      </p>
    </>
  );
}
