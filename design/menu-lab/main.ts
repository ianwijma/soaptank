// The menu prototype: one reef (the game's own `ReefView`), a camera that flies between the screens,
// and screens that lie at a place in that reef. Throwaway code; nothing in the game imports it.
import { autoDetectRenderer, Container, Texture, type Sprite } from 'pixi.js';
import type { Field } from '../../src/game/core/types';
import { ArenaFilm } from '../../src/game/render/photoreal/arena-film';
import { ARENA_FILM_FILE, loadPicture } from '../../src/game/render/photoreal/assets';
import { loadReefSteps, ReefView } from '../../src/game/render/photoreal/reef';
import { Foam, FoamPainter, type Seat } from './foam';
import { Skins } from './skins';

// The game asks for `/photoreal/...`; the published page has the files beside it.
const realFetch = window.fetch.bind(window);
window.fetch = ((input: RequestInfo | URL, init?: RequestInit) =>
  realFetch(
    typeof input === 'string' ? input.replace(/^\/photoreal\//, 'photoreal/') : input,
    init,
  )) as typeof fetch;

const $ = <T extends HTMLElement>(q: string, root: ParentNode = document) =>
  root.querySelector<T>(q)!;
const all = <T extends HTMLElement>(q: string, root: ParentNode = document) => [
  ...root.querySelectorAll<T>(q),
];
const html = document.documentElement;
const query = new URLSearchParams(location.search);
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));

// ---------------------------------------------------------------- icons
const ICONS: Record<string, string> = {
  play: '<path d="M7 4.5v15a1.5 1.5 0 0 0 2.3 1.3l11.5-7.5a1.5 1.5 0 0 0 0-2.6L9.300 3.200A1.500 1.500 0 0 0 7 4.500Z" fill="currentColor" stroke="none"/>',
  tanks:
    '<circle cx="12" cy="13" r="5.500"/><circle cx="5" cy="8" r="2.500"/><circle cx="19" cy="8" r="2.500"/><path d="M12 13V4"/>',
  editor: '<circle cx="10" cy="14" r="6"/><path d="M18 3v8M14 7h8"/>',
  workshop: '<path d="M4 10v10h16V10M3 10l2-6h14l2 6M9 20v-6h6v6M3 10h18"/>',
  enemies:
    '<circle cx="12" cy="12" r="8"/><path d="m7.500 9 3 1.500M16.500 9l-3 1.500M9 16c2-1.500 4-1.500 6 0"/>',
  target:
    '<circle cx="12" cy="12" r="8.500"/><circle cx="12" cy="12" r="3"/><path d="M12 1.500v4M12 18.500v4M1.500 12h4M18.500 12h4"/>',
  settings:
    '<path d="M4 7h9M19 7h1M4 17h1M11 17h9"/><circle cx="16" cy="7" r="2.700"/><circle cx="8" cy="17" r="2.700"/>',
  library: '<path d="M4 12h12M12 6l7 6-7 6"/>',
  pause: '<path d="M8 5v14M16 5v14"/>',
  back: '<path d="M14 5 7 12l7 7"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7v.1"/>',
};
const icon = (name: string) =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.400" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name]}</svg>`;
for (const node of all('[data-icon]')) node.innerHTML = icon(node.dataset.icon!);

// ---------------------------------------------------------------- the places
type PlaceName =
  'home' | 'tanks' | 'workshop' | 'editor' | 'settings' | 'enemies' | 'arena' | 'kit' | 'game';
interface Place {
  /** Where it lies, in screens from home. */
  gx: number;
  gy: number;
  zoom: number;
  /** World light: 1 at the surface, 0 in the abyss. */
  light: number;
  /** The size of its clearing in the reef, and whether that shows a bubble wall. */
  clear: number;
  ring?: boolean;
}
const PLACES: Record<PlaceName, Place> = {
  home: { gx: 0, gy: 0, zoom: 1, light: 1, clear: 1, ring: true },
  game: { gx: 0, gy: 0, zoom: 1.45, light: 1, clear: 1, ring: true },
  tanks: { gx: -1, gy: 0, zoom: 1.05, light: 0.94, clear: 1.5 },
  workshop: { gx: 1, gy: 0, zoom: 0.92, light: 0.9, clear: 0.7 },
  settings: { gx: 0, gy: -1, zoom: 0.85, light: 1, clear: 0.7 },
  enemies: { gx: 0, gy: 1, zoom: 1.1, light: 0.22, clear: 0.6 },
  // Bare sand under the tank (decision 290).
  editor: { gx: -1, gy: 1, zoom: 1.5, light: 0.92, clear: 2.2 },
  arena: { gx: 1, gy: 1, zoom: 1.1, light: 0.72, clear: 0.9, ring: true },
  kit: { gx: 1, gy: -1, zoom: 0.9, light: 0.8, clear: 0.7 },
};
const names = Object.keys(PLACES) as PlaceName[];
const fieldOf = (name: PlaceName) =>
  ({ col: PLACES[name].gx, row: PLACES[name].gy, scale: 1, boss: false }) as unknown as Field;
const fields = new Map(names.filter((n) => n !== 'game').map((n) => [n, fieldOf(n)]));

let W = innerWidth,
  H = innerHeight,
  base = 1;
const spot = (name: PlaceName) => ({
  x: PLACES[name].gx * (W / base) * 1.25,
  y: PLACES[name].gy * (H / base) * 1.35,
});
let here: PlaceName = 'home',
  previous: PlaceName = 'home';
const cam = { x: 0, y: 0, zoom: 1, light: 1 };
let flight: { from: typeof cam; to: typeof cam; start: number; length: number } | null = null;
let paused = false;
const tank = { x: 0, y: 0, vx: 0, vy: 0, angle: 0, kick: 0 };
const shown = { x: 0, y: 0, scale: 1 };
const toScreen = (x: number, y: number) => ({
  x: (x - shown.x) * shown.scale + W / 2,
  y: (y - shown.y) * shown.scale + H / 2,
});
const toWorld = (x: number, y: number) => ({
  x: (x - W / 2) / shown.scale + shown.x,
  y: (y - H / 2) / shown.scale + shown.y,
});

function goalOf(name: PlaceName) {
  const at = name === 'game' ? { x: tank.x, y: tank.y } : spot(name);
  return { ...at, zoom: PLACES[name].zoom, light: PLACES[name].light };
}
function go(name: PlaceName, instant = false) {
  if (name === here && !instant) return;
  const old = here;
  previous = old;
  here = name;
  html.dataset.place = name;
  setPaused(false);
  $('#p-home').classList.toggle('dive', name === 'game');
  for (const node of all('.place')) {
    node.classList.remove('here', 'leaving');
    node.inert = node.id !== `p-${name}`;
  }
  // The screen that is left keeps its things where they are: the camera leaves them behind.
  if (old !== 'home' || name !== 'game') $(`#p-${old}`).classList.add('near', 'leaving');
  $(`#p-${name}`).classList.add('near');
  for (const node of all('.popped')) node.classList.remove('popped');
  if (name === 'home')
    for (const [i, cell] of foam.cells.entries()) if (cell.gone > 0) cell.gone = 0.25 + i * 0.035;
  // Diving in: the whole lump bursts, one bubble after the other, and sets the tank free.
  if (name === 'game')
    for (const [i, cell] of foam.cells.entries())
      if (instant) foam.pop(cell, Infinity);
      else setTimeout(() => here === 'game' && popCell(cell, Infinity), i * 32);
  if (name !== 'game' && name !== 'arena') foes.length = 0;
  if (name === 'arena') {
    const at = spot('arena');
    Object.assign(tank, { x: at.x, y: at.y });
    spawn();
  }
  if (name === 'game') for (let i = 0; i < 3; i++) spawn();
  if (instant || reduced) {
    Object.assign(cam, goalOf(name));
    flight = null;
    arrive();
    return;
  }
  const to = goalOf(name);
  const far = Math.hypot(((to.x - cam.x) * base) / W, ((to.y - cam.y) * base) / H);
  flight = { from: { ...cam }, to, start: performance.now(), length: 850 + 260 * far };
  // Bubbles torn loose by the move stream past.
  for (let i = 0; i < 12 * Math.min(1, far); i++) streak(to.x - cam.x, to.y - cam.y);
  whoosh();
}
function arrive() {
  for (const node of all('.place')) {
    const mine = node.id === `p-${here}`;
    node.classList.toggle('near', mine);
    node.classList.toggle('here', mine);
    node.classList.remove('leaving');
  }
  keepClear();
}
function setPaused(on: boolean) {
  if (on && !paused) for (const [i, cell] of pauseFoam.cells.entries()) cell.gone = 0.02 + i * 0.05;
  paused = on;
  $('#paused').hidden = !on;
  html.classList.toggle('is-paused', on);
}

