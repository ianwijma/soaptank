import { partById } from '../../data/catalog';
import partTimelines from '../../data/part-timelines.json';
import attachmentGeometry from '../../data/attachment-geometry.json';
import type { Bounds, DisplayPlacement, SpriteInfo } from './art-types';
import type { ClipSource } from './art-clip';
import { DisplayListCache } from './display-list';
import { leafContact as authoredLeafContact } from './leaf-contact';
import type { ScriptBoundsSource } from './projectile-bounds';

/** A shape's declared extent in twips (1/20 pixel), strokes included. */
export interface ShapeInfo {
  id?: number;
  bounds?: { xMin: number; yMin: number; xMax: number; yMax: number };
}
export interface ArtLibraryData {
  sprites?: ReadonlyMap<number, SpriteInfo>;
  shapes?: ReadonlyMap<number, ShapeInfo>;
  /** Replaces the authored leaf shapes; tests use it for synthetic leaves. */
  leafContact?: (id: number, x: number, y: number) => boolean | undefined;
}

/**
 * The shared, unchanging numbers behind every pose and shape: sprite timelines, shape bounds,
 * display lists and leaf contact. Holds no per-tank state, so one library serves every
 * world and every asset pack. Pure data: no DOM, canvas or Pixi.
 */
export class ArtLibrary implements ClipSource, ScriptBoundsSource {
  readonly sprites: ReadonlyMap<number, SpriteInfo>;
  readonly shapes: ReadonlyMap<number, ShapeInfo>;
  private displayCache = new DisplayListCache();
  readonly leafContact: (id: number, x: number, y: number) => boolean | undefined;
  constructor(data: ArtLibraryData = {}) {
    this.sprites = data.sprites ?? new Map();
    this.shapes = data.shapes ?? new Map();
    this.leafContact = data.leafContact ?? authoredLeafContact;
  }
  /** The library built from the part timelines and the attachment geometry in `src/game/data`. */
  static fromData() {
    const sprites = new Map(partTimelines.sprites.map((s) => [s.id, s as SpriteInfo])),
      shapes = new Map<number, ShapeInfo>(partTimelines.shapes.map((s) => [s.id, s]));
    for (const sprite of attachmentGeometry.sprites) sprites.set(sprite.id, sprite as SpriteInfo);
    for (const shape of attachmentGeometry.shapes) shapes.set(shape.id, shape);
    return new ArtLibrary({ sprites, shapes });
  }
  spriteInfo(id: number) {
    return this.sprites.get(id);
  }
  /** Whether the part's timeline symbol is known. Every catalog part has one. */
  hasPartTimeline(partType: number) {
    const symbol = partById(partType)?.symbol;
    return symbol !== undefined && this.sprites.has(symbol);
  }
  displayList(id: number, age: number): DisplayPlacement[] {
    const sprite = this.sprites.get(id);
    if (!sprite) return [];
    return this.displayCache.get(sprite, age);
  }
  childAge(parentId: number, age: number, p: DisplayPlacement) {
    const count = this.sprites.get(parentId)?.frameCount ?? 1;
    const local = count === 1 ? age : ((Math.max(1, Math.floor(age)) - 1) % count) + 1;
    const phase = this.sprites.get(p.charId)?.frameCount === 40 ? (p.depth + p.charId) % 11 : 0;
    return Math.max(1, local - p.bornFrame + 1) + phase;
  }
  /** Declared bounds of a leaf shape, in twips. */
  shapeBounds(id: number) {
    return this.shapes.get(id)?.bounds;
  }
  /** Declared bounds of a leaf shape, in pixels. */
  leafBounds(id: number): Bounds | undefined {
    const rect = this.shapeBounds(id);
    return rect
      ? {
          x: rect.xMin / 20,
          y: rect.yMin / 20,
          width: (rect.xMax - rect.xMin) / 20,
          height: (rect.yMax - rect.yMin) / 20,
        }
      : undefined;
  }
  clearCache() {
    this.displayCache.clear();
  }
}

/** The library of the shipped artwork, shared by everything that reads it. */
export const catalogArt = ArtLibrary.fromData();
