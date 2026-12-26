/*
 * Runs in the headless browser of `painter.ts`: draws tanks with the game's own picture maker.
 */
import type { TankDesign } from '../../../src/game/core/types';
import { NO_FIELD_LIGHT } from '../../../src/game/core/world-light';
import { ShaderFilm } from '../../../src/game/render/photoreal/film-shader';
import { parseGunManifest, type GunManifest } from '../../../src/game/render/photoreal/gun-cache';
import {
  frameRequest,
  stillRequest,
  type PictureMaker,
  type PictureRequest,
} from '../../../src/game/render/photoreal/picture-request';
import { createPictureMaker } from '../../../src/game/render/photoreal/thumbnail';
import { ARTWORK_SCALE } from '../../../src/game/render/sharpness';
import type { FilmTank } from '../../../src/game/render/tank-film-hook';
import { tankBubbles, type TankBubble } from '../../../src/game/render/tank-shapes';
import { paintWhenReady } from './paint-when-ready';

export interface PaintJob {
  design: TankDesign;
  /** A frame's pose; the design's first frame without it. */
  bubbles?: TankBubble[];
  /** Output pixels. */
  width: number;
  height: number;
  /** Output pixels per game px, with the tank's origin in the centre; without it, framed as a card. */
  pxPerUnit?: number;
  side: 'player' | 'enemy';
  /** The game's sand behind the tank. */
  game: boolean;
  /** The film's time in seconds: fixed, so the same command gives the same picture. */
  time: number;
}

export interface TankPainter {
  start(gunTimeoutMs?: number): Promise<void>;
  /** The largest |x| or |y| of the drawn tank from its origin, game px. */
  measure(design: TankDesign, bubbles?: TankBubble[]): Promise<number>;
  /** A PNG as base64. */
  paint(job: PaintJob): Promise<string>;
}

declare global {
  interface Window {
    tankPainter: TankPainter;
  }
}

/** The size a card asks for (`tank-preview.tsx`): a bigger picture only has more pixels. */
const CARD = 130;
/** A pixel above this alpha is part of the tank. */
const LIT = 24;
const MEASURE_SIZE = 384;
const START_TIMEOUT_MS = 60000;

// The maker always draws the player's side, and this tool may not change the game: the side is set
// on the tank on its way into the film.
let side: FilmTank['side'] = 'player';
/** Whether the last picture came through here: else its side was not set. */
let sideSet = false;
const drawTank = ShaderFilm.prototype.drawTank;
ShaderFilm.prototype.drawTank = function (this: ShaderFilm, tank, ...rest) {
  tank.side = side;
  sideSet = true;
  return drawTank.call(this, tank, ...rest);
};

let maker: PictureMaker;
let manifest: GunManifest;
let gunTimeout: number | undefined;

async function start(gunTimeoutMs?: number) {
  gunTimeout = gunTimeoutMs;
  const timeout = new Promise<never>((_, reject) =>
    setTimeout(() => reject(new Error('the picture maker did not start')), START_TIMEOUT_MS),
  );
  maker = await Promise.race([createPictureMaker(), timeout]);
  const read = parseGunManifest(await (await fetch('/photoreal/gun-models.json')).json());
  if (!read) throw new Error('gun-models.json is not a table of gun models');
  manifest = read;
}

/**
 * The maker leaves out a weapon it has no model for without a word, so that is checked first. Types
 * 6000 to 6999 are the enemy behaviours, which have no gun.
 */
function checkGuns(design: TankDesign) {
  for (const { type } of design.parts)
    if (type >= 2000 && !(type >= 6000 && type < 7000) && !(String(type) in manifest.models))
      throw new Error(`${design.name}: no gun model for part type ${type} in gun-models.json`);
}

function posed(design: TankDesign, bubbles?: TankBubble[]): PictureRequest {
  // One holder for all: the maker then keeps this tank's guns, however big, until the next one's.
  const still = { ...stillRequest(design, CARD, 1), holder: 1 };
  return bubbles ? frameRequest(still, bubbles) : still;
}

async function draw(request: PictureRequest, name: string) {
  const canvas = document.createElement('canvas');
  sideSet = false;
  await paintWhenReady(
    maker,
    canvas,
    request,
    name,
    () => new Promise((done) => setTimeout(done, 30)),
    () => performance.now(),
    gunTimeout,
  );
  if (!sideSet) throw new Error(`${name}: the picture maker no longer draws through drawTank`);
  return canvas;
}

/** The box of the lit pixels; an empty picture is an error. */
function litBox(canvas: HTMLCanvasElement, name: string) {
  const { width, height } = canvas;
  const data = canvas.getContext('2d')!.getImageData(0, 0, width, height).data;
  let minX = width,
    minY = height,
    maxX = -1,
    maxY = -1;
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      if (data[(y * width + x) * 4 + 3]! <= LIT) continue;
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
    }
  if (maxX < 0) throw new Error(`${name}: the picture came out empty`);
  return { minX, minY, maxX, maxY };
}

