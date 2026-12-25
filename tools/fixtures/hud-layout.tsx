import { createRoot, type Root } from 'react-dom/client';
import { flushSync } from 'react-dom';
import type { Container } from 'pixi.js';
import { GameHud } from '../../src/components/game-hud';
import { SecondaryHelpPanel } from '../../src/components/game-panels';
import { TankInfoPanel } from '../../src/components/tank-info-panel';
import { Dialog } from '../../src/components/ui';
import type { AssetPack } from '../../src/game/assets/asset-pack';
import { DEFAULT_SETTINGS } from '../../src/game/core/constants';
import { HUD, LIFE_REST_Y, firePanelHeight } from '../../src/game/core/hud';
import { hudLayout, type HudLayoutKind, type Rect } from '../../src/game/core/hud-layout';
import { windowView } from '../../src/game/core/view-geometry';
import { STARTER } from '../../src/game/data/catalog';
import type { GameRenderer } from '../../src/game/render/pixi-renderer';
import { createTank } from '../../src/game/simulation/tank';
import { World } from '../../src/game/simulation/world';
import { importAvatarFixture } from './avatar-attachments';
import { fixtureRenderer } from './fixture-renderer';

export interface HudShow {
  width: number;
  height: number;
  kind: HudLayoutKind;
  /** hud.ts's slide progress of each panel: 0 resting, 1 hidden. */
  barsProgress?: number;
  weaponsProgress?: number;
  /** false: the run has not fired yet. */
  revealed?: boolean;
  /** Leave the renderer and the overlays on their own default layout. */
  defaultLayout?: boolean;
  screen?: 'help' | 'info' | 'dialog';
  /** The tank's name, in place of the fixture design's. */
  name?: string;
}

/** One primary row and a secondary weapon, so the weapon panel's art fills its layout rectangle. */
const DESIGN = {
  ...STARTER,
  name: 'Hud Layout Tank',
  parts: [STARTER.parts[0], STARTER.parts[1], { ...STARTER.parts[1], type: 3015, key: 'rockets' }],
};

function stagedWorld(shown: HudShow) {
  const world = new World([], [], 1);
  const design = shown.name ? { ...DESIGN, name: shown.name } : DESIGN;
  world.player = createTank(world.nextId(), design, 'player', 0, 0, 50, 1);
  importAvatarFixture(world);
  world.field.tutorial = 0;
  world.fieldDisplays.selectTutorial(world.field, 0);
  world.player.life = Math.round(world.player.maxLife * 0.7);
  world.progression.level = 1;
  world.editSlider.trigger(1, world.mapMode);
  for (let i = 0; i < 200; i++) world.editSlider.advance();
  const height = firePanelHeight(world.player);
  world.hud.lifeY = LIFE_REST_Y + 100 * (shown.barsProgress ?? 0);
  if (shown.revealed === false) world.hud.fireY = HUD.fire.y - 100;
  else {
    world.hud.revealFire();
    world.hud.fireY = HUD.fire.y - (100 + height) * (shown.weaponsProgress ?? 0);
  }
  return world;
}

/** The bounding rectangle of everything painted on a transparent canvas. */
function painted(data: Uint8ClampedArray, width: number): Rect | null {
  let left = width,
    top = Infinity,
    right = -1,
    bottom = -1;
  for (let i = 3; i < data.length; i += 4) {
    if (!data[i]) continue;
    const x = (i >> 2) % width,
      y = Math.floor((i >> 2) / width);
    left = Math.min(left, x);
    right = Math.max(right, x);
    top = Math.min(top, y);
    bottom = Math.max(bottom, y);
  }
  return right < 0 ? null : { x: left, y: top, width: right - left + 1, height: bottom - top + 1 };
}

const plain = ({ x, y, width, height }: Rect): Rect => ({ x, y, width, height });

/**
 * The real renderer's HUD under the real DOM overlays, for a view of any size and layout kind. The
 * game itself only shows the 550x450 desktop view, so the canvas is resized here after `init`.
 * Driven from `window.hudLayoutFixture`.
 */
