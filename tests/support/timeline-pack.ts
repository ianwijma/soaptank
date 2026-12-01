import { AssetPack } from '../../src/game/assets/asset-pack';
import type { SpriteInfo } from '../../src/game/core/art/art-types';
import { ArtLibrary } from '../../src/game/core/art/art-library';
import metadata from '../../src/game/data/part-timelines.json';

/** An asset pack that knows only the part timelines, without attachment art or leaf bounds. */
export function timelinePack() {
  return new AssetPack(
    new ArtLibrary({
      sprites: new Map((metadata.sprites as SpriteInfo[]).map((s) => [s.id, s])),
    }),
  );
}