// ---------------------------------------------------------------- the home menu
const round = (turn: number, reach: number, r: number) => ({
  x: Math.cos((turn * Math.PI) / 180) * reach,
  y: Math.sin((turn * Math.PI) / 180) * reach,
  r,
});
/** Where each lies round Play (degrees, distance, radius): on the side the camera will move to. */
const MENU: [string, string, string, PlaceName, number, number, number][] = [
  ['play', 'Play', 'play', 'game', 0, 0, 132],
  ['tanks', 'My tanks', 'tanks', 'tanks', 180, 192, 86],
  ['workshop', 'Workshop', 'workshop', 'workshop', 0, 192, 86],
  ['editor', 'Build', 'editor', 'editor', 135, 188, 80],
  ['enemies', 'Enemies', 'enemies', 'enemies', 90, 190, 80],
  ['arena', 'Arena', 'target', 'arena', 45, 188, 80],
  ['settings', 'Settings', 'settings', 'settings', -45, 170, 62],
];
/** Small foam that fills the gaps; only there to pop. */
const SUDS = [
  [-152, 158, 42],
  [-124, 156, 34],
  [-101, 152, 26],
  [-141, 199, 22],
  [-81, 148, 18],
  [-27, 246, 21],
  [203, 224, 22],
  [158, 252, 24],
  [112, 250, 22],
  [68, 252, 26],
  [22, 250, 22],
] as const;
const foam = new Foam([
  ...MENU.map(([id, label, glyph, place, turn, reach, r]): Seat => {
    const node = document.createElement('button');
    node.className = `bub cell${id === 'play' ? ' main' : ''}`;
    node.innerHTML = `<i>${icon(glyph)}</i><b>${label}</b>${id === 'workshop' ? '<span class="tag new dot">New</span>' : ''}`;
    node.addEventListener('click', () => {
      const cell = foam.cells.find((one) => one.seat.id === id)!;
      if (cell.gone > 0) return;
      popCell(cell, 60);
      setTimeout(() => go(place), 110);
    });
    $('#menu').append(node);
    return { id, node, warm: id === 'play', ...round(turn, reach, r) };
  }),
  ...SUDS.map(([turn, reach, r], i): Seat => ({ id: `suds-${i}`, ...round(turn, reach, r) })),
]);
/** The pause menu is the same foam, on its own canvas over the blurred game. */
const pauseFoam = new Foam([
  ...all('#paused .cell').map((node): Seat => ({
    id: node.id,
    node,
    warm: node.id === 'resume',
    x: Number(node.dataset.x),
    y: Number(node.dataset.y),
    r: Number(node.dataset.r),
  })),
  ...[
    [-86, 122, 24],
    [90, 124, 27],
    [-104, -74, 26],
    [100, -84, 22],
    [-68, -104, 18],
  ].map(([x, y, r], i): Seat => ({ id: `pause-suds-${i}`, x: x!, y: y!, r: r! })),
]);
function layoutFoam() {
  const k = clamp(Math.min((W - 22) / 560, H / 710), 0.45, 1.6);
  foam.layout(k, 0, H * 0.097 - 58 * k);
  pauseFoam.layout(clamp(Math.min((W - 20) / 460, H / 520), 0.6, 1.25), 0, 0);
}
const cellAt = (cell: { x: number; y: number; r: number }) => {
  const m = homeMove();
  return { x: m.x + cell.x * m.s, y: m.y + cell.y * m.s, r: cell.r * m.s };
};
function popCell(cell: Foam['cells'][number], back: number) {
  const p = cellAt(cell);
  if (p.r > 3) burst(p.x, p.y, p.r);
  foam.pop(cell, back);
}
function moveMenu(dt: number, now: number) {
  const mouse = { x: pointer.x - W / 2, y: pointer.y - H / 2 };
  foam.step(dt, now, pointer.inside && here === 'home' ? mouse : null, reduced);
  foam.seatButtons(W / 2, H / 2);
}
const pixels = () => Math.min(devicePixelRatio, 2);
const menuPaint = new FoamPainter($<HTMLCanvasElement>('#foam'));
const pauseCanvas = $<HTMLCanvasElement>('#pause-foam');
let pausePaint: FoamPainter | undefined;
function drawPause(dt: number, now: number) {
  const box = pauseCanvas.getBoundingClientRect(),
    mid = { x: box.width / 2, y: (box.height - 80) * 0.44 };
  pausePaint ??= new FoamPainter(pauseCanvas);
  pausePaint.resize(box.width, box.height, pixels());
  pauseFoam.step(dt, now, { x: pointer.x - box.x - mid.x, y: pointer.y - box.y - mid.y }, reduced);
  pauseFoam.seatButtons(mid.x, mid.y);
  pausePaint.draw(pauseFoam, mid.x, mid.y, 1, pixels(), now);
}
/** Pressing a bubble pops it; then the camera goes. */
function popButton(node: HTMLElement, then?: () => void) {
  if (node.classList.contains('popped')) return;
  const box = node.getBoundingClientRect();
  burst(box.x + box.width / 2, box.y + box.height / 2, box.width / 2);
  node.classList.add('popped');
  if (then) setTimeout(then, 90);
  else setTimeout(() => node.classList.remove('popped'), 900);
}

// ---------------------------------------------------------------- sound
let muted = query.has('mute');
let audio: AudioContext | null = null;
function tone(from: number, to: number, length: number, volume: number) {
  if (muted || !navigator.userActivation?.hasBeenActive) return;
  audio ??= new AudioContext();
  const t = audio.currentTime,
    osc = audio.createOscillator(),
    gain = audio.createGain();
  osc.frequency.setValueAtTime(from, t);
  osc.frequency.exponentialRampToValueAtTime(to, t + length);
  gain.gain.setValueAtTime(volume, t);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + length);
  osc.connect(gain).connect(audio.destination);
  osc.start(t);
  osc.stop(t + length);
}
const popSound = (r: number) => tone(clamp(52000 / (r + 40), 180, 1100), 1500, 0.07, 0.13);
const whoosh = () => tone(90, 210, 0.5, 0.06);

// ---------------------------------------------------------------- living things on the canvas
const life = $<HTMLCanvasElement>('#life'),
  over = life.getContext('2d')!,
  /** Under the menu's foam: the fish. */
  low = $<HTMLCanvasElement>('#low'),
  under = low.getContext('2d')!;
let ctx = over;
const picture = (src: string) => {
  const image = new Image();
  image.src = src;
  return image;
};
const art = Object.fromEntries(
  ['manta', 'loki', 'pillbug', 'crab-fortress', 'hellbug', 'kraken', 'dragon'].map((n) => [
    n,
    picture(`art/${n}.png`),
  ]),
);
const films = {
    blue: picture('art/b-film-blue-192.webp'),
    pink: picture('art/b-film-pink-192.webp'),
  },
  rims = { blue: picture('art/b-rim-blue-192.webp'), pink: picture('art/b-rim-pink-192.webp') };
