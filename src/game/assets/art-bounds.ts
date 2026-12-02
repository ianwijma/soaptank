import type { ArtMatrix, Bounds } from '../core/art/art-types';

type Matrix = ArtMatrix;
export const identity: Matrix = { a: 1, b: 0, c: 0, d: 1, tx: 0, ty: 0 };
export function union(bounds: Bounds[]): Bounds {
  if (!bounds.length) return { x: 0, y: 0, width: 1, height: 1 };
  const x = Math.min(...bounds.map((b) => b.x)),
    y = Math.min(...bounds.map((b) => b.y));
  return {
    x,
    y,
    width: Math.max(...bounds.map((b) => b.x + b.width)) - x,
    height: Math.max(...bounds.map((b) => b.y + b.height)) - y,
  };
}
export function intersect(a: Bounds, b: Bounds): Bounds {
  const x = Math.max(a.x, b.x),
    y = Math.max(a.y, b.y);
  return {
    x,
    y,
    width: Math.max(0, Math.min(a.x + a.width, b.x + b.width) - x),
    height: Math.max(0, Math.min(a.y + a.height, b.y + b.height) - y),
  };
}
export function transformBounds(b: Bounds, m: Matrix): Bounds {
  const ps = [
    [b.x, b.y],
    [b.x + b.width, b.y],
    [b.x, b.y + b.height],
    [b.x + b.width, b.y + b.height],
  ].map(([x, y]) => ({ x: x * m.a + y * m.c + m.tx / 20, y: x * m.b + y * m.d + m.ty / 20 }));
  const x = Math.min(...ps.map((p) => p.x)),
    y = Math.min(...ps.map((p) => p.y));
  return {
    x,
    y,
    width: Math.max(...ps.map((p) => p.x)) - x,
    height: Math.max(...ps.map((p) => p.y)) - y,
  };
}
export function matrixAttr(m: Matrix) {
  return `matrix(${m.a} ${m.b} ${m.c} ${m.d} ${m.tx / 20} ${m.ty / 20})`;
}