export function showHudLayoutFixture(pack: AssetPack, host: HTMLElement) {
  let renderer: GameRenderer | undefined,
    root: Root | undefined,
    container: HTMLElement | undefined;
  const calls = { pause: 0, map: 0, edit: 0, helpClosed: 0, infoClosed: 0 };
  let world: World;

  const clear = () => {
    root?.unmount();
    renderer?.destroy();
    container?.remove();
    root = renderer = container = undefined;
  };

  async function show(shown: HudShow) {
    clear();
    const { width, height, kind } = shown;
    for (const key of Object.keys(calls) as (keyof typeof calls)[]) calls[key] = 0;
    world = stagedWorld(shown);
    const view = windowView({ width, height, drawSize: 1 });
    const layout = hudLayout(view, kind, firePanelHeight(world.player));
    const given = shown.defaultLayout ? undefined : layout;

    container = document.createElement('div');
    container.id = 'hud-layout-view';
    container.style.cssText = `position:fixed;left:0;top:0;z-index:100;width:${width}px;height:${height}px;background:#0b3c5a;overflow:hidden`;
    const canvasHost = document.createElement('div'),
      overlays = document.createElement('div'),
      style = document.createElement('style');
    canvasHost.style.cssText = 'position:absolute;inset:0';
    // Dialogs cover the visible area; the game's own are still the size of today's.
    style.textContent = `#hud-layout-view .stage-dialog{width:${width}px;height:${height}px}`;
    container.append(style, canvasHost, overlays);
    host.append(container);

    const photoreal = await fixtureRenderer(pack, canvasHost, DEFAULT_SETTINGS, true);
    renderer = photoreal;
    if (given) renderer.setHudLayout(given);
    await photoreal.settle(world);
    const app = renderer.app;
    app.renderer.resize(width, height, 1);
    app.canvas.style.width = `${width}px`;
    app.canvas.style.height = `${height}px`;

    const copy = document.createElement('canvas');
    copy.width = width;
    copy.height = height;
    const ctx = copy.getContext('2d', { willReadFrequently: true })!;
    const read = () => {
      app.render();
      ctx.clearRect(0, 0, width, height);
      ctx.drawImage(app.canvas, 0, 0);
      return ctx.getImageData(0, 0, width, height).data;
    };

    // The HUD alone, then one group at a time. The photoreal ground is opaque, so every layer of
    // the stage but the HUD's is hidden.
    const behind = app.stage.children.filter((child) => child !== renderer!.mapArt);
    const shownBehind = behind.map((child) => child.visible);
    for (const child of behind) child.visible = false;
    let hash = 2166136261;
    for (const byte of read()) hash = Math.imul(hash ^ byte, 16777619);
    const [minimap, bars, slider] = renderer.mapArt.children as Container[];
    // By label: the glass layers are children of the HUD root too, sorted under the bars.
    const life = bars.getChildByLabel('life-bar') as Container;
    const fire = bars.getChildByLabel('fire-bar') as Container;
    // A panel is its bar and the glass under it: the life glass, then the weapons'.
    const [lifeGlass, fireGlass] = bars.children.filter((child) => child.zIndex === -1);
    const groups = {
      minimap: [minimap!],
      life: [life, lifeGlass!],
      fire: [fire, fireGlass!],
      slider: [slider!],
    };
    const nodes = Object.values(groups).flat();
    const alone = (name: keyof typeof groups) => {
      const before = nodes.map((node) => node.visible);
      for (const node of nodes) node.visible &&= groups[name].includes(node);
      const rect = painted(read(), width);
      nodes.forEach((node, i) => (node.visible = before[i]!));
      return rect;
    };
    const drawn = {
      minimap: alone('minimap'),
      bars: alone('life'),
      weapons: alone('fire'),
      editSlider: alone('slider'),
    };
    const [, name, count] = life.children;
    const text = {
      name: plain(name!.getBounds()),
      count: plain(count!.getBounds()),
    };
    // Leave the whole picture up: the field behind the HUD, centred in this view.
    behind.forEach((child, i) => (child.visible = shownBehind[i]!));
    renderer.root.position.set(view.visible.cx, view.visible.cy);
    app.render();

    root = createRoot(overlays);
    flushSync(() =>
      root!.render(
        <>
          <GameHud
            world={world}
            layout={given}
            onPause={() => calls.pause++}
            onMap={() => calls.map++}
            onEdit={() => calls.edit++}
          />
          {shown.screen === 'help' ? (
            <SecondaryHelpPanel layout={given} onClose={() => calls.helpClosed++} />
          ) : null}
          {shown.screen === 'dialog' ? (
            <Dialog title="Share your tank" onClose={() => calls.helpClosed++}>
              <p>Copy this code to send your tank to a friend.</p>
              <div className="dialog-actions">
                <button className="text-button">Back</button>
                <button className="game-button">Copy</button>
              </div>
            </Dialog>
          ) : null}
          {shown.screen === 'info' ? (
            <TankInfoPanel
              layout={given}
              pack={pack}
              poses={world.poses}
              tank={world.player}
              onClose={() => calls.infoClosed++}
            />
          ) : null}
        </>,
      ),
    );
    return { layout, drawn, text, hash: hash >>> 0 };
  }

  Object.assign(window, {
    hudLayoutFixture: {
      show,
      state: () => ({ ...calls, mapHovered: world.mapHovered }),
    },
  });
  return () => {
    clear();
    Reflect.deleteProperty(window, 'hudLayoutFixture');
  };
}
