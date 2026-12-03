import type { Field, Pickup, Projectile, Tank } from '../core/types';
import type { World } from '../simulation/world';
import type { FieldSlot } from '../simulation/field-display';
import type { WorldLayerKind } from '../simulation/world-display';
import { plainTransforms, type FieldTransform, type TransformSource } from './field-transform';
import {
  CAMERA_SNAP_DISTANCE,
  MotionHistory,
  THING_SNAP_DISTANCE,
  type MotionSample,
  type Placement,
} from './motion-history';

/** Where the renderer reads a moved thing from: its blended place, and angles in the order below. */
export interface BlendedThing {
  x: number;
  y: number;
  angles: readonly number[];
}

const FIELD_SLOTS: readonly (FieldSlot | undefined)[] = [
  undefined,
  'background',
  'underMask',
  'actors',
  'life',
];
const LAYERS = ['bullet', 'top'] as const;
const slotName = (slot?: FieldSlot) => `field:${slot ?? 'root'}`;
const layerName = (kind: string) => `layer:${kind}`;

/** The matrix of a transform as a placement: translation in pixels, the 2 by 2 part as scalars. */
function transformPlacement(transform: FieldTransform, space: object): Placement {
  const m = transform.matrix!;
  return { x: m.tx / 20, y: m.ty / 20, angles: [], scalars: [m.a, m.b, m.c, m.d], space };
}
/** Tank angles in drawing order: the body, then each part (a gun's aim, else its mounting). */
export function tankAngles(t: Tank) {
  return [
    t.rotation,
    ...t.design.parts.map(
      (part) => t.guns.find((g) => g.part.key === part.key)?.angle ?? part.rotation,
    ),
  ];
}
const tankPlacement = (t: Tank, space?: object): Placement => ({
  x: t.x,
  y: t.y,
  angles: tankAngles(t),
  scalars: [],
  space,
});
const bulletPlacement = (b: Projectile, space: object): Placement => ({
  x: b.x,
  y: b.y,
  angles: [b.angle],
  scalars: [],
  space,
});
const pickupPlacement = (p: Pickup, space: object): Placement => ({
  x: p.x,
  y: p.y,
  angles: [],
  scalars: [],
  space,
});

/**
 * Reads the placements of everything the renderer blends: the field transforms (the camera), the
 * avatar transform, tanks, projectiles and pickups. Call it once after every world step and
 * every artwork-only frame, and hand the result to `MotionHistory.frame`. It only reads.
 */
export function sampleWorld(world: World): MotionSample[] {
  const samples: MotionSample[] = [];
  const plain = plainTransforms(world);
  const addTransform = (key: object, name: string, transform: FieldTransform) => {
    if (transform.matrix) samples.push([key, name, transformPlacement(transform, key)]);
  };
  for (const { field, runtime } of world.attachedFields()) {
    for (const slot of FIELD_SLOTS) addTransform(field, slotName(slot), plain.field(field, slot));
    for (const kind of LAYERS) addTransform(field, layerName(kind), plain.layer(field, kind));
    addTransform(field, layerName('bottom'), plain.bottom(field));
    addTransform(field, layerName('tutorial'), plain.tutorial(field));
    for (const tank of world.actorParents.owned(field))
      samples.push([tank, '', tankPlacement(tank, field)]);
    for (const bullet of runtime.bullets)
      if (!bullet.dead) samples.push([bullet, '', bulletPlacement(bullet, field)]);
    for (const pickup of world.pickupDisplays.owned(field))
      samples.push([pickup, '', pickupPlacement(pickup, field)]);
  }
  addTransform(world, 'avatar', plain.avatar());
  samples.push([world.player, '', tankPlacement(world.player)]);
  return samples;
}

/**
 * One draw's view of a world blended `alpha` of the way from the previous rule step to the
 * latest. With no history or alpha 1 every answer is what the world shows now, unchanged.
 */
export class MotionView implements TransformSource {
  private plain: TransformSource;
  constructor(
    private history: MotionHistory | undefined,
    private world: World,
    private alpha: number,
  ) {
    this.plain = plainTransforms(world);
  }
  private get blending() {
    return this.history !== undefined && this.alpha < 1;
  }
  private transform(key: object, name: string, latest: FieldTransform) {
    if (!this.blending || !latest.matrix) return latest;
    const current = transformPlacement(latest, key);
    const placed = this.history!.blend(key, name, current, this.alpha, CAMERA_SNAP_DISTANCE);
    if (placed === current) return latest;
    const [a, b, c, d] = placed.scalars;
    // Back on the 1/20 px grid of the display matrices, after blending.
    const tx = Math.round(placed.x * 20),
      ty = Math.round(placed.y * 20);
    return {
      ...latest,
      x: tx / 20,
      y: ty / 20,
      scale: a,
      matrix: { ...latest.matrix, a, b, c, d, tx, ty },
    };
  }
  field(field: Field, slot?: FieldSlot) {
    return this.transform(field, slotName(slot), this.plain.field(field, slot));
  }
  layer(field: Field, kind: Exclude<WorldLayerKind, 'screen'>) {
    return this.transform(field, layerName(kind), this.plain.layer(field, kind));
  }
  bottom(field: Field) {
    return this.transform(field, layerName('bottom'), this.plain.bottom(field));
  }
  avatar() {
    return this.transform(this.world, 'avatar', this.plain.avatar());
  }
  tutorial(field: Field) {
    return this.transform(field, layerName('tutorial'), this.plain.tutorial(field));
  }
  private thing(key: object, current: Placement): BlendedThing | undefined {
    if (!this.blending) return undefined;
    const placed = this.history!.blend(key, '', current, this.alpha, THING_SNAP_DISTANCE);
    return placed === current ? undefined : placed;
  }
  /** Undefined means: draw it as the world holds it. */
  tank(t: Tank, field?: Field) {
    return this.thing(t, tankPlacement(t, field));
  }
  bullet(b: Projectile, field: Field) {
    return this.thing(b, bulletPlacement(b, field));
  }
  pickup(p: Pickup, field: Field) {
    return this.thing(p, pickupPlacement(p, field));
  }
}
