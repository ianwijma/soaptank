import { importAvatarFixture } from './avatar-attachments';
import { captureCanvas } from './pixi-capture';
import { Rectangle, type Container } from 'pixi.js';
import type { AssetPack } from '../../src/game/assets/asset-pack';
import { DEFAULT_SETTINGS } from '../../src/game/core/constants';
import type { FxEndCause, FxRecord, Projectile } from '../../src/game/core/types';
import { isHeavyShot } from '../../src/game/core/heavy-shot';
import { STARTER } from '../../src/game/data/catalog';
import { HEAVY_WOBBLE, heavyWobble, shotRadius } from '../../src/game/render/dewdrop-shots';
import { HIT_BURST, burstLook } from '../../src/game/render/fx/heavy-burst';
import { GameRenderer } from '../../src/game/render/pixi-renderer';
import { pinRenderTime } from '../../src/game/render/render-clock';
import { createProjectile } from '../../src/game/simulation/create-projectile';
import { createTank } from '../../src/game/simulation/tank';
import { World } from '../../src/game/simulation/world';

const WIDTH = 1280;
/** The grid is three rows of 360 px: the 2002 shot (about 80 units across) fits its cell whole. */
const GRID_HEIGHT = 1080;
const ENDINGS_HEIGHT = 800;
/** `?view=shot` is four wide, tall-enough rows: the whole trail fits beside a big shot. */
const SHOT_HEIGHT = 960;
/** Field units across one cell: the flight cells show the big 3008 shot whole, the endings are magnified. */
const FLIGHT_VIEW_W = 170;
const ENDING_VIEW_W = 80;
/** The zoomed views (`?view=shot` and `?view=endings`): units across a cell, and the label size (px). */
const SHOT_VIEW_W = 200;
/**
 * The drawn drop reaches this many times `shotRadius` at its outer edge (its dark rim included),
 * measured from the picture: the reference circle of `?view=shot` uses it, so it is the unwobbled
 * outline as drawn.
 */
const DROP_EDGE = 1.088;
const ZOOM_ENDING_VIEW_W = 50;
const ZOOM_FONT = 24;

/** `?view=` of the page: the full grid (default), the 2002 shot alone, or the endings by age. */
type View = 'grid' | 'shot' | 'endings';
/** `?ages=0.25,0.5`: shares of the burst's life, one row each (only for `?view=endings`). */
function parseAges(raw: string | null): number[] {
  const ages = (raw ?? '')
    .split(',')
    .map((part) => Number(part))
    .filter((age) => Number.isFinite(age) && age >= 0 && age <= 1);
  return ages.length > 0 ? ages : [0.3, 0.6];
}

/**
 * Frames of flight drawn before a capture, so the trail has its history. The heavy trail holds 10
 * points 0.8 radii apart and hides the two nearest the shot; at 4 px a frame a point is recorded
 * every 3 frames, so 38 frames (38 mod 3 = 2) leave the newest point 8 px behind the shot and show
 * all 9 droplets.
 */
const FLIGHT_FRAMES = 38;
/** Pixels per frame, and ms per frame of the pinned clock. */
const SPEED = 4;
const FRAME_MS = 16;
/** Where the shots are at the capture, and the four frozen times of the wobble (ms). */
const FLIGHT_X = 25;
const FLIGHT_TIMES = [0, 120, 240, 360];
/** A squash as a label: two decimals, a sign, no "-0.00". */
const signed = (k: number) => {
  const r = Math.round(k * 100) / 100 + 0;
  return `${r > 0 ? '+' : ''}${r.toFixed(2)}`;
};
/** `?view=shot`: a quarter of the wobble period apart (420 / 4 ms), so k is 0, +, 0, -. */
const SHOT_TIMES = [0, 105, 210, 315];
/** Radians of wobble phase per shot id (the constant of `heavyWobble`). */
const WOBBLE_PHASE_PER_ID = 2.399963;
/** The clock of the first flight capture; each ending gets a later, far apart one. */
const FLIGHT_BASE_MS = 5000;
const ENDING_BASE_MS = 100000;
const ENDING_GAP_MS = 10000;

