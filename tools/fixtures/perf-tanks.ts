import { Application } from 'pixi.js';
import type { AssetPack } from '../../src/game/assets/asset-pack';
import type { Tank } from '../../src/game/core/types';
import { ArtTextures } from '../../src/game/render/art-textures';
import { previewScale } from '../../src/game/render/tank-shapes';
import type { TankView } from '../../src/game/render/tank-view';
import { createTank } from '../../src/game/simulation/tank';
import { World } from '../../src/game/simulation/world';
import { builtInTanks, tankTier } from '../tank-design/lib/tank-load';
import { photorealTanks } from './photoreal-tanks';

const WIDTH = 1280;
const HEIGHT = 800;
const COLUMNS = 5;
const TIER = 8;
const COUNT = 10;

/** What `window.__perfTanks` offers the bench tool. */
export interface PerfTanksProbe {
  /** Starts recording; the frames before this call are the warm up. */
  start(): void;
  /** Stops recording and returns what was recorded since `start`. */
  stop(): { intervals: number[]; work: number[] };
  /** How many film bubbles and part pictures are on screen now. */
  info(): { bubbles: number; rasters: number };
  /** Stops the free running loop, so `step` is deterministic. */
  freeze(): void;
  /** Runs `count` frames by hand (needs `freeze`). */
  step(count: number): void;
  /** Runs `count` frames by hand (needs `freeze`) and returns the CPU ms per frame. */
  timeSteps(count: number): number;
}

/**
 * The ten tier 8 built-in tanks (players first, the rest as enemies), live: the art clocks tick and
 * every tank turns slowly, each frame, on a free running requestAnimationFrame loop at 1x pixel
 * ratio. Each cell shows its tank at most at the game's normal zoom (1). The loop times the CPU
 * work of one frame (tank views update plus the Pixi render call) and the interval between frames,
 * and `window.__perfTanks` hands both to tools/bench-tanks.ts. With `?empty=1` there are no tanks
 * (the control). Fixture bundle only; the returned function stops the loop.
 */
export async function showPerfTanks(pack: AssetPack, host: HTMLElement): Promise<() => void> {
  const app = new Application(),
    textures = new ArtTextures(),
    world = new World([], [], 31);
  await app.init({
    width: WIDTH,
    height: HEIGHT,
    resolution: 1,
    background: 0x0b3c5a,
    autoStart: false,
    preference: 'webgl',
  });
  host.style.cssText = `position:fixed;left:0;top:0;z-index:10;margin:0;width:${WIDTH}px;height:${HEIGHT}px`;
  host.replaceChildren(app.canvas);
  const empty = new URLSearchParams(location.search).has('empty');
  const designs = builtInTanks()
    .filter((t) => tankTier(t.design) === TIER)
    .slice(0, COUNT);
  if (designs.length !== COUNT)
    throw new Error(`Expected ${COUNT} tier ${TIER} tanks, found ${designs.length}`);
  const cellW = WIDTH / COLUMNS,
    cellH = HEIGHT / Math.ceil(COUNT / COLUMNS);
  const rig = await photorealTanks(app, pack, textures);
  const shown: [TankView, Tank][] = [];
  for (const [i, { group, design }] of (empty ? [] : designs).entries()) {
    const tank = createTank(
      world.nextId(),
      design,
      group === 'players' ? 'player' : 'enemy',
      0,
      0,
      undefined,
      undefined,
      world,
    );
    const view = rig.view(tank.design, world.poses);
    view.container.position.set(
      (i % COLUMNS) * cellW + cellW / 2,
      Math.floor(i / COLUMNS) * cellH + cellH / 2,
    );
    view.container.scale.set(Math.min(1, previewScale(design, Math.min(cellW, cellH))));
    shown.push([view, tank]);
  }
  await rig.ready(...shown.map(([view]) => view.design));
  let intervals: number[] = [],
    work: number[] = [],
    recording = false,
    last = 0,
    frame = 0,
    handle = 0,
    bubbles = 0,
    stopped = false;
  let frozen = false;
  /** One game frame: the world's art clocks move on, every tank turns a little, every view follows. */
  const advance = () => {
    frame++;
    world.actorArtwork.enterFrame();
    world.actorArtwork.advanceArtwork();
    for (const [i, [, tank]] of shown.entries()) tank.rotation = (frame * 0.6 + i * 36) % 360;
    bubbles = rig.drawBare(...shown).bubbles;
  };
  const tick = (now: number) => {
    if (stopped) return;
    if (frozen) {
      handle = requestAnimationFrame(tick);
      return;
    }
    const begin = performance.now();
    advance();
    if (recording && last > 0) {
      intervals.push(now - last);
      work.push(performance.now() - begin);
    }
    last = now;
    handle = requestAnimationFrame(tick);
  };
  handle = requestAnimationFrame(tick);
  (window as unknown as { __perfTanks: PerfTanksProbe }).__perfTanks = {
    start() {
      intervals = [];
      work = [];
      recording = true;
    },
    stop() {
      recording = false;
      return { intervals, work };
    },
    freeze() {
      frozen = true;
    },
    step(count: number) {
      for (let i = 0; i < count; i++) advance();
    },
    timeSteps(count: number) {
      const begin = performance.now();
      for (let i = 0; i < count; i++) advance();
      return (performance.now() - begin) / count;
    },
    info() {
      return { bubbles, rasters: shown.reduce((n, [view]) => n + view.sprites().length, 0) };
    },
  };
  return () => {
    stopped = true;
    cancelAnimationFrame(handle);
    for (const [view] of shown) view.destroy();
    rig.destroy();
    app.destroy({ removeView: false }, { children: true });
    textures.destroy();
  };
}
