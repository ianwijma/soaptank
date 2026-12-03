import { PARTS } from '../data/catalog';
import partTimelines from '../data/part-timelines.json';
import { partSnapshot } from './part-snapshot';
import { partArt, partLeaf } from './part-art';
import { emptyRaster } from './raster';
import type { Raster } from './raster';
import { runLoadSteps, type LoadPacer, type LoadStep } from './load-steps';
import type { AssetPack } from './asset-pack';

/** The pack's maps that only the recipe writes and only the pack reads. */
export interface StandInArtStore {
  positivePosters: Map<number, Raster>;
}

/** One step per leaf shape, drawn into `into` at `scale` (the base scale when none is given). */
function leafSteps(into: Map<number, Raster>, scale?: number): LoadStep[] {
  return partTimelines.shapes.map(({ id, bounds: b }) => ({
    label: 'Drawing bubbles',
    run() {
      const raster = partLeaf(
        id,
        {
          x: b.xMin / 20,
          y: b.yMin / 20,
          width: (b.xMax - b.xMin) / 20,
          height: (b.yMax - b.yMin) / 20,
        },
        scale,
      );
      if (raster) into.set(id, raster);
    },
  }));
}

/** The leaf shapes alone at another scale: what a main-game artwork bucket holds. */
export function drawLeafArt(
  into: Map<number, Raster>,
  scale: number,
  pacer?: LoadPacer,
  stop?: () => boolean,
): Promise<number> {
  return runLoadSteps(leafSteps(into, scale), () => {}, pacer, stop);
}

/** The stand-in artwork recipe: which leaf shapes and which part posters are drawn, in which
 * order. The drawing itself is `part-art.ts`, `svg-compose.ts` and `raster.ts`; the results go
 * into the pack. */
export async function drawStandInArt(
  pack: AssetPack,
  store: StandInArtStore,
  onProgress: (n: number, label: string) => void,
  pacer?: LoadPacer,
): Promise<void> {
  // One step per leaf shape and one per part; the total is known before any is drawn. The bar
  // moves by steps, so the drawing yields between them whenever its time budget is used up.
  const steps: LoadStep[] = [
    ...leafSteps(pack.leaves),
    ...PARTS.map((part) => ({
      label: 'Drawing bubbles',
      async run() {
        if (part.id < 2000) {
          const pose = partSnapshot(part, pack),
            poster = await pack.rasterClip(pose);
          if (!poster && pose.placements.length)
            throw new Error(`No procedural body poster for ${part.id}.`);
          pack.frames.set(part.id, [poster ?? emptyRaster()]);
          const positive = partSnapshot(part, pack, 'poster', 1);
          if (positive.frame !== pose.frame) {
            const variant = await pack.rasterClip(positive);
            if (variant) store.positivePosters.set(part.id, variant);
          }
        } else pack.frames.set(part.id, [partArt(part.id)]);
      },
    })),
  ];
  await runLoadSteps(steps, onProgress, pacer);
}
