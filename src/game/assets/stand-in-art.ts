import { PARTS } from '../data/catalog';
import partTimelines from '../data/part-timelines.json';
import { partSnapshot } from './part-snapshot';
import { partArt, partLeaf } from './part-art';
import { emptyRaster } from './raster';
import type { AssetPack } from './asset-pack';

/** The stand-in artwork recipe: which leaf shapes and which part posters are drawn, in which
 * order. The drawing itself is `svg-compose.ts` and `raster.ts`; the results go into the pack. */
export async function drawStandInArt(
  pack: AssetPack,
  onProgress: (n: number, label: string) => void,
): Promise<void> {
  for (const { id, bounds: b } of partTimelines.shapes) {
    const raster = partLeaf(id, {
      x: b.xMin / 20,
      y: b.yMin / 20,
      width: (b.xMax - b.xMin) / 20,
      height: (b.yMax - b.yMin) / 20,
    });
    if (raster) pack.leaves.set(id, raster);
  }
  for (const [i, part] of PARTS.entries()) {
    if (part.id < 2000) {
      const pose = partSnapshot(part, pack),
        poster = await pack.rasterClip(pose);
      if (!poster && pose.placements.length)
        throw new Error(`No procedural body poster for ${part.id}.`);
      pack.frames.set(part.id, [poster ?? emptyRaster()]);
      const positive = partSnapshot(part, pack, 'poster', 1);
      if (positive.frame !== pose.frame) {
        const variant = await pack.rasterClip(positive);
        if (variant) pack.positivePosters.set(part.id, variant);
      }
      const classPose = partSnapshot(part, pack, 'class');
      pack.classPoses.set(part.id, classPose);
      const sample = await pack.rasterClip(classPose);
      if (sample) pack.classFrames.set(part.id, sample);
    } else pack.frames.set(part.id, [partArt(part.id)]);
    onProgress((i + 1) / PARTS.length, 'Drawing bubbles');
  }
}
