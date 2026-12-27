'use client';
import { useState } from 'react';
import type { World } from '@/game/simulation/world';
import { mapButtonRect, mapRect, type HudLayout } from '@/game/core/hud-layout';
import { hudSizes } from '@/game/core/hud-panels';
import { mapModeName, mapCenter } from '@/game/core/minimap';
import { holdHint } from '@/game/services/press-hold';
export function WorldMap({
  world,
  onCycle,
  layout,
}: {
  world: World;
  onCycle: () => void;
  layout: HudLayout;
}) {
  const center = mapCenter(world);
  const [held, setHeld] = useState(false);
  const { x: left, y: top, width, height } = mapButtonRect(layout),
    title = `Map: ${mapModeName(world.mapMode)}. Click to cycle compact, large, and hidden.`,
    // Under the map as it is now and the edit button below it.
    map = mapRect(layout, world.mapMode),
    { edit, gap } = hudSizes(layout.kind),
    below = map.y + map.height + edit + 2 * gap;
  return (
    <>
      <button
        className="map-hit"
        style={{ left, top, width, height }}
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
