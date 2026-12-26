import { StrictMode, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { MainMenu } from '../../src/components/main-menu';
import { SettingsScreen } from '../../src/components/settings-screen';
import { MainMenuMotion } from '../../src/game/core/main-menu';
import { DEFAULT_SETTINGS } from '../../src/game/core/constants';
import type { Settings } from '../../src/game/core/types';
import { NO_FIELD_LIGHT } from '../../src/game/core/world-light';
import { StageRuntime } from '../../src/game/services/stage-runtime';
import { MainBackground } from '../../src/components/main-background';
import {
  MainBackground as BackgroundModel,
  type BackgroundParticle,
} from '../../src/game/core/main-background';
import { MainBackgroundView } from '../../src/game/render/main-background-view';

function backgroundPaintProof() {
  const view = new MainBackgroundView(),
    state = new BackgroundModel(() => 0.5);
  // The water, as the menu behind it: the particles are proven over the picture in play.
  view.setLook(DEFAULT_SETTINGS.look, NO_FIELD_LIGHT);
  view.draw();
  const context = view.canvas.getContext('2d')!;
  const pixel = (x: number, y: number) => [...context.getImageData(x, y, 1, 1).data];
  const baseline = pixel(20, 20),
    edgeBaseline = pixel(0, 5);
  const particle = (x: number, y: number, alpha: number): BackgroundParticle => ({
    x,
    y,
    alpha,
    z: -0.5,
    vx: 0,
    vy: 0,
    dead: alpha === 0 || x < 0,
  });
  state.layers[0].painted = [particle(20, 20, 255), particle(20, 20, 0)];
  state.revision++;
  view.draw(state);
  const erased = pixel(20, 20);
  // setPixel32 truncates to signed integers and still paints the current dead particle.
  state.layers[0].painted = [particle(-0.9, 5.9, 255)];
  state.revision++;
  view.draw(state);
  const edge = pixel(0, 5);
  state.layers[0].painted = [particle(20, 20, 255)];
  state.layers[1].painted = [particle(20, 20, 255)];
  state.revision++;
  view.draw(state);
  return { baseline, erased, edgeBaseline, edge, twoLayers: pixel(20, 20) };
}

function MenuFixture({
  stage,
  motion,
  reportAction,
}: {
  stage: StageRuntime;
  motion: MainMenuMotion;
  reportAction: (name: string) => void;
}) {
  const overlayRoot = useRef<HTMLFieldSetElement>(null);
  const [overlay, setOverlay] = useState<'settings' | null>(null);
  const [settings, setSettings] = useState<Settings>({ ...DEFAULT_SETTINGS });
  const close = () => {
    if (motion.back()) setOverlay(null);
  };
  return (
    <>
      <MainBackground stage={stage} />
      <MainMenu
        stage={stage}
        motion={motion}
        covered={overlay !== null}
        // `?main=continue`: a saved run, so that New game stands under the main button.
        main={new URLSearchParams(location.search).get('main') === 'continue' ? 'continue' : 'play'}
        overlayRoot={overlayRoot}
        onAction={(name) => {
          reportAction(name);
          if (name === 'settings_btn' && motion.open()) setOverlay('settings');
        }}
      />
      <fieldset
        ref={overlayRoot}
        className="main-menu-overlay"
        disabled={motion.busy}
        data-menu-busy={String(motion.busy)}
      >
        {overlay === 'settings' ? (
          <SettingsScreen
            settings={settings}
            onChange={(next, control) => {
              if (control === 'efficiency') stage.background.efficient = next.efficient;
              setSettings(next);
            }}
            onClose={close}
            onAccount={() => {}}
          />
        ) : null}
      </fieldset>
    </>
  );
}

/** Production menu component and shared stage, with deterministic external frame controls. */
export function showMainMenuFlow(host: HTMLElement) {
  host.dataset.backgroundPaintProof = JSON.stringify(backgroundPaintProof());
  const stage = new StageRuntime(),
    motion = new MainMenuMotion();
  const root = createRoot(host),
    controls = document.createElement('div');
  host.dataset.menuActionCount = '0';
  const reportAction = (name: string) => {
    host.dataset.menuAction = name;
    host.dataset.menuActionCount = String(Number(host.dataset.menuActionCount) + 1);
  };
  controls.id = 'main-menu-flow-controls';
  for (const count of [1, 5, 20, 95, 100]) {
    const button = document.createElement('button');
    button.textContent = `Menu advance ${count} frames`;
    button.onclick = () => {
      for (let i = 0; i < count; i++) stage.advance(20);
    };
    controls.appendChild(button);
  }
  host.before(controls);
  root.render(
    <StrictMode>
      <MenuFixture stage={stage} motion={motion} reportAction={reportAction} />
    </StrictMode>,
  );
  return () => {
    root.unmount();
    controls.remove();
  };
}
