'use client';
import type { World } from '@/game/simulation/world';
import { Icon } from './ui';
import { hudReadout, waveCounterText } from '@/game/core/hud';
import { DEFAULT_HUD_LAYOUT, pauseButtonRect, type HudLayout } from '@/game/core/hud-layout';
import { tutorialDescription } from '@/game/core/tutorial';
import { WorldMap } from './world-map';
import { EditTankControl } from './edit-tank-control';
export function GameHud({
  world,
  onMap,
  onPause,
  onEdit,
  layout = DEFAULT_HUD_LAYOUT,
}: {
  world: World;
  onMap: () => void;
  onPause: () => void;
  onEdit: () => void;
  layout?: HudLayout;
}) {
  const { x, y, width, height } = pauseButtonRect(layout);
  return (
    <div className="game-hud">
      <WorldMap world={world} onCycle={onMap} offset={layout.offsets.minimap} />
      <button
        className="pause-hit"
        style={{ left: x, top: y, width, height }}
        aria-label="Pause game"
        onClick={onPause}
      >
        <Icon name="pause" size={12} />
      </button>
      <p className="sr-only" aria-label="Field guide">
        {tutorialDescription(world.field.tutorial)}
      </p>
      <p className="sr-only" aria-label="Tank health">
        {`${world.player.design.name}: ${world.player.life} of ${world.player.maxLife} health. ` +
          `Growth ${world.growth} of ${world.growthLength}. ` +
          `${hudReadout(world.player, world.secondaryCounter, world.growth, world.growthLength).bubblesLeft} Bubbles left.`}
      </p>
      {world.waveArenaReadout() && (
        <p className="sr-only" aria-label="Wave arena">
          {`${waveCounterText(world.waveArenaReadout()!)}. The exits are closed until the last wave is cleared.`}
        </p>
      )}
      <p className="sr-only" aria-label="Field readouts">
        Allies: {world.tacticalHud.allies.length}. Enemy health readouts:{' '}
        {world.tacticalHud.passives.filter((indicator) => indicator.kind === 'health').length}.
        Off-screen enemies on radar:{' '}
        {world.tacticalHud.passives.filter((indicator) => indicator.kind === 'radar').length}.
      </p>
      <EditTankControl world={world} onEdit={onEdit} offset={layout.offsets.editSlider} />
    </div>
  );
}