/** Film and rim in one picture, for many small bubbles. */
const sprites: Partial<Record<'blue' | 'pink', HTMLCanvasElement>> = {};
function bake() {
  for (const side of ['blue', 'pink'] as const) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 256;
    const c = canvas.getContext('2d')!;
    c.drawImage(films[side], 0, 0, 256, 256);
    c.drawImage(rims[side], 0, 0, 256, 256);
    c.fillStyle = '#fff';
    c.beginPath();
    c.ellipse(82, 70, 24, 10, -0.75, 0, 7);
    c.filter = 'blur(3px)';
    c.fill();
    sprites[side] = canvas;
  }
  // The name is written in fresh suds: white, with only a breath of blue at the edge.
  {
    suds.width = suds.height = 96;
    const c = suds.getContext('2d')!,
      body = c.createRadialGradient(40, 36, 4, 48, 48, 46);
    body.addColorStop(0, '#ffffff');
    body.addColorStop(0.62, '#f1fbff');
    body.addColorStop(0.86, '#c4e9fb');
    body.addColorStop(1, '#7fbfe0');
    c.fillStyle = body;
    c.beginPath();
    c.arc(48, 48, 46, 0, 7);
    c.fill();
    c.strokeStyle = 'rgb(255 214 232 / 0.75)';
    c.lineWidth = 5;
    c.beginPath();
    c.arc(48, 48, 38, 0.35, 1.5);
    c.stroke();
    c.fillStyle = '#fff';
    c.beginPath();
    c.ellipse(33, 27, 11, 5, -0.7, 0, 7);
    c.fill();
  }
  // Enemy colours and shadows are made once: a canvas filter on every draw is far too slow.
  for (const [name, image] of Object.entries(art))
    for (const [kind, filter] of [
      ['foe', 'hue-rotate(135deg) saturate(1.7)'],
      ['shade', 'brightness(0) blur(7px)'],
      ['deep', 'hue-rotate(135deg) saturate(1.6) brightness(1.1) blur(1.6px)'],
    ] as const) {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 400;
      const c = canvas.getContext('2d')!;
      c.filter = filter;
      c.drawImage(image, 0, 0, 400, 400);
      made[`${name}-${kind}`] = canvas;
    }
}
const made: Record<string, HTMLCanvasElement> = {};
const suds = document.createElement('canvas');
const drawBubble = (x: number, y: number, r: number, side: 'blue' | 'pink' = 'blue') =>
  sprites[side] && ctx.drawImage(sprites[side]!, x - r, y - r, 2 * r, 2 * r);

interface Loose {
  x: number;
  y: number;
  r: number;
  max: number;
  vx: number;
  vy: number;
  seed: number;
  near: number;
  rider?: string;
}
const loose: Loose[] = [];
const drops: { x: number; y: number; vx: number; vy: number; r: number; age: number }[] = [];
const rings: { x: number; y: number; r: number; age: number }[] = [];
const streaks: { x: number; y: number; vx: number; vy: number; r: number; age: number }[] = [];
const shots: { x: number; y: number; vx: number; vy: number; age: number }[] = [];
const foes: { x: number; y: number; a: number; hit: number; art: string; life: number }[] = [];
const fish = Array.from({ length: 16 }, (_, i) => ({
  x: -200 + (i % 5) * 16,
  y: 120 + i * 7,
  vx: 40,
  vy: 0,
}));
let popped = 0,
  combo = 0,
  comboAt = 0,
  comboPlace = { x: 0, y: 0 };

/** Tanks that swim round the enemies screen in the dark, three for every source that is on. */
const lurkers = Array.from({ length: 12 }, (_, i) => ({
  art: ['kraken', 'loki', 'dragon', 'pillbug', 'hellbug', 'crab-fortress'][i % 6]!,
  size: [190, 105, 200, 95, 150, 180][i % 6]!,
  // Spread evenly and all one way round, so they do not swim through each other.
  turn: (([0, 2, 4, 1, 3, 5][i % 6]! + (i < 6 ? 0 : 0.5)) * Math.PI) / 3,
  gone: 0,
  shown: 0,
  x: 0,
  y: 0,
}));

/** What loose bubbles drift round, on the screen: things to read and to press. */
interface Block {
  x: number;
  y: number;
  hw: number;
  hh: number;
  pad: number;
}
let blocks: Block[] = [];
function keepClear() {
  blocks = [];
  if (here === 'game') return;
  if (here === 'home') {
    const t = titleAt(),
      m = homeMove();
    blocks.push({
      x: m.x + t.x,
      y: m.y + t.y,
      hw: (TITLE_WIDTH / 2) * t.k,
      hh: 70 * t.k,
      pad: 12,
    });
    for (const { seat } of foam.cells)
      blocks.push({
        x: m.x + seat.x * foam.scale,
        y: m.y + seat.y * foam.scale + foam.dy,
        hw: 0,
        hh: 0,
        pad: seat.r * foam.scale + 8,
      });
  }
  if (here === 'editor')
    blocks.push({ x: W / 2, y: H / 2, hw: 0, hh: 0, pad: 125 * base * PLACES.editor.zoom });
  for (const node of all(`#p-${here} :is(.panel, .jar, .bar > *, .chips, .corner)`)) {
    const box = node.getBoundingClientRect();
    if (!box.width || node.classList.contains('grow')) continue;
    const disc = node.classList.contains('jar');
    blocks.push({
      x: box.x + box.width / 2,
      y: box.y + box.height / 2,
      hw: disc ? 0 : box.width / 2,
      hh: disc ? 0 : box.height / 2,
      pad: disc ? box.width / 2 + 8 : 8,
    });
  }
}
/** How far a bubble sits in something, and which way is out; null when it is free. */
function inTheWay(x: number, y: number, r: number) {
  for (const b of blocks) {
    const nx = clamp(x, b.x - b.hw, b.x + b.hw),
      ny = clamp(y, b.y - b.hh, b.y + b.hh),
      deep = r + b.pad - Math.hypot(x - nx, y - ny);
    if (deep <= 0) continue;
    const inside = x === nx && y === ny,
      dx = inside ? x - b.x : x - nx,
      dy = inside ? y - b.y : y - ny,
      d = Math.hypot(dx, dy) || 1;
    return { deep, x: dx / d, y: dy / d };
  }
  return null;
}