/** What a heavy shot looks like: weapon 2002 (player) and weapon 3008 (enemy, a pierce shot). */
const PLAYER_SHOT: Partial<Projectile> = {
  symbol: 1721,
  artScale: 2.5,
  radius: 5,
  y: -45,
  partType: 2002,
};
// The pierce shot is heavy (it bursts when it ends) but, by decision 164, stays a stretched
// ellipse in flight, with the normal trail of a shot.
const ENEMY_SHOT: Partial<Projectile> = {
  symbol: 1794,
  kind: 'pierce',
  artScale: 1,
  radius: 8,
  enemy: true,
  y: 40,
  partType: 3008,
};

/**
 * Big shots that are not heavy, as the game makes them: a built turret with its tether to the
 * owner, the apocalypse, a cluster shell and a singularity orb. They keep their drawing from
 * before step 9 and emit no burst. The bottom row of the proof.
 */
const NOT_HEAVY: { label: string; shot: Partial<Projectile> }[] = [
  {
    label: 'Not heavy · turret · radius 8',
    shot: {
      kind: 'turret',
      symbol: 2444,
      radius: 8,
      enemy: true,
      build: 4,
      artFrame: 4,
      health: 10,
      stopped: true,
      x: 45,
    },
  },
  {
    label: 'Not heavy · apocalypse 3017',
    shot: { kind: 'apocalypse', symbol: 2058, radius: 12, speed: 3, artFrame: 1, partType: 3017 },
  },
  {
    label: 'Not heavy · cluster 3018',
    shot: { kind: 'cluster', symbol: 1811, artScale: 3, radius: 6, partType: 3018 },
  },
  {
    label: 'Not heavy · singularity 3020',
    shot: { kind: 'singularity', symbol: 1794, artScale: 1.5, radius: 6, partType: 3020 },
  },
];
const NOT_HEAVY_MS = 200000;

type Ending = { label: string; cause: FxEndCause; age: number; size: number };
const ENDINGS: Ending[] = [
  { label: 'Ending · hit · age 0.3', cause: 'hit', age: 0.3, size: 5 },
  { label: 'Ending · neutralised · age 0.3', cause: 'neutralised', age: 0.3, size: 5 },
  { label: 'Ending · leaves · age 0.3', cause: 'leave', age: 0.3, size: 5 },
  { label: 'Ending · hit · age 0.6 · size 8', cause: 'hit', age: 0.6, size: 8 },
];

/**
 * The heavy shot in the Dewdrop look (art plan step 9): one big wobbling drop with a trail of
 * shrinking droplets, and the three endings. The render clock is pinned, so a capture is the same
 * every run. Top row "flight": a player shot (2002) and an enemy shot (3008) moving right, at four
 * frozen times, so the wobble and the trail read in a still (the trail history is made by drawing
 * frames with pinned times first). Bottom row "endings": a burst record of each cause injected
 * straight into the renderer's FX path (no sim timing), frozen at a share of its life: a hit is a
 * full burst, a neutralised shot a small fizzle, a shot that leaves draws nothing. Honours
 * `?look=` and `?light=`. Bottom row "not heavy": a real-size turret, an apocalypse, a cluster shell
 * and a singularity orb, which look as they did before step 9. The returned data names each cell
 * and what is in it.
 *
 * `?view=shot` shows only the player's 2002 shot, zoomed, in four rows (the four frozen times, a
 * longer flight so the whole trail shows), each with a thin circle of the shot's outer edge as
 * drawn without the wobble on it, so the squash and stretch read. `?view=endings` shows the three
 * endings as columns and `?ages=0.25,0.5` (shares of the burst's life) as rows, at `?size=` (default 5) shot radii.
 */
