import { createRoot } from 'react-dom/client';
import { StrictMode, useRef, useState } from 'react';
import { PausePanel, type PauseControls } from '../../src/components/pause-panel';
import { SettingsScreen } from '../../src/components/settings-screen';
import type { Settings } from '../../src/game/core/types';
import type { AssetPack } from '../../src/game/assets/asset-pack';
import { DEFAULT_SETTINGS } from '../../src/game/core/constants';
import { StageRuntime } from '../../src/game/services/stage-runtime';
import { World, emptyInput } from '../../src/game/simulation/world';
import { fixtureRenderer } from './fixture-renderer';

function PauseFixture({
  pack,
  world,
  stage,
  onResume,
  host,
}: {
  pack: AssetPack;
  world: World;
  stage: StageRuntime;
  onResume: () => void;
  host: HTMLElement;
}) {
  const controls = useRef<PauseControls>(null);
  const [covered, setCovered] = useState(false);
  const [settings, setSettings] = useState<Settings>({ ...DEFAULT_SETTINGS });
  return (
    <>
      <PausePanel
        pack={pack}
        poses={world.poses}
        tank={world.player}
        stage={stage}
        closeKey="KeyP"
        covered={covered}
        onResume={onResume}
        onMenu={() => {}}
        onSettings={() => setCovered(true)}
        efficient={settings.efficient}
        controls={controls}
      />
      {covered ? (
        <SettingsScreen
          settings={settings}
          onChange={setSettings}
          onClose={() => setCovered(false)}
          duringRun={{
            pauseKey: 'KeyP',
            onPlayOn: () => {
              setCovered(false);
              controls.current?.resumeFromSettings();
            },
          }}
        />
      ) : null}
    </>
  );
}

/** Real pause/Info UI and a real paused World on one manually advanced stage clock. */
export async function showPauseFlow(pack: AssetPack, host: HTMLElement) {
  const world = new World([], [], 5),
    stage = new StageRuntime(world.mainEffects);
  world.pause();
  const renderer = await fixtureRenderer(pack, host);
  renderer.holdBehindScreens = true;
  await renderer.settle(world);
  const panel = document.createElement('div');
  panel.style.position = 'absolute';
  panel.style.inset = '0';
  host.appendChild(panel);
  const root = createRoot(panel),
    controls = document.createElement('div');
  controls.id = 'pause-flow-controls';
  let generation = 0;
  const report = () => {
    host.dataset.worldMode = world.mode;
    host.dataset.playerAge = String(world.player.age);
    host.dataset.artAge = String(world.player.artAge);
  };
  const show = () => {
    root.render(
      <StrictMode key={generation++}>
        <PauseFixture
          pack={pack}
          world={world}
          stage={stage}
          host={host}
          onResume={() => {
            world.resume();
            report();
            root.render(null);
          }}
        />
      </StrictMode>,
    );
  };
  const unsubscribe = stage.subscribe({
    step: () => world.step(emptyInput()),
    draw: () => {
      renderer.draw(world, DEFAULT_SETTINGS);
      report();
    },
  });
  for (const count of [1, 5, 20, 100]) {
    const button = document.createElement('button');
    button.textContent = `Advance${count} frames`;
    button.onclick = () => {
      for (let i = 0; i < count; i++) stage.advance(20);
    };
    controls.appendChild(button);
  }
  // A draw of the same state: what a comparison of two pictures is checked against.
  const redraw = document.createElement('button');
  redraw.textContent = 'Redraw';
  redraw.onclick = () => stage.advance(0);
  controls.appendChild(redraw);
  const reset = document.createElement('button');
  reset.textContent = 'Pause again';
  reset.onclick = () => {
    world.pause();
    show();
    report();
  };
  controls.appendChild(reset);
  // A slow, large burst: its artwork keeps advancing in paused steps too.
  const burst = document.createElement('button');
  burst.textContent = 'Add burst';
  burst.onclick = () => world.addEffect({ x: -150, y: -110 }, 'burst', 90, 0xffffff, 600);
  controls.appendChild(burst);
  host.before(controls);
  renderer.draw(world, DEFAULT_SETTINGS);
  report();
  show();
  return () => {
    root.unmount();
    unsubscribe();
    renderer.destroy();
    panel.remove();
    controls.remove();
  };
}