function addLoose(fresh = false) {
  for (let tries = 0; tries < 14; tries++) {
    const b = oneLoose(fresh),
      p = looseAt(b);
    if (inTheWay(p.x, p.y, b.max * base)) continue;
    loose.push(b);
    return;
  }
}
function oneLoose(fresh: boolean): Loose {
  const max = 14 + Math.random() ** 2 * 38;
  return {
    x: shown.x + (Math.random() - 0.5) * (W / shown.scale) * 1.1,
    y: shown.y + (Math.random() - 0.5) * (H / shown.scale) * 1.1,
    r: fresh ? max * Math.random() : 1,
    max,
    vx: (Math.random() - 0.5) * 9,
    vy: (Math.random() - 0.5) * 9 - 3,
    seed: Math.random() * 9,
    near: 1 + max / 160,
    rider: Math.random() < 0.16 ? (Math.random() < 0.5 ? 'pillbug' : 'loki') : undefined,
  };
}
function burst(x: number, y: number, r: number) {
  popSound(r);
  rings.push({ x, y, r, age: 0 });
  const n = Math.round(clamp(r / 3, 7, 26));
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + Math.random() * 0.4,
      v = 60 + Math.random() * 150 + r;
    drops.push({
      x: x + Math.cos(a) * r,
      y: y + Math.sin(a) * r,
      vx: Math.cos(a) * v,
      vy: Math.sin(a) * v,
      r: 1.5 + Math.random() * clamp(r / 14, 1.5, 5),
      age: 0,
    });
  }
}
function streak(dx: number, dy: number) {
  const d = Math.hypot(dx, dy) || 1;
  streaks.push({
    x: Math.random() * W + (dx / d) * W * 0.6,
    y: Math.random() * H + (dy / d) * H * 0.6,
    vx: (-dx / d) * (1500 + Math.random() * 1600),
    vy: (-dy / d) * (1500 + Math.random() * 1600),
    r: 6 + Math.random() ** 2 * 60,
    age: -Math.random() * 0.4,
  });
}
function spawn() {
  const a = Math.random() * 7;
  foes.push({
    x: tank.x + Math.cos(a) * 210,
    y: tank.y + Math.sin(a) * 150,
    a: 0,
    hit: 0,
    life: 4,
    art: Math.random() < 0.5 ? 'loki' : 'pillbug',
  });
}
function countPop(x: number, y: number) {
  popped++;
  const now = performance.now();
  combo = now - comboAt < 1400 ? combo + 1 : 1;
  comboAt = now;
  comboPlace = { x, y };
}
const looseAt = (b: Loose) => {
  const p = toScreen(b.x, b.y);
  return {
    x: W / 2 + (p.x - W / 2) * b.near,
    y: H / 2 + (p.y - H / 2) * b.near,
    r: b.r * base,
  };
};
/** Pops what lies at a place on the screen; says whether there was anything. */
function popAt(x: number, y: number, reach = 6): boolean {
  for (let i = loose.length - 1; i >= 0; i--) {
    const p = looseAt(loose[i]!);
    if (Math.hypot(p.x - x, p.y - y) > p.r + reach) continue;
    burst(p.x, p.y, p.r);
    const [gone] = loose.splice(i, 1);
    if (gone!.rider)
      foes.push({ ...toWorld(p.x, p.y), a: Math.random() * 7, hit: 0, life: 1, art: gone!.rider });
    countPop(p.x, p.y);
    return true;
  }
  if (here === 'enemies')
    for (const l of lurkers) {
      const p = toScreen(l.x, l.y);
      if (l.shown < 0.5 || Math.hypot(p.x - x, p.y - y) > l.size * 0.36 * shown.scale) continue;
      l.gone = 5;
      l.shown = 0;
      burst(p.x, p.y, l.size * 0.36 * shown.scale);
      countPop(p.x, p.y);
      return true;
    }
  if (here === 'home') {
    const m = homeMove(),
      cell = foam.at((x - m.x) / m.s, (y - m.y) / m.s);
    if (cell && !cell.seat.node) {
      popCell(cell, 2.5 + Math.random() * 2);
      countPop(x, y);
      return true;
    }
    for (const b of letters) {
      const p = letterAt(b);
      if (b.gone > 0 || Math.hypot(p.x - x, p.y - y) > p.r + reach) continue;
      // The neighbours go with it: a name made of soap.
      for (const c of letters) {
        const q = letterAt(c);
        if (c.gone <= 0 && Math.hypot(q.x - p.x, q.y - p.y) < 26) {
          c.gone = 2.2 + Math.random();
          burst(q.x, q.y, q.r);
        }
      }
      countPop(p.x, p.y);
      return true;
    }
  }
  return false;
}

// ---------------------------------------------------------------- the name, written in bubbles
interface Letter {
  x: number;
  y: number;
  r: number;
  order: number;
  gone: number;
}
let letters: Letter[] = [];
let blown = query.has('still') ? 1 : 0;
const TITLE_WIDTH = 900;
function packTitle() {
  const w = TITLE_WIDTH,
    h = 230,
    canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const c = canvas.getContext('2d', { willReadFrequently: true })!;
  c.font = '800 186px "M PLUS Rounded 1c", "Arial Rounded MT Bold", sans-serif';
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.lineWidth = 9;
  c.lineJoin = 'round';
  c.strokeText('soap tank', w / 2, h / 2, w - 20);
  c.fillText('soap tank', w / 2, h / 2, w - 20);
  const data = c.getImageData(0, 0, w, h).data;
  const far = new Float32Array(w * h);
  for (let i = 0; i < far.length; i++) far[i] = data[i * 4 + 3]! > 128 ? 999 : 0;
  const pass = (from: number, to: number, step: number) => {
    for (let i = from; i !== to; i += step)
      for (const [o, d] of [
        [step, 1],
        [step * w, 1],
        [step * (w - 1), 1.414],
        [step * (w + 1), 1.414],
      ] as const)
        far[i] = Math.min(far[i]!, (far[i - o] ?? 0) + d);
  };
  pass(0, far.length, 1);
  pass(far.length - 1, -1, -1);
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  letters = [];
  for (const r of [16, 14, 12, 10, 8, 6.5, 5, 4])
    for (let n = 0; n < 9000; n++) {
      const x = Math.floor(random() * w),
        y = Math.floor(random() * h);
      if (far[y * w + x]! < r * 0.94) continue;
      if (letters.some((b) => Math.hypot(b.x - x, b.y - y) < (b.r + r) * 0.68)) continue;
      letters.push({ x, y, r, order: x / w + random() * 0.25, gone: 0 });
    }
}
const titleAt = () => {
  const tall = H > W,
    width = tall ? W * 0.88 : Math.min(720, W * 0.46, H * 0.78);
  return { x: 0, y: tall ? -H * 0.33 : -H * 0.36, k: width / TITLE_WIDTH };
};
/** How the home screen's things follow the camera. */
const homeMove = () => {
  const at = toScreen(0, 0);
  return { x: at.x, y: at.y, s: shown.scale / base };
};
const letterAt = (b: Letter) => {
  const t = titleAt(),
    m = homeMove();
  const x = t.x + (b.x - TITLE_WIDTH / 2) * t.k,
    y = t.y + (b.y - 115) * t.k;
  return { x: m.x + x * m.s, y: m.y + y * m.s, r: b.r * t.k * m.s };
};
/** The name as one picture, made again only while its bubbles grow or are popped. */
const title = document.createElement('canvas');
const TITLE_SHARP = 1.6,
  TITLE_EDGE = 20;
let titleState = '';
function paintTitle() {
  title.width = (TITLE_WIDTH + 2 * TITLE_EDGE) * TITLE_SHARP;
  title.height = (230 + 2 * TITLE_EDGE) * TITLE_SHARP;
  const c = title.getContext('2d')!;
  c.scale(TITLE_SHARP, TITLE_SHARP);
  c.translate(TITLE_EDGE, TITLE_EDGE);
  const grow = (b: Letter) => clamp((blown * 1.5 - b.order) * 4) * clamp(1 - b.gone * 4);
  c.fillStyle = 'rgb(4 40 56 / 0.34)';
  for (const spread of [3, 6]) {
    c.beginPath();
    for (const b of letters) {
      const r = b.r * grow(b);
      if (r <= 0.3) continue;
      c.moveTo(b.x + r + spread, b.y + 4);
      c.arc(b.x, b.y + 4, r + spread, 0, 7);
    }
    c.fill();
  }
  for (const b of letters) {
    const r = b.r * grow(b) * 1.06;
    if (r > 0.3) c.drawImage(suds, b.x - r, b.y - r, r * 2, r * 2);
  }
}
function drawTitle(dt: number) {
  const m = homeMove();
  if (
    html.dataset.place === 'game' ||
    Math.abs(m.x - W / 2) > W * 1.2 ||
    Math.abs(m.y - H / 2) > H * 1.4
  )
    return;
  let growing = blown < 1;
  for (const b of letters)
    if (b.gone > 0) {
      b.gone -= dt;
      growing = true;
    }
  if (growing || titleState !== 'whole') paintTitle();
  titleState = growing ? 'growing' : 'whole';
  const t = titleAt(),
    k = t.k * m.s;
  ctx.drawImage(
    title,
    m.x + t.x * m.s - (TITLE_WIDTH / 2 + TITLE_EDGE) * k,
    m.y + t.y * m.s - (115 + TITLE_EDGE) * k,
    (title.width / TITLE_SHARP) * k,
    (title.height / TITLE_SHARP) * k,
  );
}