async function measure(design: TankDesign, bubbles?: TankBubble[]) {
  checkGuns(design);
  side = 'player';
  const circles = bubbles ?? tankBubbles(design);
  // Room for guns that reach past their bubble; doubled while something still touches the edge.
  let half =
    1.6 * Math.max(40, ...circles.map((b) => Math.max(Math.abs(b.x), Math.abs(b.y)) + b.r));
  const centre = MEASURE_SIZE / 2;
  for (let attempt = 0; attempt < 5; attempt++, half *= 2) {
    const scale = centre / half;
    const canvas = await draw(
      {
        ...posed(design, bubbles),
        width: MEASURE_SIZE,
        height: MEASURE_SIZE,
        pixelRatio: 1,
        scale,
        originX: centre,
        originY: centre,
        time: 0,
      },
      design.name,
    );
    const box = litBox(canvas, design.name);
    const last = MEASURE_SIZE - 1;
    if (box.minX > 0 && box.minY > 0 && box.maxX < last && box.maxY < last)
      return (
        Math.max(
          centre - box.minX,
          centre - box.minY,
          box.maxX + 1 - centre,
          box.maxY + 1 - centre,
        ) / scale
      );
  }
  throw new Error(`${design.name}: too large to measure`);
}

/**
 * A card is framed on the bubbles alone, so it can cut a long barrel off. Only then the tank is
 * drawn a little smaller here than on its card, and centred. Measured on a drawing with room round
 * it: the maker's own `fit` takes every gun as pointing forward.
 */
async function wholeTank(request: PictureRequest, name: string): Promise<PictureRequest> {
  const { width, height, scale, originX, originY } = request;
  const roomy = await draw(
    {
      ...request,
      width: width * 2,
      height: height * 2,
      pixelRatio: ARTWORK_SCALE,
      originX: originX + width / 2,
      originY: originY + height / 2,
      background: 'none',
    },
    name,
  );
  const box = litBox(roomy, name);
  // In the picture's own CSS pixels.
  const minX = box.minX / ARTWORK_SCALE - width / 2,
    maxX = (box.maxX + 1) / ARTWORK_SCALE - width / 2,
    minY = box.minY / ARTWORK_SCALE - height / 2,
    maxY = (box.maxY + 1) / ARTWORK_SCALE - height / 2;
  if (minX >= 0 && minY >= 0 && maxX <= width && maxY <= height) return request;
  const margin = 3,
    smaller = Math.min(
      1,
      (width - 2 * margin) / (maxX - minX),
      (height - 2 * margin) / (maxY - minY),
    );
  return {
    ...request,
    scale: scale * smaller,
    originX: width / 2 - ((minX + maxX) / 2 - originX) * smaller,
    originY: height / 2 - ((minY + maxY) / 2 - originY) * smaller,
  };
}

function scaledDown(picture: HTMLCanvasElement, width: number, height: number) {
  const small = document.createElement('canvas');
  small.width = width;
  small.height = height;
  const context = small.getContext('2d')!;
  context.imageSmoothingQuality = 'high';
  context.drawImage(picture, 0, 0, width, height);
  return small;
}

async function paint(job: PaintJob) {
  const { design } = job;
  checkGuns(design);
  side = job.side;
  // A card is never drawn below this many pixels per CSS pixel (`cardPictureScale`), and the maker
  // goes wrong far below it: a small picture is drawn larger and scaled down.
  const over = Math.max(1, Math.ceil((ARTWORK_SCALE * CARD) / Math.min(job.width, job.height)));
  const width = job.width * over,
    height = job.height * over,
    pxPerUnit = job.pxPerUnit === undefined ? undefined : job.pxPerUnit * over;
  // Drawn pixels per CSS pixel: the card is 130 CSS px in the shorter side of the picture.
  const resolution = Math.min(width, height) / CARD;
  const base = posed(design, job.bubbles);
  const cssWidth = width / resolution,
    cssHeight = height / resolution;
  // The maker rounds the canvas up to whole pixels: a quarter pixel less gives exactly `width`.
  const pixelRatio = (width - 0.25) / cssWidth;
  const size = { width: cssWidth, height: cssHeight, pixelRatio };
  const request: PictureRequest = {
    ...base,
    ...size,
    ...(pxPerUnit === undefined
      ? {
          originX: base.originX + (cssWidth - CARD) / 2,
          originY: base.originY + (cssHeight - CARD) / 2,
        }
      : { scale: pxPerUnit / resolution, originX: cssWidth / 2, originY: cssHeight / 2 }),
    time: job.time,
    ...(job.game ? { background: { ...size, offsetX: 0, offsetY: 0 }, light: NO_FIELD_LIGHT } : {}),
  };
  let picture = await draw(
    pxPerUnit === undefined ? await wholeTank(request, design.name) : request,
    design.name,
  );
  litBox(picture, design.name);
  if (job.game) {
    const sand = document.createElement('canvas');
    maker.paintSand!(sand, size);
    sand.getContext('2d')!.drawImage(picture, 0, 0);
    picture = sand;
  }
  if (picture.width !== width || picture.height !== height)
    throw new Error(`${design.name}: ${picture.width}x${picture.height}, not ${width}x${height}`);
  if (over > 1) picture = scaledDown(picture, job.width, job.height);
  return picture.toDataURL('image/png').split(',')[1]!;
}

window.tankPainter = { start, measure, paint };