export async function showHeavyShotProof(pack: AssetPack, host: HTMLElement) {
  const params = new URLSearchParams(location.search),
    view: View =
      params.get('view') === 'shot' || params.get('view') === 'endings'
        ? (params.get('view') as View)
        : 'grid',
    ages = parseAges(params.get('ages')),
    zoomSize = Number(params.get('size')) > 0 ? Number(params.get('size')) : 5,
    HEIGHT = view === 'shot' ? SHOT_HEIGHT : view === 'endings' ? ENDINGS_HEIGHT : GRID_HEIGHT,
    COLUMNS = view === 'shot' ? 1 : view === 'endings' ? 3 : 4,
    ROWS = view === 'shot' ? 4 : view === 'endings' ? ages.length : 3,
    CELL_W = WIDTH / COLUMNS,
    CELL_H = HEIGHT / ROWS,
    FONT = view === 'grid' ? 20 : ZOOM_FONT;
  const world = new World([], [], 49),
    renderer = new GameRenderer(pack);
  world.field.tutorial = 0;
  world.fieldDisplays.selectTutorial(world.field, 0);
  world.player = createTank(
    world.nextId(),
    { ...STARTER, parts: [{ ...STARTER.parts[0], type: 1003, radius: 22.5, x: 0, y: 0 }] },
    'player',
    0,
    0,
  );
  importAvatarFixture(world);
  world.fxEnabled = true;
  const make = (options: Partial<Projectile>, uid = world.nextId()) =>
    createProjectile(uid, {
      owner: world.player.uid,
      enemy: false,
      kind: 'shell',
      symbol: 1721,
      x: 0,
      y: 0,
      angle: 0,
      speed: SPEED,
      damage: 1,
      ...options,
    });
  host.style.cssText = `position:fixed;left:0;top:0;z-index:10;margin:0;width:${WIDTH}px;height:${HEIGHT}px`;
  await renderer.init(host, DEFAULT_SETTINGS);
  const canvas = document.createElement('canvas');
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  canvas.style.cssText = `position:absolute;left:0;top:0;width:${WIDTH}px;height:${HEIGHT}px`;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#0b1620';
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
  const fxLayer = renderer.root.children[renderer.root.children.length - 1] as Container;
  // Each cell is a crop of the stage: the renderer's own water with the shots (and the FX layer)
  // on it, at the world light of the page.
  const paint = (
    label: string,
    index: number,
    viewW: number,
    centre = { x: 0, y: 0 },
    ring?: { x: number; y: number; radius: number },
  ) => {
    const viewH = (viewW * CELL_H) / CELL_W;
    for (const child of renderer.root.children)
      child.visible = child === renderer.projectiles || child === fxLayer;
    renderer.mapArt.visible = renderer.screenEffects.visible = renderer.overlay.visible = false;
    const from = renderer.projectiles.toGlobal({
        x: centre.x - viewW / 2,
        y: centre.y - viewH / 2,
      }),
      to = renderer.projectiles.toGlobal({ x: centre.x + viewW / 2, y: centre.y + viewH / 2 });
    const picture = captureCanvas(renderer.app.renderer, {
      target: renderer.app.stage,
      frame: new Rectangle(from.x, from.y, to.x - from.x, to.y - from.y),
      resolution: 4,
    }) as HTMLCanvasElement;
    const x = (index % COLUMNS) * CELL_W,
      y = Math.floor(index / COLUMNS) * CELL_H;
    ctx.drawImage(picture, x, y, CELL_W - 1, CELL_H - 1);
    if (ring) {
      // A thin circle of the shot's true radius, found through the stage: the same on both looks.
      const at = renderer.projectiles.toGlobal({ x: ring.x, y: ring.y }),
        scale = (CELL_W - 1) / (to.x - from.x);
      ctx.beginPath();
      ctx.arc(
        x + (at.x - from.x) * scale,
        y + (at.y - from.y) * scale,
        ring.radius * (viewW > 0 ? (CELL_W - 1) / viewW : 1),
        0,
        Math.PI * 2,
      );
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#ffe14a';
      ctx.stroke();
    }
    // White with a dark edge: it reads on the light water and on the dark.
    ctx.font = `${FONT}px Arial`;
    ctx.lineWidth = 3;
    ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgba(4,20,36,0.8)';
    ctx.strokeText(label, x + 6, y + FONT + 2);
    ctx.fillStyle = '#f2fbff';
    ctx.fillText(label, x + 6, y + FONT + 2);
  };
  const flight: { label: string; timeMs: number; shots: number; uid: number; k: number }[] = [],
    endings: { label: string; cause: FxEndCause; age: number; drawn: boolean }[] = [],
    notHeavy: { label: string; heavy: boolean }[] = [];
  try {
    // Row one: the same flight at four frozen times.
    // `?view=shot`: ONE shot (one id, so one wobble phase) at four times a quarter period apart,
    // starting where the wobble crosses zero: k goes 0, +amplitude, 0, -amplitude.
    const shotUid = world.nextId(),
      zeroMs =
        (((((-shotUid * WOBBLE_PHASE_PER_ID) / (2 * Math.PI) -
          FLIGHT_BASE_MS / HEAVY_WOBBLE.periodMs) %
          1) +
          1) %
          1) *
        HEAVY_WOBBLE.periodMs;
    for (const [index, offset] of (view === 'endings'
      ? []
      : view === 'shot'
        ? SHOT_TIMES
        : FLIGHT_TIMES
    ).entries()) {
      const end =
        view === 'shot' ? FLIGHT_BASE_MS + zeroMs + offset : FLIGHT_BASE_MS + index * 1000 + offset;
      if (view === 'shot') {
        // An empty frame, so the trail of the last capture is dropped as stale.
        world.bullets = [];
        pinRenderTime(end - (FLIGHT_FRAMES + 1) * FRAME_MS);
        renderer.draw(world, DEFAULT_SETTINGS);
      }
      world.bullets =
        view === 'shot' ? [make(PLAYER_SHOT, shotUid)] : [make(PLAYER_SHOT), make(ENEMY_SHOT)];
      for (const b of world.bullets) world.projectileTimelines.initialize(b);
      for (let step = 0; step <= FLIGHT_FRAMES; step++) {
        for (const b of world.bullets) b.x = FLIGHT_X - SPEED * (FLIGHT_FRAMES - step);
        pinRenderTime(end - (FLIGHT_FRAMES - step) * FRAME_MS);
        renderer.draw(world, DEFAULT_SETTINGS);
      }
      if (view === 'shot')
        paint(
          `+${offset} ms · k ${signed(heavyWobble(shotUid, end))}`,
          index,
          SHOT_VIEW_W,
          { x: FLIGHT_X - 50, y: PLAYER_SHOT.y! },
          { x: FLIGHT_X, y: PLAYER_SHOT.y!, radius: shotRadius(world.bullets[0]!) * DROP_EDGE },
        );
      else paint(`Flight · +${offset} ms`, index, FLIGHT_VIEW_W);
      flight.push({
        label: `+${offset} ms`,
        timeMs: end,
        shots: world.bullets.length,
        uid: world.bullets[0]!.uid,
        k: heavyWobble(world.bullets[0]!.uid, end),
      });
    }
    // Row two: the three endings, each a burst record put in the FX path by hand.
    world.bullets = [];
    const shown: Ending[] =
      view === 'endings'
        ? ages.flatMap((age) =>
            (
              [
                ['hit', 'hit'],
                ['neutralised', 'neutralised'],
                ['leave', 'leaves the field'],
              ] as const
            ).map(([cause, name]) => ({
              label: `${name} · age ${age}`,
              cause,
              age,
              size: zoomSize,
            })),
          )
        : view === 'shot'
          ? []
          : ENDINGS;
    for (const [index, ending] of shown.entries()) {
      const born = ENDING_BASE_MS + index * ENDING_GAP_MS,
        look = burstLook(ending.cause) ?? HIT_BURST,
        record: FxRecord = {
          kind: 'burst',
          x: 0,
          y: 0,
          field: `${world.field.col},${world.field.row}`,
          tankId: world.player.uid,
          part: null,
          angle: 0,
          size: ending.size,
          cause: ending.cause,
        };
      // The first draw takes the record in at its birth; the second is the frame asked for.
      world.emitFx(() => record);
      pinRenderTime(born);
      renderer.draw(world, DEFAULT_SETTINGS);
      pinRenderTime(born + ending.age * look.ms);
      renderer.draw(world, DEFAULT_SETTINGS);
      paint(
        ending.label,
        view === 'endings' ? index : COLUMNS + index,
        view === 'endings' ? ZOOM_ENDING_VIEW_W : ENDING_VIEW_W,
      );
      endings.push({
        label: ending.label,
        cause: ending.cause,
        age: ending.age,
        drawn: burstLook(ending.cause) !== null,
      });
    }
    // Row three: big shots that are not heavy, one per cell, still, as before step 9.
    for (const [index, cell] of (view === 'grid' ? NOT_HEAVY : []).entries()) {
      world.bullets = [make(cell.shot)];
      for (const b of world.bullets) world.projectileTimelines.initialize(b);
      pinRenderTime(NOT_HEAVY_MS + index * 1000);
      renderer.draw(world, DEFAULT_SETTINGS);
      paint(cell.label, 2 * COLUMNS + index, FLIGHT_VIEW_W);
      notHeavy.push({ label: cell.label, heavy: isHeavyShot(world.bullets[0]!) });
    }
    return { flight, endings, notHeavy };
  } finally {
    pinRenderTime(null);
    renderer.destroy();
    host.replaceChildren(canvas);
  }
}