// ---------------------------------------------------------------- input
const pointer = { x: W / 2 + 200, y: H / 2 - 60, inside: false };
const keys = new Set<string>();
window.addEventListener('pointermove', (e) => {
  pointer.x = e.clientX;
  pointer.y = e.clientY;
  // A finger is only there while it presses: nothing leans to where it was.
  pointer.inside = e.pointerType !== 'touch';
});
life.addEventListener('pointerdown', (e) => {
  pointer.x = e.clientX;
  pointer.y = e.clientY;
  if (paused || popAt(e.clientX, e.clientY)) return;
  if (here === 'home' || here === 'game' || here === 'arena') {
    const at = toWorld(e.clientX, e.clientY),
      a = Math.atan2(at.y - tank.y, at.x - tank.x);
    tank.angle = a;
    tank.kick = 1;
    shots.push({
      x: tank.x + Math.cos(a) * 50,
      y: tank.y + Math.sin(a) * 50,
      vx: Math.cos(a) * 620,
      vy: Math.sin(a) * 620,
      age: 0,
    });
    tone(300, 120, 0.09, 0.08);
  }
});
window.addEventListener('keydown', (e) => {
  if (e.target instanceof HTMLInputElement) return;
  keys.add(e.code);
  if (e.code === 'Escape') {
    if (here === 'game') setPaused(!paused);
    else if (here !== 'home') go(previous === 'game' ? 'game' : 'home');
  }
});
window.addEventListener('keyup', (e) => keys.delete(e.code));
document.addEventListener('click', (e) => {
  const node = (e.target as HTMLElement).closest<HTMLElement>('button');
  if (!node || node.closest('#proto')) return;
  const { go: to, toast } = node.dataset;
  if (to) go(to === 'prev' ? (previous === here ? 'home' : previous) : (to as PlaceName));
  if (toast) say(toast);
  if ('play' in node.dataset) {
    Object.assign(tank, { x: 0, y: 0 });
    go('game');
  }
  if ('spawn' in node.dataset) spawn();
  if ('pop' in node.dataset) popButton(node);
  if (node.classList.contains('toggle')) {
    node.setAttribute('aria-checked', String(node.getAttribute('aria-checked') !== 'true'));
    sources = all('#p-enemies .toggle[aria-checked="true"]').length;
    tone(500, 900, 0.05, 0.06);
  }
  const group = node.closest('.seg, .chips, #shelf');
  if (group && node.hasAttribute('aria-pressed')) {
    for (const other of all('[aria-pressed]', group)) other.setAttribute('aria-pressed', 'false');
    node.setAttribute('aria-pressed', 'true');
    tone(500, 900, 0.05, 0.06);
  }
});
// A slider keeps its own input; the tube round it carries the skin.
for (const range of all<HTMLInputElement>('input[type=range]')) {
  const tube = document.createElement('span');
  tube.className = 'range';
  range.replaceWith(tube);
  tube.append(range);
}
let sources = all('#p-enemies .toggle[aria-checked="true"]').length;
let sayTimer = 0;
function say(text: string) {
  const node = $('#toast');
  $('span', node).textContent = text;
  node.classList.add('on');
  clearTimeout(sayTimer);
  sayTimer = window.setTimeout(() => node.classList.remove('on'), 1600);
}
$('#pause').addEventListener('click', () => setPaused(true));
$('#resume').addEventListener('click', () => setPaused(false));
$('#quit').addEventListener('click', () => go('home'));
for (const cell of pauseFoam.cells)
  cell.seat.node?.addEventListener('click', () => {
    const box = cell.seat.node!.getBoundingClientRect();
    burst(box.x + box.width / 2, box.y + box.height / 2, box.width / 2);
  });
$('#dev-open').addEventListener('click', () => {
  const panel = $('#dev-panel');
  panel.hidden = !panel.hidden;
  $('#dev-open').setAttribute('aria-expanded', String(!panel.hidden));
});

// ---------------------------------------------------------------- filler content
const MINE = [
  ['Manta', 'manta', 6, 42, 81],
  ['Hellbug', 'hellbug', 5, 38, 66],
  ['Crab Fortress', 'crab-fortress', 8, 74, 35],
  ['Trident', 'trident', 6, 41, 72],
  ['Starship', 'starship', 7, 52, 58],
  ['Striker', 'striker', 3, 21, 94],
] as const;
const meter = (label: string, value: number, text = `${value}`) =>
  `<div class="meter"><span>${label}</span><b>${text}</b><u style="--v: ${value}%"></u></div>`;
function showInfo(i: number) {
  const [name, , tier, health, speed] = MINE[i]!;
  $('#tank-info').innerHTML =
    `<div class="row"><h3>${name}</h3><span class="tag">Tier ${tier}</span></div>${meter('Health', health, `${health}0`)}${meter('Speed', speed, `${speed}%`)}<button class="pill main" data-play>Play this tank</button><div class="pair"><button class="pill" data-go="editor">Edit</button><button class="pill" data-toast="Share opens here">Share</button></div>`;
}
$('#pack').innerHTML = ['kraken', 'dragon', 'hellbug', 'colossus', 'loki', 'the-harbinger']
  .map((file, i) => `<span class="jar" style="--i: ${i}"><img src="art/${file}.png" alt=""></span>`)
  .join('');
MINE.forEach(([name, file], i) => {
  const node = document.createElement('button');
  node.className = 'jar';
  node.style.setProperty('--i', String(i));
  node.setAttribute('aria-pressed', String(i === 0));
  node.innerHTML = `<img src="art/${file}.png" alt=""><b>${name}</b>`;
  node.addEventListener('click', () => showInfo(i));
  $('#shelf').append(node);
});
showInfo(0);
$('#cards').innerHTML = [
  ['Dragon', 'dragon', 8],
  ['Nova Tank', 'nova-tank', 6],
  ['The Harbinger', 'the-harbinger', 4],
  ['Colossus', 'colossus', 8],
  ['Trident', 'trident', 6],
  ['Kraken', 'kraken', 8],
  ['Starship', 'starship', 7],
  ['Pillbug', 'pillbug', 3],
  ['Hellbug', 'hellbug', 5],
  ['Striker', 'striker', 3],
]
  .map(
    ([name, file, tier], i) =>
      `<button class="card panel" data-toast="${name} opens here"><img src="art/${file}.png" alt=""><b>${name}</b><span>Tier ${tier}<em>${312 - i * 27} likes</em></span></button>`,
  )
  .join('');
$('#parts').innerHTML = ['Tiny', 'Small', 'Medium', 'Large', 'Huge', 'Dark', 'Base', 'Tail', 'Fin']
  .map((n, i) => {
    const d = [22, 28, 34, 42, 48, 36, 44, 26, 30][i]!;
    return `<button data-toast="${n} bubble placed"><span style="display:grid;place-content:center;height:52px"><i class="part" style="width:${d}px"></i></span>${n}</button>`;
  })
  .join('');
$('#tiers').innerHTML = [14, 9, 6, 4, 4, 2, 5, 5]
  .map((n, i) => `<div><i style="--v:${(n / 15) * 100}%"></i><b>${i + 1}</b></div>`)
  .join('');
const skins = new Skins(document.body, reduced || query.has('still'));

// ---------------------------------------------------------------- the prototype's switches
{
  const extra = document.createElement('span');
  const kit = document.createElement('button');
  kit.textContent = 'UI kit';
  kit.addEventListener('click', () => go('kit'));
  const sound = document.createElement('button');
  sound.textContent = 'Mute';
  sound.addEventListener('click', () => {
    muted = !muted;
    sound.setAttribute('aria-pressed', String(muted));
  });
  extra.append(kit, sound);
  $('#proto').append(extra);
  $('#proto').hidden = query.get('bar') === '0';
}

