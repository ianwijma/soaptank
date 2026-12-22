/**
 * Makes the reef of the loading screen (decision 278) from the reef pieces the game already owns,
 * laid out by the game's own `placeReefPieces` on a sand of the shallow depth step:
 *   public/loading/reef-upright-2.webp   the sharp reef for a screen that is taller than wide
 *   public/loading/reef-wide-2.webp      the sharp reef for a wide screen
 *   src/app/loading-reef.css             the small reefs (about 40 px wide) as data addresses, so the
 *                                        first paint has a reef without a request or JavaScript
 * The brightness, blur and the dark overlay are CSS (globals.css), so they can be tuned without new
 * files. New art needs new file names (the `-2`, `VERSION` below), so caches fetch it. The sand is
 * open round the icon, as in the game's starting area (decision 289).
 *   bun tools/loading-reef.ts
 * Rerun after changing the reef pieces or the numbers below.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import { REEF_SAND_COLOURS } from '../src/game/render/photoreal/reef-colours';
import { placeReefPieces, type ReefPieceSet } from '../src/game/render/photoreal/reef-pieces';

const root = join(import.meta.dir, '..');
const pieceDir = join(root, 'public/photoreal');
const outDir = join(root, 'public/loading');

/** One picture: the part of the reef it shows (stage pixels) and how many picture pixels it has. */
interface Shape {
  name: string;
  /** The window the picture covers, in stage pixels (the stage is shown at 1x on a phone, 2x on a desktop). */
  stage: { width: number; height: number };
  pixels: { width: number; height: number };
  /** Where the reef's origin lies in the picture (stage pixels): it moves the pieces about. */
  origin: { x: number; y: number };
  /**
   * The open sand round the icon (stage pixels, the picture's own frame): the same rule the game
   * uses for its start area, where the reef thins toward the arena's middle and the floor is
   * mostly sand (decision 289).
   */
  arena: { x: number; y: number; radius: number };
  quality: number;
}

const SHAPES: Shape[] = [
  {
    name: 'upright',
    stage: { width: 430, height: 932 },
    pixels: { width: 690, height: 1496 },
    origin: { x: 40, y: 120 },
    // The icon's middle: 45 % of the height, in the middle of the width.
    arena: { x: 215, y: 419, radius: 470 },
    quality: 78,
  },
  {
    name: 'wide',
    stage: { width: 720, height: 450 },
    pixels: { width: 1600, height: 1000 },
    origin: { x: 90, y: 60 },
    arena: { x: 360, y: 202, radius: 300 },
    quality: 78,
  },
];
/** The version in the file names: `src/components/loading-pictures.ts` has the same number. */
const VERSION = 2;
/** The small reef's width in pixels. */
const SMALL_WIDTH = 40;
const SMALL_QUALITY = 45;
/** The shallow step's sand, the reef's first view. */
const SAND = REEF_SAND_COLOURS[0]!;

const hash = (x: number, y: number, salt: number) => {
  let h = (Math.imul(x, 0x27d4eb2d) ^ Math.imul(y, 0x165667b1) ^ Math.imul(salt, 0x9e3779b9)) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d) >>> 0;
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39) >>> 0;
  return ((h ^ (h >>> 15)) >>> 0) / 0x100000000;
};
const smooth = (t: number) => t * t * (3 - 2 * t);

/** Value noise at a point of a lattice (cells of one unit). */
function noise(x: number, y: number, salt: number) {
  const ix = Math.floor(x),
    iy = Math.floor(y);
  const fx = smooth(x - ix),
    fy = smooth(y - iy);
  const a = hash(ix, iy, salt),
    b = hash(ix + 1, iy, salt),
    c = hash(ix, iy + 1, salt),
    d = hash(ix + 1, iy + 1, salt);
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}

/** The sand: large soft light and dark patches between the step's two colours, and a fine grit. */
async function sand(shape: Shape) {
  const { width, height } = shape.pixels;
  const perStage = width / shape.stage.width;
  const data = Buffer.alloc(width * height * 3);
  // A patch is about 150 stage pixels across, the grit about 2.
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const sx = x / perStage + shape.origin.x,
        sy = y / perStage + shape.origin.y;
      const patch = noise(sx / 150, sy / 150, 3) * 0.65 + noise(sx / 55, sy / 55, 4) * 0.35;
      const t = smooth(Math.min(1, Math.max(0, (patch - 0.12) / 0.4)));
      // Ripples slanting across the sand, about 40 stage pixels apart, wobbling a little.
      const ripple =
        Math.sin((sx * 0.55 + sy * 0.83) / 6.4 + noise(sx / 70, sy / 70, 6) * 2.5) * 0.022;
      const grit = (hash(x, y, 5) - 0.5) * 0.05 + ripple;
      const i = (y * width + x) * 3;
      for (let c = 0; c < 3; c++) {
        const v = SAND.dark[c]! + (SAND.light[c]! - SAND.dark[c]!) * t + grit;
        data[i + c] = Math.round(Math.min(1, Math.max(0, v)) * 255);
      }
    }
  return sharp(data, { raw: { width, height, channels: 3 } });
}

