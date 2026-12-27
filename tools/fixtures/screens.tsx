import { createRoot } from 'react-dom/client';
import { useLayoutEffect, useState } from 'react';
import { WinPanel } from '../../src/components/win-panel';
import { GameViewport } from '../../src/components/game-viewport';
import { MainStage } from '../../src/components/main-stage';
import type { AssetPack } from '../../src/game/assets/asset-pack';
import { DEFAULT_SETTINGS } from '../../src/game/core/constants';
import { STARTER } from '../../src/game/data/catalog';
import { FieldVisit } from '../../src/game/core/field-visit';
import { StageRuntime } from '../../src/game/services/stage-runtime';
import { WinScreen } from '../../src/game/services/win-screen';
import { World } from '../../src/game/simulation/world';

/** Production viewport/Main paint and win service, with a manually delivered shared clock.
 * The boss-completion setup is a controlled fixture, not an ordinary earned playthrough.
 */
export function showWinScreen(
  pack: AssetPack,
  host: HTMLElement,
  onAction: (action: string) => void,
  controlled = true,
) {
  const stage = new StageRuntime();
  const advance = stage.advance.bind(stage);
  // Exact cohorts for lifecycle galleries; the accelerated pilot uses a live stage.
  // A run's start finishes on a draw of the stage, so until then the loop draws, with no time: no
  // step runs and no age moves.
  if (controlled)
    stage.advance = (_milliseconds, draw) => {
      if (!ready) advance(0, draw);
    };
  const root = createRoot(host);
  let world: World | null = null,
    previousWorld: World | null = null;
  let win: WinScreen | null = null;
  let refresh = () => {};
  let ready = false,
    generation = 0;
  const controls = document.createElement('div');
  controls.id = 'win-flow-controls';
  const settings = { ...DEFAULT_SETTINGS, soundVolume: 0, musicVolume: 0, shake: false };
  const report = () => {
    host.dataset.sameWorld = String(world === previousWorld);
    host.dataset.worldMode = world?.mode ?? 'menu';
    host.dataset.playerAge = String(world?.player.age ?? -1);
    host.dataset.artAge = String(world?.player.artAge ?? -1);
    host.dataset.hitTimer = String(world?.hitSoundTimer ?? -1);
    host.dataset.bossDefeated = String(world?.bossDefeated ?? false);
    host.dataset.backgroundAges = JSON.stringify(stage.background.layers.map((layer) => layer.age));
    host.dataset.ready = String(ready);
  };
  const fresh = () => {
    win?.dispose();
    win = null;
    previousWorld = world ?? previousWorld;
    const target = new World([], [STARTER, STARTER], 18 + generation++, stage.effects);
    target.fieldVisit = new FieldVisit();
    target.field.boss = true;
    target.field.cleared = false;
    target.player.status.jam = 20;
    target.dropBubbles({ x: 160, y: 160 }, 5);
    target.onWinScreenOpen = () => {
      host.dataset.birth = JSON.stringify({
        cleared: target.field.cleared,
        completed: target.fieldVisit.completed,
        editEnabled: target.editSlider.enabled,
        forced: target.runtimeFor(target.field).pickups.some((p) => p.forced),
        playerAge: target.player.age,
      });
      const service = new WinScreen(stage, (action) => {
        host.dataset.disposedAge = String(service.motion.age);
        win = null;
        previousWorld = target;
        if (action === 'continue') target.continueAfterWin();
        else {
          world = null; // Production shell deactivates/removes World on Menu.
          ready = false;
          stage.background.resume();
        }
        onAction(action);
        report();
        refresh();
      });
      win = service;
      refresh();
    };
    world = target;
    ready = false;
    report();
    refresh();
  };
  const button = (label: string, action: () => void) => {
    const element = document.createElement('button');
    element.textContent = label;
    element.onclick = action;
    controls.appendChild(element);
  };
  button('Complete boss field', () => {
    if (!ready || !world || win) return;
    // Queue an unpainted Main flash. Setup's refresh must paint it ABOVE the shade.
    stage.effects.flash(0xff0000);
    world.hitSoundTimer = 10;
    advance(20);
    report();
  });
  for (const count of [1, 5, 20])
    button(`Win advance ${count}`, () => {
      for (let remaining = count; remaining > 0; remaining -= 5)
        advance(Math.min(5, remaining) * 20); // Shared catch-up cohorts.
      report();
    });
  // A slow, large burst: its artwork keeps advancing while the win panel is open.
  button('Win add burst', () => world?.addEffect({ x: -150, y: -110 }, 'burst', 90, 0xffffff, 600));
  button('Win save stopped return', () => {
    if (world) world['flow'].saved = 'stopped';
  });
  // A draw of the same state: what a comparison of two pictures is checked against.
  button('Win redraw', () => advance(0));
  button('Win new game', fresh);
  host.before(controls);
  function Fixture() {
    const [, revision] = useState(0),
      [winShown, setWinShown] = useState(false);
    refresh = () => revision((value) => value + 1);
    useLayoutEffect(
      () => () => {
        refresh = () => {};
      },
      [],
    );
    return (
      <MainStage runtime={stage}>
        {world ? (
          <GameViewport
            key={generation}
            world={world}
            pack={pack}
            settings={settings}
            audio={null}
            stage={stage}
            // As the shell has it.
            hideCaptions={winShown}
            hideHud={winShown ? 'all' : 'none'}
            hideAvatar={winShown}
            onChange={() => {
              report();
              refresh();
            }}
            onReady={() => {
              ready = true;
              report();
            }}
          />
        ) : null}
        {win && world ? (
          <WinPanel
            screen={win}
            tank={world.player}
            pack={pack}
            poses={world.poses}
            efficient={false}
            onShown={setWinShown}
          />
        ) : null}
      </MainStage>
    );
  }
  fresh();
  root.render(<Fixture />);
  return () => {
    win?.dispose();
    root.unmount();
    controls.remove();
  };
}