// ---------------------------------------------------------------- the picture
const renderer = await autoDetectRenderer({
  width: W,
  height: H,
  preference: 'webgl',
  resolution: Math.min(devicePixelRatio, 2),
  autoDensity: true,
  background: '#6f9a9b',
});
$('#water').append(renderer.canvas as HTMLCanvasElement);
const stage = new Container(),
  layer = new Container(),
  reef = new ReefView(renderer),
  walls = new ArenaFilm();
layer.addChild(reef.root, walls.root);
stage.addChild(layer);

/** Where the tank waits on the home screen. */
function restTank() {
  Object.assign(tank, { ...tankSeat(), vx: 0, vy: 0 });
}
const tankSeat = () => ({ x: 0, y: (foam.dy - 20 * foam.scale) / base });
function resize() {
  W = innerWidth;
  H = innerHeight;
  base = Math.max(W / 1150, H / 640);
  renderer.resize(W, H);
  const dpr = Math.min(devicePixelRatio, 2);
  for (const c of [over, under]) {
    c.canvas.width = W * dpr;
    c.canvas.height = H * dpr;
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  layoutFoam();
  menuPaint.resize(W, H, dpr);
  if (here === 'home') restTank();
  Object.assign(cam, goalOf(here));
  flight = null;
  keepClear();
}
addEventListener('resize', resize);

function moveCamera(now: number) {
  if (flight) {
    const t = clamp((now - flight.start) / flight.length);
    // Slow out, a long glide in.
    const e = t < 0.4 ? 3.2 * t * t * (1 - t * 0.35) * 1.02 : 1 - (1 - t) ** 3 * 2.55;
    const k = clamp(e);
    cam.x = mix(flight.from.x, flight.to.x, k);
    cam.y = mix(flight.from.y, flight.to.y, k);
    cam.light = mix(flight.from.light, flight.to.light, k);
    const travels = Math.hypot(flight.to.x - flight.from.x, flight.to.y - flight.from.y) > 200;
    cam.zoom =
      mix(flight.from.zoom, flight.to.zoom, k) * (travels ? 1 - 0.14 * Math.sin(Math.PI * k) : 1);
    if (t > 0.72 && !$(`#p-${here}`).classList.contains('here'))
      $(`#p-${here}`).classList.add('here');
    if (t >= 1) {
      flight = null;
      arrive();
    }
  } else if (here === 'game') {
    cam.x = mix(cam.x, tank.x, 0.09);
    cam.y = mix(cam.y, tank.y, 0.09);
    cam.zoom = mix(cam.zoom, paused ? 1.2 : 1.45, 0.08);
  }
  const idle = reduced || paused ? 0 : 1;
  const lean = here === 'game' || !pointer.inside ? 0 : 9;
  shown.scale = base * cam.zoom;
  shown.x = cam.x + idle * (Math.sin(now * 0.00023) * 5 + (pointer.x / W - 0.5) * lean * 2);
  shown.y = cam.y + idle * (Math.cos(now * 0.00031) * 4 + (pointer.y / H - 0.5) * lean * 2);
}
function placeScreens() {
  for (const name of names) {
    const node = $(`#p-${name}`);
    if (!node.classList.contains('near')) continue;
    if (name === 'game') continue;
    const at = toScreen(spot(name).x, spot(name).y),
      s = shown.scale / (base * PLACES[name].zoom);
    node.style.transform = `translate(${(at.x - W / 2).toFixed(2)}px, ${(at.y - H / 2).toFixed(2)}px) scale(${s.toFixed(4)})`;
  }
}

function drive(dt: number) {
  if (here === 'home') {
    // Back home the tank swims into Play again.
    const seat = tankSeat(),
      k = 1 - Math.exp(-3.5 * dt);
    tank.x = mix(tank.x, seat.x, k);
    tank.y = mix(tank.y, seat.y, k);
  }
  if ((here === 'game' || here === 'arena') && !paused && !flight) {
    const x =
        Number(keys.has('KeyD') || keys.has('ArrowRight')) -
        Number(keys.has('KeyA') || keys.has('ArrowLeft')),
      y =
        Number(keys.has('KeyS') || keys.has('ArrowDown')) -
        Number(keys.has('KeyW') || keys.has('ArrowUp'));
    tank.vx = (tank.vx + x * 900 * dt) * Math.exp(-3.2 * dt);
    tank.vy = (tank.vy + y * 900 * dt) * Math.exp(-3.2 * dt);
    tank.x += tank.vx * dt;
    tank.y += tank.vy * dt;
    const mid = here === 'arena' ? spot('arena') : { x: 0, y: 0 },
      wall = (here === 'arena' ? 0.9 : 1) * 423 - 46,
      d = Math.hypot(tank.x - mid.x, tank.y - mid.y);
    if (d > wall) {
      tank.x = mid.x + ((tank.x - mid.x) / d) * wall;
      tank.y = mid.y + ((tank.y - mid.y) / d) * wall;
    }
  }
  const at = toWorld(pointer.x, pointer.y),
    want = Math.atan2(at.y - tank.y, at.x - tank.x),
    turn = Math.atan2(Math.sin(want - tank.angle), Math.cos(want - tank.angle));
  tank.angle += turn * (1 - Math.exp(-7 * dt));
  tank.kick *= Math.exp(-9 * dt);
}

function drawTank(name: string, x: number, y: number, a: number, size: number, foe = false) {
  const p = toScreen(x, y),
    s = size * shown.scale;
  if (p.x < -s || p.y < -s || p.x > W + s || p.y > H + s) return;
  ctx.save();
  ctx.globalAlpha = 0.4;
  ctx.translate(p.x + s * 0.04, p.y + s * 0.07);
  ctx.rotate(a);
  ctx.drawImage(made[`${name}-shade`]!, -s / 2, -s / 2, s, s);
  ctx.restore();
  ctx.save();
  ctx.translate(p.x, p.y);
  ctx.rotate(a);
  ctx.drawImage(foe ? made[`${name}-foe`]! : art[name]!, -s / 2, -s / 2, s, s);
  ctx.restore();
}
function drawLife(now: number, dt: number) {
  over.clearRect(0, 0, W, H);
  under.clearRect(0, 0, W, H);
  ctx = under;
  const step = paused ? 0 : dt;

  // Fish: small, low over the sand, afraid of the pointer and of shots.
  const scare = toWorld(pointer.x, pointer.y);
  const lead = {
    x: shown.x + Math.cos(now * 0.00021) * (W / shown.scale) * 0.42,
    y: shown.y + Math.sin(now * 0.00034) * (H / shown.scale) * 0.4,
  };
  for (const [i, f] of fish.entries()) {
    let ax = (lead.x + Math.sin(i * 2.4) * 62 - f.x) * 0.7,
      ay = (lead.y + Math.cos(i * 1.9) * 46 - f.y) * 0.7;
    for (const other of fish) {
      const dx = f.x - other.x,
        dy = f.y - other.y,
        d = Math.hypot(dx, dy);
      if (other === f || d > 17) continue;
      ax += (dx / (d || 1)) * (17 - d) * 14;
      ay += (dy / (d || 1)) * (17 - d) * 14;
    }
    for (const s of [scare, ...shots]) {
      const dx = f.x - s.x,
        dy = f.y - s.y,
        d = Math.hypot(dx, dy) || 1;
      if (d < 75) {
        ax += (dx / d) * 1500;
        ay += (dy / d) * 1500;
      }
    }
    f.vx = (f.vx + ax * step) * Math.exp(-1.1 * step);
    f.vy = (f.vy + ay * step) * Math.exp(-1.1 * step);
    const v = Math.hypot(f.vx, f.vy) || 1,
      top = Math.min(1, 230 / v);
    f.x += f.vx * top * step;
    f.y += f.vy * top * step;
    if (Math.hypot(f.x - shown.x, f.y - shown.y) > (1.4 * W) / shown.scale) {
      f.x = lead.x - W / shown.scale;
      f.y = lead.y;
    }
    const p = toScreen(f.x, f.y),
      l = (6 + (i % 3) * 1.4) * shown.scale,
      a = Math.atan2(f.vy, f.vx),
      wag = Math.sin(now * (0.012 + Math.min(v, 200) * 0.00006) + i * 2) * l;
    // Seen from above, like everything here: a slim back, two fins and a tail that beats.
    const shape = () => {
      ctx.beginPath();
      ctx.moveTo(l, 0);
      ctx.bezierCurveTo(l * 0.8, -l * 0.42, l * 0.1, -l * 0.4, -l * 0.6, wag * 0.06);
      ctx.quadraticCurveTo(-l * 0.9, wag * 0.1 - l * 0.08, -l * 1.4, wag * 0.4);
      ctx.quadraticCurveTo(-l * 0.9, wag * 0.22 + l * 0.08, -l * 0.6, wag * 0.14);
      ctx.bezierCurveTo(l * 0.1, l * 0.4, l * 0.8, l * 0.42, l, 0);
      ctx.moveTo(l * 0.4, -l * 0.2);
      ctx.lineTo(-l * 0.05, -l * 0.5);
      ctx.lineTo(l * 0.05, -l * 0.18);
      ctx.moveTo(l * 0.4, l * 0.2);
      ctx.lineTo(-l * 0.05, l * 0.5);
      ctx.lineTo(l * 0.05, l * 0.18);
    };
    const [side, back] = [
      ['#d59a55', '#8f5524'],
      ['#c8d3c4', '#6d8583'],
      ['#cf8b4c', '#7f4620'],
    ][i % 3] as [string, string];
    ctx.save();
    ctx.translate(p.x + 6 * shown.scale, p.y + 8 * shown.scale);
    ctx.rotate(a);
    ctx.fillStyle = 'rgb(3 34 46 / 0.2)';
    shape();
    ctx.fill();
    ctx.restore();
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(a);
    ctx.globalAlpha = 0.9 * mix(0.35, 1, cam.light);
    ctx.fillStyle = side;
    shape();
    ctx.fill();
    ctx.strokeStyle = back;
    ctx.lineCap = 'round';
    ctx.lineWidth = l * 0.13;
    ctx.beginPath();
    ctx.moveTo(l * 0.72, 0);
    ctx.quadraticCurveTo(0, 0, -l * 0.7, wag * 0.1);
    ctx.stroke();
    ctx.restore();
  }

  ctx = over;

  if ($('#p-enemies').classList.contains('near')) {
    const den = spot('enemies');
    for (const [i, l] of lurkers.entries()) {
      l.gone -= step;
      const t = l.turn + now * 0.00009 * (reduced ? 0 : 1),
        rx = (W / shown.scale) * (0.35 + (i % 2) * 0.04),
        ry = (H / shown.scale) * (0.36 + (i % 2) * 0.05);
      l.x = den.x + Math.cos(t) * rx;
      l.y = den.y + Math.sin(t) * ry;
      l.shown = mix(l.shown, i < sources * 3 && l.gone <= 0 ? 1 : 0, 1 - Math.exp(-2.5 * step));
      if (l.shown < 0.02) continue;
      const p = toScreen(l.x, l.y),
        s = l.size * shown.scale * (0.8 + 0.2 * l.shown);
      ctx.save();
      ctx.globalAlpha = 0.72 * l.shown;
      ctx.translate(p.x, p.y);
      ctx.rotate(Math.atan2(Math.cos(t) * ry, -Math.sin(t) * rx));
      ctx.drawImage(made[`${l.art}-deep`]!, -s / 2, -s / 2, s, s);
      ctx.restore();
    }
  }

  for (let i = foes.length - 1; i >= 0; i--) {
    const f = foes[i]!;
    f.a = mix(f.a, Math.atan2(tank.y - f.y, tank.x - f.x), 0.05);
    if (here === 'home') {
      // Set free from a bubble: it makes off.
      f.a = f.a + Math.PI;
      f.x += Math.cos(f.a) * 190 * step;
      f.y += Math.sin(f.a) * 190 * step;
      if (Math.hypot(f.x - shown.x, f.y - shown.y) > W / shown.scale) foes.splice(i, 1);
      drawTank(f.art, f.x, f.y, f.a, 46, true);
      f.a -= Math.PI;
      continue;
    }
    f.x += Math.cos(now * 0.0006 + i * 2) * 22 * step;
    f.y += Math.sin(now * 0.0007 + i) * 22 * step;
    f.hit *= Math.exp(-8 * step);
    drawTank(f.art, f.x, f.y, f.a, 92 * (1 + f.hit * 0.12), true);
  }
  if (here === 'home' || here === 'game' || here === 'arena') {
    const back = tank.kick * 9;
    const seat = tankSeat(),
      away = clamp(Math.hypot(tank.x - seat.x, tank.y - seat.y) / 60),
      size = here !== 'home' ? 118 : mix((178 * foam.scale) / base, 118, away);
    drawTank(
      'manta',
      tank.x - Math.cos(tank.angle) * back,
      tank.y - Math.sin(tank.angle) * back,
      tank.angle,
      flight && here === 'game' ? 115 : size,
    );
    // Inside Play it lies in dark water: a second, adding pass lets its films light up.
    if (here === 'home') {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 0.4 * (1 - away);
      const p = toScreen(
          tank.x - Math.cos(tank.angle) * back,
          tank.y - Math.sin(tank.angle) * back,
        ),
        s = size * shown.scale;
      ctx.translate(p.x, p.y);
      ctx.rotate(tank.angle);
      ctx.drawImage(art.manta!, -s / 2, -s / 2, s, s);
      ctx.restore();
    }
  }
  const bench = spot('editor');
  if (here === 'editor' || $('#p-editor').classList.contains('near'))
    drawTank('crab-fortress', bench.x, bench.y - 18, -Math.PI / 2, W > 760 ? 190 : 130);

  for (let i = shots.length - 1; i >= 0; i--) {
    const s = shots[i]!;
    s.age += step;
    s.x += s.vx * step;
    s.y += s.vy * step;
    const p = toScreen(s.x, s.y);
    drawBubble(p.x, p.y, 9 * shown.scale);
    ctx.fillStyle = 'rgb(220 250 255 / 0.85)';
    ctx.beginPath();
    ctx.arc(p.x, p.y, 3.6 * shown.scale, 0, 7);
    ctx.fill();
    let spent = popAt(p.x, p.y, 4) || s.age > 1.5;
    for (let j = foes.length - 1; j >= 0 && !spent; j--) {
      const f = foes[j]!;
      if (Math.hypot(f.x - s.x, f.y - s.y) > 34) continue;
      spent = true;
      f.hit = 1;
      burst(p.x, p.y, 12);
      if (--f.life <= 0) {
        const q = toScreen(f.x, f.y);
        burst(q.x, q.y, 60);
        countPop(q.x, q.y);
        foes.splice(j, 1);
        if (here === 'game') setTimeout(() => here === 'game' && spawn(), 1500);
      }
    }
    if (spent) shots.splice(i, 1);
  }

  drawTitle(step);

  const want = W < 760 ? 7 : 13;
  if (loose.length < want && Math.random() < 0.04) addLoose();
  for (let i = loose.length - 1; i >= 0; i--) {
    const b = loose[i]!;
    // Seen from above, a rising bubble grows.
    b.r = Math.min(b.max, b.r + step * (2 + b.max * 0.09));
    b.x += (b.vx + Math.sin(now * 0.0008 + b.seed) * 7) * step;
    b.y += (b.vy + Math.cos(now * 0.0009 + b.seed) * 7) * step;
    const p = looseAt(b),
      dx = p.x - pointer.x,
      dy = p.y - pointer.y,
      d = Math.hypot(dx, dy) || 1;
    if (pointer.inside && d < p.r + 60) {
      b.vx += (dx / d) * 26 * step;
      b.vy += (dy / d) * 26 * step;
    }
    // Round what is there to read or press, never over it.
    const stuck = flight ? null : inTheWay(p.x, p.y, p.r);
    if (stuck) {
      const push = Math.min(stuck.deep, 60) * 3.2 * step;
      b.x += (stuck.x * push) / shown.scale;
      b.y += (stuck.y * push) / shown.scale;
      b.vx = b.vx * 0.96 + stuck.x * 0.5;
      b.vy = b.vy * 0.96 + stuck.y * 0.5;
    }
    if (p.x < -W * 0.6 || p.x > W * 1.6 || p.y < -H * 0.6 || p.y > H * 1.6) {
      loose.splice(i, 1);
      continue;
    }
    const w = Math.sin(now * 0.003 + b.seed) * 0.025;
    if (b.rider) {
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(now * 0.0006 + b.seed);
      ctx.drawImage(made[`${b.rider}-foe`]!, -p.r * 0.62, -p.r * 0.62, p.r * 1.24, p.r * 1.24);
      ctx.restore();
    }
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.scale(1 + w, 1 - w);
    drawBubble(0, 0, p.r, b.rider ? 'pink' : 'blue');
    ctx.restore();
  }

  for (let i = rings.length - 1; i >= 0; i--) {
    const r = rings[i]!;
    r.age += dt;
    const k = r.age / 0.28;
    if (k >= 1) rings.splice(i, 1);
    else {
      ctx.strokeStyle = `rgb(235 252 255 / ${0.75 * (1 - k)})`;
      ctx.lineWidth = 3 * (1 - k) + 0.5;
      ctx.beginPath();
      ctx.arc(r.x, r.y, r.r * (1 + k * 0.35), 0, 7);
      ctx.stroke();
    }
  }
  for (let i = drops.length - 1; i >= 0; i--) {
    const d = drops[i]!;
    d.age += dt;
    d.x += d.vx * dt;
    d.y += d.vy * dt;
    d.vx *= Math.exp(-4 * dt);
    d.vy *= Math.exp(-4 * dt);
    const k = d.age / 0.7;
    if (k >= 1) drops.splice(i, 1);
    else drawBubble(d.x, d.y, d.r * (1 - k * k) + 0.4);
  }
  for (let i = streaks.length - 1; i >= 0; i--) {
    const s = streaks[i]!;
    s.age += dt;
    if (s.age < 0) continue;
    s.x += s.vx * dt;
    s.y += s.vy * dt;
    ctx.save();
    ctx.globalAlpha = 0.75 * (1 - clamp(s.age / 1.1));
    ctx.translate(s.x, s.y);
    ctx.rotate(Math.atan2(s.vy, s.vx));
    ctx.scale(1.25, 0.9);
    drawBubble(0, 0, s.r);
    ctx.restore();
    if (s.age > 1.1) streaks.splice(i, 1);
  }

  const since = now - comboAt;
  if (combo > 1 && since < 900) {
    ctx.globalAlpha = 1 - since / 900;
    ctx.font = `800 ${22 + Math.min(combo, 12) * 3}px "M PLUS Rounded 1c", sans-serif`;
    ctx.textAlign = 'center';
    ctx.lineWidth = 5;
    ctx.strokeStyle = 'rgb(3 34 46 / 0.75)';
    ctx.fillStyle = '#ffdc85';
    const y = comboPlace.y - 26 - since * 0.04;
    ctx.strokeText(`×${combo}`, comboPlace.x, y);
    ctx.fillText(`×${combo}`, comboPlace.x, y);
    ctx.globalAlpha = 1;
  }
}
function drawMap() {
  const c = $<HTMLCanvasElement>('#mini').getContext('2d')!;
  c.clearRect(0, 0, 260, 260);
  const dot = (x: number, y: number, r: number, colour: string) => {
    c.fillStyle = colour;
    c.beginPath();
    c.arc(130 + x * 0.26, 130 + y * 0.26, r, 0, 7);
    c.fill();
  };
  c.strokeStyle = 'rgb(200 240 255 / 0.45)';
  c.lineWidth = 2;
  for (const [x, y] of [
    [0, 0],
    [-226, 0],
    [226, 0],
    [0, -226],
    [0, 226],
  ] as const) {
    c.beginPath();
    c.arc(130 + x, 130 + y, 110, 0, 7);
    c.stroke();
  }
  for (const f of foes) dot(f.x, f.y, 7, '#ff6d86');
  dot(tank.x, tank.y, 9, '#ffffff');
}

/** The widest strip the reef ever left uncovered, pixels (check.ts reads it). */
let worstBare = 0;
let last = performance.now(),
  frames = 0,
  counted = last;
function frame(now: number) {
  const dt = clamp((now - last) / 1000, 0, 0.05);
  last = now;
  blown = Math.min(1, blown + dt * 0.75);
  moveCamera(now);
  drive(dt);
  const s = shown.scale,
    width = Math.ceil(W / s),
    height = Math.ceil(H / s);
  layer.scale.set(s);
  const placed = [...fields].map(([name, field]) => ({
    name,
    field,
    transform: {
      x: W / 2 / s + spot(name).x - shown.x,
      y: H / 2 / s + spot(name).y - shown.y,
      scale: PLACES[name].clear,
      alpha: 1,
    },
  }));
  reef.update(
    { rootX: 0, rootY: 0, width, height },
    { x: W / 2 / s - shown.x, y: H / 2 / s - shown.y },
    cam.light,
    false,
    placed,
    reduced,
  );
  // The picture's size changes on every frame of a zoom. Pixi leaves a texture's frame as it was when
  // the pixel count stays the same, and a sprite only takes a new size with its texture: do both.
  const shownReef = reef.root.children[0] as Sprite,
    texture = shownReef.texture;
  texture.update();
  shownReef.texture = Texture.EMPTY;
  shownReef.texture = texture;
  const bare = Math.max(W - shownReef.width * s, H - shownReef.height * s);
  worstBare = Math.max(worstBare, bare);
  Object.assign(window, { worstBare });
  walls.update(
    placed.filter(({ name }) => PLACES[name].ring),
    now / 1000,
    undefined,
    {
      time: reduced ? 0 : now / 1000,
    },
  );
  renderer.render({ container: stage });
  placeScreens();
  if ($('#p-home').classList.contains('near') || here === 'game') moveMenu(dt, now);
  const lump = homeMove();
  menuPaint.draw(foam, lump.x, lump.y, lump.s, pixels(), now);
  drawLife(now, dt);
  if (paused) drawPause(dt, now);
  if (here === 'game') drawMap();
  skins.step(dt, now);
  frames++;
  if (now - counted > 1000) {
    $('#fps').textContent = String(Math.round((frames * 1000) / (now - counted)));
    frames = 0;
    counted = now;
  }
  requestAnimationFrame(frame);
}

const [pictures, strip] = await Promise.all([
  loadReefSteps(),
  loadPicture(ARENA_FILM_FILE, { addressModeU: 'repeat', addressModeV: 'clamp-to-edge' }),
  Promise.race([
    document.fonts.load('800 186px "M PLUS Rounded 1c"', 'soap tank'),
    new Promise((done) => setTimeout(done, 2500)),
  ]),
  ...[...Object.values(films), ...Object.values(rims), ...Object.values(art)].map((image) =>
    image.decode(),
  ),
]);
reef.setKeys(pictures);
walls.setStrip(strip);
bake();
packTitle();
resize();
if (query.has('still')) foam.settle();
Object.assign(shown, { x: cam.x, y: cam.y, scale: base * cam.zoom });
go((query.get('place') as PlaceName) ?? 'home', true);
moveCamera(performance.now());
keepClear();
for (let i = 0; i < (W < 760 ? 7 : 13); i++) addLoose(true);
if (query.has('paused')) setPaused(true);
if (query.has('dev')) $('#dev-open').click();
Object.assign(window, { ready: true, go });
requestAnimationFrame(frame);
