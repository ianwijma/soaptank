// The photoreal test's pictures (docs/photoreal-test-spec.md, section 6). They are served from
// `public/photoreal/` and fetched only here, so only with the switch on: the service worker's
// precache list holds the build's own files, not `public/`, so nothing of this is downloaded
// without the switch. Made by the scripts in `design/photoreal-lab/ingame/`.

import { ImageSource, type TextureSourceOptions } from 'pixi.js';
import { REEF_KEYS } from './reef-keys';

/** Where the pictures are served. */
export const PHOTOREAL_ASSET_BASE = '/photoreal/';

/** The reef key images, shallow (light 1) first. */
export const REEF_KEY_FILES = Array.from({ length: REEF_KEYS }, (_, i) => `reef-${i}.webp`);
/** The giant arena bubble's film strip. */
export const ARENA_FILM_FILE = 'arena-film.webp';

/** The bubble atlas (film and rim sprites of route A, the gun collars of both routes) and its frames. */
export const BUBBLE_ATLAS_FILE = 'bubbles.webp';
export const BUBBLE_ATLAS_FRAMES = 'bubbles.json';

/** The atlas's frame map: pixel rectangles and the bake radius of each frame. */
export interface BubbleAtlasFrames {
  classes: number[];
  frames: Record<string, { x: number; y: number; w: number; h: number; r: number }>;
}

/** Fetches the atlas's frame map. */
export async function loadBubbleFrames(): Promise<BubbleAtlasFrames> {
  const response = await fetch(PHOTOREAL_ASSET_BASE + BUBBLE_ATLAS_FRAMES);
  if (!response.ok)
    throw new Error(`photoreal: ${BUBBLE_ATLAS_FRAMES} answered ${response.status}`);
  return (await response.json()) as BubbleAtlasFrames;
}

/** A picture as uploaded, with its mean colour (straight RGB, 0..1). */
export interface LoadedPicture {
  source: ImageSource;
  mean: [number, number, number];
}

/** The mean colour of a picture, read from a small copy of it. */
function meanColour(bitmap: ImageBitmap): [number, number, number] {
  const side = 16;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = side;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) return [0, 0, 0];
  context.drawImage(bitmap, 0, 0, side, side);
  const data = context.getImageData(0, 0, side, side).data;
  const sum = [0, 0, 0];
  for (let i = 0; i < data.length; i += 4) for (let c = 0; c < 3; c++) sum[c]! += data[i + c]!;
  const n = (data.length / 4) * 255;
  return [sum[0]! / n, sum[1]! / n, sum[2]! / n];
}

/** Fetches and decodes one picture into a texture source with the given sampling. */
export async function loadPicture(
  file: string,
  style: Pick<TextureSourceOptions, 'addressModeU' | 'addressModeV' | 'autoGenerateMipmaps'>,
): Promise<LoadedPicture> {
  const response = await fetch(PHOTOREAL_ASSET_BASE + file);
  if (!response.ok) throw new Error(`photoreal: ${file} answered ${response.status}`);
  const bitmap = await createImageBitmap(await response.blob());
  const mean = meanColour(bitmap);
  const source = new ImageSource({
    resource: bitmap,
    scaleMode: 'linear',
    mipmapFilter: 'linear',
    ...style,
  });
  return { source, mean };
}