/** One placed piece as a picture (rotated, scaled, tinted) and where its top left corner lies. */
async function piece(
  set: ReefPieceSet,
  placed: ReturnType<typeof placeReefPieces>[number],
  perStage: number,
  canvas: Shape['pixels'],
) {
  const info = set.pieces[placed.kind]!;
  const file = join(pieceDir, info.file);
  const meta = await sharp(file).metadata();
  const w = meta.width!,
    h = meta.height!;
  // Padded so the piece's own centre is the picture's centre: it then turns about the right point.
  const [cx, cy] = info.centre;
  const left = Math.max(0, Math.round(w - 2 * cx)),
    right = Math.max(0, Math.round(2 * cx - w)),
    top = Math.max(0, Math.round(h - 2 * cy)),
    bottom = Math.max(0, Math.round(2 * cy - h));
  const size = placed.scale * perStage;
  const padded = sharp(file)
    .ensureAlpha()
    .extend({
      left,
      right,
      top,
      bottom,
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    });
  const paddedWidth = w + left + right,
    paddedHeight = h + top + bottom;
  const buffer = await padded
    .resize(
      Math.max(1, Math.round(paddedWidth * size)),
      Math.max(1, Math.round(paddedHeight * size)),
      {
        kernel: 'lanczos3',
      },
    )
    .rotate((placed.rotation * 180) / Math.PI, { background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .linear([placed.tint[0], placed.tint[1], placed.tint[2], placed.alpha], [0, 0, 0, 0])
    .png()
    .toBuffer({ resolveWithObject: true });
  const left0 = Math.round(placed.x * perStage - buffer.info.width / 2),
    top0 = Math.round(placed.y * perStage - buffer.info.height / 2);
  // What lies past the picture's edge is cut off (the compositor takes whole pictures inside it).
  const x0 = Math.max(0, -left0),
    y0 = Math.max(0, -top0),
    x1 = Math.min(buffer.info.width, canvas.width - left0),
    y1 = Math.min(buffer.info.height, canvas.height - top0);
  if (x1 <= x0 || y1 <= y0) return null;
  const input = await sharp(buffer.data)
    .extract({ left: x0, top: y0, width: x1 - x0, height: y1 - y0 })
    .png()
    .toBuffer();
  return { input, left: left0 + x0, top: top0 + y0 };
}

async function reef(shape: Shape, set: ReefPieceSet) {
  const perStage = shape.pixels.width / shape.stage.width;
  const reach = Math.max(...set.pieces.map((p) => Math.hypot(p.centre[0], p.centre[1]))) * 1.6;
  const placed = placeReefPieces(
    set.pieces.length,
    shape.stage,
    shape.origin,
    [{ ...shape.arena, alpha: 1 }],
    reach,
  );
  const layers = [];
  for (const one of placed) {
    const layer = await piece(set, one, perStage, shape.pixels);
    if (layer) layers.push(layer);
  }
  const base = await sand(shape);
  // Composited in chunks: one call with every piece holds them all in memory at once.
  let image = await base.png().toBuffer();
  for (let i = 0; i < layers.length; i += 12)
    image = await sharp(image)
      .composite(layers.slice(i, i + 12))
      .png()
      .toBuffer();
  return { image, count: placed.length };
}

mkdirSync(outDir, { recursive: true });
const set = JSON.parse(readFileSync(join(pieceDir, 'reef-pieces.json'), 'utf8')) as ReefPieceSet;
const small: Record<string, string> = {};
for (const shape of SHAPES) {
  const { image, count } = await reef(shape, set);
  const sharpFile = await sharp(image).webp({ quality: shape.quality, effort: 6 }).toBuffer();
  writeFileSync(join(outDir, `reef-${shape.name}-${VERSION}.webp`), sharpFile);
  const smallHeight = Math.round((SMALL_WIDTH * shape.pixels.height) / shape.pixels.width);
  const smallFile = await sharp(image)
    .resize(SMALL_WIDTH, smallHeight, { kernel: 'lanczos3' })
    .webp({ quality: SMALL_QUALITY, effort: 6 })
    .toBuffer();
  small[shape.name] = `data:image/webp;base64,${smallFile.toString('base64')}`;
  console.log(
    shape.name,
    `${count} pieces`,
    `${sharpFile.length} bytes`,
    `small ${smallFile.length} bytes`,
  );
}
writeFileSync(
  join(root, 'src/app/loading-reef.css'),
  `/* Made by tools/loading-reef.ts: the loading screen's small reefs. Do not edit. */
:root {
  --loading-reef-small-upright: url('${small.upright}');
  --loading-reef-small-wide: url('${small.wide}');
}
`,
);
