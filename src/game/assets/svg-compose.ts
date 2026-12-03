import { svgMaskDefinition } from './svg-mask';
import type { Bounds, DisplayPlacement } from '../core/art/art-types';
import type { ArtClipView } from '../core/art/art-clip';
import type { ArtLibrary } from '../core/art/art-library';
import { identity, intersect, matrixAttr, transformBounds, union } from './art-bounds';
import { rasterUrl, type Raster } from './raster';

/** What the composer reads from the asset pack. Read through the object on every call. */
export interface ComposeSource {
  leaves: Map<number, Raster>;
  art: Pick<ArtLibrary, 'shapeBounds' | 'spriteInfo'>;
  displayList(id: number, age: number): DisplayPlacement[];
}

export interface Composed {
  body: string;
  bounds: Bounds;
}

export function composeSymbol(
  source: ComposeSource,
  id: number,
  frame = 1,
  seen = new Set<number>(),
  pose?: ArtClipView,
): Composed | null {
  if (seen.has(id) || seen.size > 24) return null;
  const next = new Set(seen);
  next.add(id);
  const procedural = source.leaves.get(id);
  if (procedural) {
    const b = source.art.shapeBounds(id);
    return {
      body: `<image x="${procedural.x}" y="${procedural.y}" width="${procedural.width}" height="${procedural.height}" xlink:href="${rasterUrl(procedural)}"/>`,
      bounds: b
        ? {
            x: b.xMin / 20,
            y: b.yMin / 20,
            width: (b.xMax - b.xMin) / 20,
            height: (b.yMax - b.yMin) / 20,
          }
        : procedural,
    };
  }
  if (!source.art.spriteInfo(id)) return null;
  const placements = pose?.placements ?? source.displayList(id, frame);
  const children: { body: string; bounds: Bounds }[] = [];
  const masks: { id: string; depth: number; end: number; bounds: Bounds; body: string }[] = [];
  for (const p of placements) {
    const childPose = pose?.children.get(p.depth)?.clip;
    const m = p.matrix ?? identity;
    const child = composeSymbol(source, p.charId, frame, next, childPose);
    if (!child) continue;
    if (p.clipDepth !== undefined) {
      masks.push({
        id: `mask${id}_${p.depth}_${seen.size}`,
        depth: p.depth,
        end: p.clipDepth,
        bounds: transformBounds(child.bounds, m),
        body: `<g transform="${matrixAttr(m)}">${child.body}</g>`,
      });
      continue;
    }
    let attrs = `transform="${matrixAttr(m)}"`,
      filter = '';
    if (p.color) {
      const { mult, add } = p.color;
      if (mult.slice(0, 3).every((n) => n === 1) && add.every((n) => n === 0))
        attrs += ` opacity="${mult[3]}"`;
      else {
        const fid = `cx${id}_${p.depth}_${seen.size}`;
        const values = [
          mult[0],
          0,
          0,
          0,
          add[0] / 255,
          0,
          mult[1],
          0,
          0,
          add[1] / 255,
          0,
          0,
          mult[2],
          0,
          add[2] / 255,
          0,
          0,
          0,
          mult[3],
          add[3] / 255,
        ].join(' ');
        filter = `<defs><filter id="${fid}" color-interpolation-filters="sRGB"><feColorMatrix type="matrix" values="${values}"/></filter></defs>`;
        attrs += ` filter="url(#${fid})"`;
      }
    }
    let body = `${filter}<g ${attrs}>${child.body}</g>`,
      bounds = transformBounds(child.bounds, m);
    for (const mask of masks.filter((mask) => p.depth > mask.depth && p.depth <= mask.end)) {
      body = `<g mask="url(#${mask.id})">${body}</g>`;
      bounds = intersect(bounds, mask.bounds);
    }
    if (bounds.width > 0 && bounds.height > 0) children.push({ body, bounds });
  }
  const definitions = masks.length
    ? `<defs>${masks.map((mask) => svgMaskDefinition(mask.id, mask.body, mask.bounds)).join('')}</defs>`
    : '';
  return children.length
    ? {
        body: definitions + children.map((c) => c.body).join(''),
        bounds: union(children.map((c) => c.bounds)),
      }
    : null;
}
