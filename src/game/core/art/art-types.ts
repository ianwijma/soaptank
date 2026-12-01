import type { Rect } from '../types';

export interface Bounds extends Rect {}
export interface ArtMatrix {
  a: number;
  b: number;
  c: number;
  d: number;
  tx: number;
  ty: number;
}
type Matrix = ArtMatrix;
export interface GlowFilter {
  kind: 'glow';
  color: number[];
  blurX: number;
  blurY: number;
  strength: number;
  inner: boolean;
  knockout: boolean;
  compositeSource: boolean;
  passes: number;
}
export interface Placement {
  depth: number;
  charId?: number;
  matrix?: Matrix;
  color?: { mult: number[]; add: number[] };
  frame: number;
  remove?: boolean;
  clipDepth?: number;
  name?: string;
  ratio?: number;
  blendMode?: number;
  cacheAsBitmap?: number;
  filters?: GlowFilter[];
}
export interface DisplayPlacement extends Placement {
  charId: number;
  matrix: Matrix;
  bornFrame: number;
}
export interface SpriteInfo {
  id: number;
  frameCount: number;
  placements: Placement[];
}
