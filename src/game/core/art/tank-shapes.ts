import type { Tank, TankPart } from '../types';
import { rotate } from '../math';
import { partById } from '../../data/catalog';
import { protectionRadius } from '../protection-size';
import type { ArtClip } from './art-clip';
import type { ArtLibrary } from './art-library';
import type { DisplayPlacement } from './art-types';
import {
  CONTACT_IDENTITY,
  contactTransform,
  descendContact,
  type ContactMatrix,
} from './contact-transform';
import { scriptBounds } from './projectile-bounds';
import type { PoseStore } from './pose-store';
import { tankScriptBounds } from './tank-bounds';

/*
 * The numeric tank shapes: what a tank touches, how wide it is and how large its shield is.
 * Everything comes from the timeline numbers and the animation poses; no drawn artwork and no
 * zoom. The same functions answer in a browser, in a test and on a server.
 */

/** Whether a point in the clip's own space touches any leaf below it, honoring clip masks. */
export function hitClip(
  art: ArtLibrary,
  clip: ArtClip,
  x: number,
  y: number,
  inverse: ContactMatrix = CONTACT_IDENTITY,
): boolean {
  const geometric = art.leafContact(clip.id, x, y);
  if (geometric !== undefined) return geometric;
  const hit = (p: DisplayPlacement) => {
    const child = clip.children.get(p.depth)?.clip;
    if (!child) return false;
    const m = p.matrix,
      det = m.a * m.d - m.b * m.c,
      childInverse = descendContact(inverse, m);
    if (!childInverse) return false;
    const dx = x - m.tx / 20,
      dy = y - m.ty / 20;
    return hitClip(
      art,
      child,
      (m.d * dx - m.c * dy) / det,
      (-m.b * dx + m.a * dy) / det,
      childInverse,
    );
  };
  const masks: DisplayPlacement[] = [];
  for (const p of clip.placements) {
    if (p.clipDepth !== undefined) {
      masks.push(p);
      continue;
    }
    if (masks.some((mask) => p.depth > mask.depth && p.depth <= mask.clipDepth! && !hit(mask)))
      continue;
    if (hit(p)) return true;
  }
  return false;
}

/** Whether a field point touches one mounted part of the tank. */
export function hitPart(poses: PoseStore, t: Tank, p: TankPart, x: number, y: number) {
  if (t.removedParts.has(p.key) || !t.displayChildren.includes(`part:${p.key}`)) return false;
  const pt = rotate({ x: x - t.x, y: y - t.y }, -t.rotation);
  const gun = t.guns.find((g) => g.part.key === p.key);
  const tankInverse = descendContact(CONTACT_IDENTITY, contactTransform(t.rotation));
  const inverse =
    tankInverse && descendContact(tankInverse, contactTransform(gun?.angle ?? p.rotation, p.scale));
  if (!inverse) return false;
  const local = rotate(
    { x: (pt.x - p.x) / p.scale, y: (pt.y - p.y) / p.scale },
    -(gun?.angle ?? p.rotation),
  );
  if (!poses.art.hasPartTimeline(p.type)) return false;
  return hitClip(poses.art, poses.partClip(t, p), local.x, local.y, inverse);
}

/** Shield films, shield clips and the forcefield, in the tank's own space. */
export function hitAttachments(
  poses: PoseStore,
  tank: Tank,
  x: number,
  y: number,
  inverse: ContactMatrix,
) {
  const film = tank.displayChildren.includes('shield-film');
  const diameter = !film
    ? 0
    : tank.side === 'player'
      ? (tank.shieldDiameter ?? tankProtectionRadius(poses, tank) * 2)
      : tank.radius * 2;
  for (const clip of tank.shieldClips) {
    if (!tank.displayChildren.includes(clip.key)) continue;
    if (
      clip.kind === 'film' &&
      Math.hypot(x, y) <= (Number.isNaN(clip.diameter) ? 130 : clip.diameter) / 2
    )
      return true;
  }
  if (film && Math.hypot(x, y) <= (Number.isNaN(diameter) ? 130 : diameter) / 2) return true;
  if (
    tank.forcefieldAttached &&
    tank.displayChildren.includes('forcefield') &&
    tank.design.parts.some((part) => part.type === 5005)
  ) {
    const maskHit = tank.design.parts.some((part) => {
      const point = rotate(
        { x: (x - part.x) / part.scale, y: (y - part.y) / part.scale },
        -part.rotation,
      );
      const childInverse = descendContact(inverse, contactTransform(part.rotation, part.scale));
      return (
        !!childInverse &&
        hitClip(poses.art, poses.forcefieldPartClip(tank, part), point.x, point.y, childInverse)
      );
    });
    if (maskHit) {
      const diameter = poses.forcefieldRadius(tank) * 2.1;
      return Math.hypot(x, y) <= (Number.isNaN(diameter) ? 130 : diameter) / 2;
    }
  }
  return false;
}

