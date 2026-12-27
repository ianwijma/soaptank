'use client';
import { useCallback } from 'react';
import { pauseLayout, type PauseAction } from '@/game/render/pause-foam';
import type { StageRuntime } from '@/game/services/stage-runtime';
import { FoamLump, type LumpButton } from './foam-lump';
import './pause-foam.css';
import { BubbleText } from './ui';

const BUTTONS: readonly LumpButton<PauseAction>[] = [
  { id: 'resume', word: 'Resume', icon: 'play' },
  { id: 'menu', word: 'Main menu', icon: 'quit' },
  { id: 'info', word: 'My tank', icon: 'info' },
  { id: 'settings', word: 'Settings', icon: 'settings' },
  { id: 'feedback', word: 'Feedback', icon: 'feedback' },
];

/** The pause screen's title and buttons (decision 308). */
export function PauseFoam({
  stage,
  shut,
  feedback,
  onPop,
  onAction,
}: {
  stage: StageRuntime;
  /** Something is over it, or it is going: it takes no presses. */
  shut: boolean;
  feedback: boolean;
  /** Something of this radius (CSS pixels) burst: its sound. */
  onPop?: (radius: number) => void;
  onAction: (action: PauseAction) => void;
}) {
  const layoutOf = useCallback(
    (width: number, height: number) => pauseLayout(width, height, feedback),
    [feedback],
  );
  return (
    <FoamLump
      stage={stage}
      shut={shut}
      layoutOf={layoutOf}
      buttons={BUTTONS}
      className="pause-foam"
      onPop={onPop}
      onAction={onAction}
    >
      {({ x, title }) => (
        <div className="pause-title" style={{ left: x, top: title.y }}>
          <BubbleText size={title.size}>paused</BubbleText>
        </div>
      )}
    </FoamLump>
  );
}
