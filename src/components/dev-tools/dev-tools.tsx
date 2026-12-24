'use client';
import { useEffect, useState, type MouseEvent } from 'react';
import { Pill, Water } from '@/components/kit/kit';
import type { WorldCommand } from '@/game/core/commands';
import type { HudLayout } from '@/game/core/hud-layout';
import { getPerfMonitor, pixiTextureBytes, type PerfSnapshot } from '@/game/services/perf-monitor';
import { getRenderProbe } from '@/game/services/render-probe';
import type { Pace } from '@/game/services/slow-motion';
import { censusOf } from '@/game/simulation/entity-census';
import type { World } from '@/game/simulation/world';
import { DevMenu } from './dev-menu';
import { PerfPanel } from './perf-panel';
import './dev-tools.css';

/**
 * The preview developer tools (docs/preview-dev-tools-spec.md, section 6): two buttons in the top
 * right corner, Developer on top and FPS below; the menu opens under them. Loaded with `next/dynamic` behind `DEV_TOOLS_ENABLED`
 * only. Performance panel sizes: 1 the button, 2 the panel, 3 the larger panel.
 */
export default function DevTools({
  world,
  place,
  onCommand,
  pace,
  onPace,
  onSendPerformance,
}: {
  world: World;
  /** The HUD layout's `devToolsRect`: the buttons' place in the top right corner. */
  place: HudLayout['devToolsRect'];
  onCommand: (command: WorldCommand) => boolean;
  pace: Pace;
  onPace: (pace: Pace) => void;
  /** Opens the Feedback dialog with the recording attached (category Performance). */
  onSendPerformance: (report: { message: string; file: Blob }) => void;
}) {
  const [menu, setMenu] = useState(false);
  const [size, setSize] = useState<1 | 2 | 3>(1);
  const [snapshot, setSnapshot] = useState<PerfSnapshot>(() => getPerfMonitor().snapshot());
  useEffect(() => {
    const perfMonitor = getPerfMonitor();
    perfMonitor.setSource({
      census: () => censusOf(world),
      state: () => ({
        depth: world.mapPosition.col,
        level: world.progression.level,
        cheatsUsed: [...world.cheatsUsed],
      }),
      textureBytes: () => pixiTextureBytes(getRenderProbe()?.renderer),
    });
    const unsubscribe = perfMonitor.subscribe(setSnapshot);
    return () => {
      unsubscribe();
      // The tools leave with the run (back to the menu, or another world): a recording that went
      // on would sample menu frames and no run. Its frames so far stay at `lastRecording()`.
      perfMonitor.stopRecording(performance.now());
      perfMonitor.setSource(null);
    };
  }, [world]);
  useEffect(() => {
    if (!menu) return;
    const close = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMenu(false);
    };
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [menu]);

  if (!place) return null;
  // The stack's right edge is the buttons' right edge (see `.dev-stack`).
  const left = place.x + place.width,
    top = place.y;
  // A click on a button never moves the keyboard focus off the game; a number field, a choice
  // list and a text box keep it.
  const keepFocus = (event: MouseEvent) => {
    const target = event.target;
    if (!(
      target instanceof HTMLInputElement ||
      target instanceof HTMLSelectElement ||
      target instanceof HTMLTextAreaElement
    ))
      event.preventDefault();
  };
  return (
    <div className="dev-tools-layer" data-testid="soaptank-dev-tools">
      <div className="dev-stack" style={{ left, top }} onMouseDown={keepFocus}>
        <Water kind="clear">
          <Pill
            className="dev-main"
            aria-expanded={menu}
            onClick={(event) => {
              setMenu(!menu);
              event.currentTarget.blur();
            }}
          >
            Developer
          </Pill>
          {size === 1 ? (
            <Pill
              className="dev-main"
              onClick={(event) => {
                setSize(2);
                event.currentTarget.blur();
              }}
            >
              FPS {snapshot.fps}
            </Pill>
          ) : (
            <PerfPanel
              snapshot={snapshot}
              size={size}
              onCycle={() => setSize(size === 2 ? 3 : 1)}
              onSend={onSendPerformance}
            />
          )}
          {menu ? (
            <DevMenu world={world} onCommand={onCommand} pace={pace} onPace={onPace} />
          ) : null}
        </Water>
      </div>
    </div>
  );
}