/** Whether a field point touches the tank: any part, shield or forcefield. */
export function hitTest(poses: PoseStore, t: Tank, x: number, y: number) {
  if (!t.displayChildren.length) return false;
  const inverse = descendContact(CONTACT_IDENTITY, contactTransform(t.rotation));
  if (!inverse) return false;
  for (const p of t.design.parts) {
    if (hitPart(poses, t, p, x, y)) return true;
  }
  const local = rotate({ x: x - t.x, y: y - t.y }, -t.rotation);
  return hitAttachments(poses, t, local.x, local.y, inverse);
}

/** Script bounds of one part at its pose, rotated and scaled, without its position. */
export function partSize(
  art: ArtLibrary,
  tank: Tank,
  part: TankPart,
  pose?: ArtClip,
  clone = false,
) {
  const angle =
    ((clone
      ? part.rotation
      : (tank.guns.find((g) => g.part.key === part.key)?.angle ?? part.rotation)) *
      Math.PI) /
    180;
  const matrix = {
    a: Math.cos(angle) * part.scale,
    b: Math.sin(angle) * part.scale,
    c: -Math.sin(angle) * part.scale,
    d: Math.cos(angle) * part.scale,
    tx: 0,
    ty: 0,
  };
  if (!art.hasPartTimeline(part.type)) return { width: 0, height: 0 };
  const bounds = scriptBounds(
    art,
    partById(part.type)!.symbol,
    pose?.age ?? 1,
    matrix,
    undefined,
    [],
    0,
    pose,
  );
  return { width: bounds?.width ?? 0, height: bounds?.height ?? 0 };
}

/** The radius of the player's shield: the farthest part plus its size. */
export function tankProtectionRadius(poses: PoseStore, tank: Tank) {
  return protectionRadius(
    tank.design.parts
      .filter((p) => !tank.removedParts.has(p.key))
      .map((p) => ({
        x: p.x,
        y: p.y,
        ...partSize(
          poses.art,
          tank,
          p,
          poses.art.hasPartTimeline(p.type) ? poses.partClip(tank, p) : undefined,
        ),
      })),
  );
}

/** Script bounds of everything the tank displays: parts, status marks, shields, forcefield. */
export function tankDisplayBounds(poses: PoseStore, tank: Tank) {
  return tankScriptBounds(tank, poses.art, {
    part: (t, p) => (poses.art.hasPartTimeline(p.type) ? poses.partClip(t, p) : undefined),
    status: (t, i) => poses.statusClip(t, i),
    infection: (t) => poses.infectionClip(t),
    forcefieldPart: (t, p) => poses.forcefieldPartClip(t, p),
    forcefieldRadius: (t) => poses.forcefieldRadius(t),
    protectionRadius: (t) => tankProtectionRadius(poses, t),
  });
}

export const tankDisplayWidth = (poses: PoseStore, tank: Tank) =>
  tankDisplayBounds(poses, tank)?.width ?? 0;

/**
 * The four `World` hooks over one pose store. For callers that still bind them; the next
 * change makes these the World's own defaults.
 */
export function shapeHooks(poses: PoseStore) {
  return {
    hitTest: (t: Tank, x: number, y: number) => hitTest(poses, t, x, y),
    hitPart: (t: Tank, p: TankPart, x: number, y: number) => hitPart(poses, t, p, x, y),
    protectionRadius: (t: Tank) => tankProtectionRadius(poses, t),
    displayWidth: (t: Tank) => tankDisplayWidth(poses, t),
  };
}
