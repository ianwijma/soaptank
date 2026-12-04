'use client';
import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import type { TankDesign } from '@/game/core/types';
import type { StageRuntime } from '@/game/services/stage-runtime';
import { TANK_VIEWER, viewerWidget, viewerEquipmentFields } from '@/game/core/tank-viewer';
import { ViewerArt, ViewerFields, ViewerGroup } from './tank-viewer-art';
import { useTapAway } from './use-tap-away';
const HINT = 'All the detailed information for the tank';
/** The statistics buttons: closed mask, fresh ten-frame expanding child, immediate collapse. */
export function TankViewerStatistics({
  stage,
  tank,
  onHover,
}: {
  stage: StageRuntime;
  tank: TankDesign;
  /** The viewer's one hint line, which other controls write too: a setter, to clear only ours. */
  onHover: Dispatch<SetStateAction<string>>;
}) {
  const [open, setOpen] = useState(false),
    windowRef = useRef<HTMLDivElement>(null),
    originRef = useRef<HTMLDivElement>(null),
    hit = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    let age = 1;
    function paint() {
      const b = open ? TANK_VIEWER.statistics.frames[age - 1].mask : TANK_VIEWER.statistics.closed;
      for (const node of [windowRef.current, hit.current])
        if (node)
          Object.assign(node.style, {
            left: `${b.x}px`,
            top: `${b.y}px`,
            width: `${b.width}px`,
            height: `${b.height}px`,
          });
      if (originRef.current)
        Object.assign(originRef.current.style, { left: `${-b.x}px`, top: `${-b.y}px` });
      windowRef.current?.setAttribute('data-statistics-frame', String(open ? age : 0));
    }
    paint();
    return stage.subscribe({
      step: () => {
        if (open && age < 10) {
          age++;
          paint();
        }
      },
    });
  }, [open, stage]);
  const w = viewerWidget(1137, open ? 2 : 1),
    clip = w.children.find((p) => p.name === 'textBoxes_mc')!;
  const show = () => {
    setOpen(true);
    onHover(HINT);
  };
  // Another control may have set its hint already (a tap's `pointerenter` comes before its press).
  const hide = () => {
    setOpen(false);
    onHover((hint) => (hint === HINT ? '' : hint));
  };
  // The button covers the open window, so a tap on the window leaves it open.
  useTapAway(hit, open, hide);
  return (
    <ViewerGroup
      matrix={viewerWidget(1169).children.find((p) => p.name === 'largeTankStats_mc')!.matrix}
    >
      <div className="viewer-statistics-window" ref={windowRef}>
        <div className="viewer-group" ref={originRef}>
          <div
            aria-hidden="true"
            className="viewer-group viewer-statistics-background"
            style={{
              left: TANK_VIEWER.statistics.background.bounds.x,
              top: TANK_VIEWER.statistics.background.bounds.y,
              width: TANK_VIEWER.statistics.background.bounds.width,
              height: TANK_VIEWER.statistics.background.bounds.height,
              background: `linear-gradient(to bottom, ${TANK_VIEWER.statistics.background.stops.map((s) => `rgb(${s.color.slice(0, 3).join(',')}) ${(s.ratio / 255) * 100}%`).join(',')})`,
            }}
          />
          <ViewerArt symbol={1137} frame={open ? 2 : 1} />
          <ViewerGroup matrix={clip.matrix}>
            <ViewerArt symbol={1129} />
            <ViewerFields symbol={1129} values={viewerEquipmentFields(tank)} />
          </ViewerGroup>
        </div>
      </div>
      <button
        ref={hit}
        className="viewer-button finger-target"
        aria-label="Tank equipment details"
        aria-expanded={open}
        onPointerEnter={show}
        onPointerLeave={(event) => {
          if (event.pointerType !== 'touch') hide();
        }}
        // A browser may not focus a tapped button: the tap itself shows the window.
        onClick={show}
        onFocus={show}
        onBlur={hide}
      />
    </ViewerGroup>
  );
}
