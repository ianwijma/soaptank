import type { Graphics } from 'pixi.js';
import type { Field, Pickup, Projectile, Tank, Vec } from '../core/types';
import type { DisplayMatrix } from '../core/display-transform';
import { DEG } from '../core/math';
import type { World } from '../simulation/world';
import type { FieldSlot } from '../simulation/field-display';
import type { WorldLayerKind } from '../simulation/world-display';
import {
  fieldPoint,
  plainTransforms,
  type FieldTransform,
  type TransformSource,
} from './field-transform';
import {
  CAMERA_SNAP_DISTANCE,
  MotionHistory,
  shortestAngle,
  THING_SNAP_DISTANCE,
  type Placement,
} from './motion-history';

const FIELD_SLOTS: readonly (FieldSlot | undefined)[] = [
  undefined,
  'background',
  'underMask',
  'actors',
  'life',
];
const LAYERS = ['bullet', 'top'] as const;
const FIELD_NAMES = new Map(FIELD_SLOTS.map((slot) => [slot, `field:${slot ?? 'root'}`]));
const slotName = (slot?: FieldSlot) => FIELD_NAMES.get(slot) ?? `field:${slot}`;
const layerName = (kind: string) => `layer:${kind}`;
const AVATAR_UNDER = 'pose:avatarUnder';

/**
 * Projectiles the rules put back at their owner's emitter (orbitals: around their owner) while
 * they live. After their owner jumps, their previous place belongs to where the owner was.
 */
const HELD_BY_OWNER: ReadonlySet<Projectile['kind']> = new Set([
  'beam',
  'healBeam',
  'whip',
  'orbital',
]);
// Snapped rather than drawn at the owner's blend offset: that would not be exact, since a healing
// beam stays at the old emitter for up to two steps after a jump.

/**
 * Draws what follows as if the projectile were at its blended place and heading: the whole shape
 * moves rigidly, so its authored pose and art frame stay those of the latest step. Pair with
 * `drawing.restore()`. Each call applies after the earlier ones: to the projectile's own place,
 * then the turn about it, then the move.
 */
export function blendProjectile(drawing: Graphics, b: Projectile, to: Placement) {
  drawing.save();
  drawing.translateTransform(-b.x, -b.y);
  const turn = shortestAngle(drawnAngle(b), to.angles[0]);
  if (turn !== 0) drawing.rotateTransform(turn * DEG);
  drawing.translateTransform(to.x, to.y);
}

/** The angle a projectile's art is turned by, as `core/art/projectile-art.ts` draws it. */
export const drawnAngle = (b: Projectile) => (b.kind === 'grow' ? b.heading : b.angle);

/** Tank angles in drawing order: the body, then each part (a gun's aim, else its mounting). */
export function tankAngles(t: Tank, into: number[] = []) {
  const parts = t.design.parts;
  into.length = parts.length + 1;
  into[0] = t.rotation;
  for (let i = 0; i < parts.length; i++) {
    let angle = parts[i].rotation;
    for (const gun of t.guns)
      if (gun.part.key === parts[i].key) {
        angle = gun.angle;
        break;
      }
    into[i + 1] = angle;
  }
  return into;
}
function readTank(into: Placement, t: Tank, space?: object) {
  into.x = t.x;
  into.y = t.y;
  tankAngles(t, into.angles);
  into.space = space;
  into.shape = t.design;
  into.teleportReady = t.teleportReady;
}
function readBullet(into: Placement, b: Projectile, space: object) {
  into.x = b.x;
  into.y = b.y;
  into.angles.length = 1;
  into.angles[0] = drawnAngle(b);
  into.space = space;
}
function readPickup(into: Placement, p: Pickup, space: object) {
  into.x = p.x;
  into.y = p.y;
  into.space = space;
}
/** A matrix as a placement: translation in pixels and the 2 by 2 part. */
function readMatrix(into: Placement, m: Readonly<DisplayMatrix>) {
  into.x = m.tx / 20;
  into.y = m.ty / 20;
  into.matrix.length = 4;
  into.matrix[0] = m.a;
  into.matrix[1] = m.b;
  into.matrix[2] = m.c;
  into.matrix[3] = m.d;
}
const avatarUnderMatrix = (world: World, field: Field) =>
  world.fieldDisplays.readPose(field, 'avatarUnder').pose.matrix;

/**
 * One frame of the history: the field transforms (the camera), the avatar transform and the
 * bubble under it, tanks, projectiles and pickups. Call it once after every world step and every
 * artwork-only frame. It only reads the world.
 */
export function recordWorld(history: MotionHistory, world: World) {
  const plain = plainTransforms(world);
  const matrix = (owner: object, name: string, value?: Readonly<DisplayMatrix>) => {
    if (value) readMatrix(history.record(history.channel(owner, name)).to, value);
  };
  const tank = (t: Tank, space?: object) => {
    const track = history.record(t);
    readTank(track.to, t, space);
    if (!track.hasFrom) return;
    // A teleport spends the flag in the step it moves the camera, however short the way.
    const teleported = track.from.teleportReady && !t.teleportReady;
    if (teleported) history.cameraCut = true;
    const snap = t === world.player ? CAMERA_SNAP_DISTANCE : THING_SNAP_DISTANCE;
    if (
      teleported ||
      track.from.space !== space ||
      Math.hypot(t.x - track.from.x, t.y - track.from.y) > snap
    )
      history.cut(t.uid);
  };
  history.begin();
  for (const { field, runtime } of world.attachedFields()) {
    for (const slot of FIELD_SLOTS) matrix(field, slotName(slot), plain.field(field, slot).matrix);
    for (const kind of LAYERS) matrix(field, layerName(kind), plain.layer(field, kind).matrix);
    matrix(field, layerName('bottom'), plain.bottom(field).matrix);
    matrix(field, layerName('tutorial'), plain.tutorial(field).matrix);
    matrix(field, AVATAR_UNDER, avatarUnderMatrix(world, field));
    for (const owned of world.actorParents.owned(field)) tank(owned, field);
    for (const bullet of runtime.bullets)
      if (!bullet.dead) readBullet(history.record(bullet).to, bullet, field);
    for (const pickup of world.pickupDisplays.owned(field))
      readPickup(history.record(pickup).to, pickup, field);
  }
  matrix(world, 'avatar', plain.avatar().matrix);
  tank(world.player);
  // A teleport moves the player, whichever tank's part fired it.
  if (history.cameraCut) history.cut(world.player.uid);
  history.readouts(world.tacticalHud.allies, world.tacticalHud.passives);
  history.end();
}

/** How far to move each HUD readout from where the world put it, by tank uid, in stage pixels. */
export interface HudShifts {
  allies: ReadonlyMap<number, Vec>;
  passives: ReadonlyMap<number, Vec>;
}

/**
 * The turret's tether aims at its owner where the owner is drawn. The projectile's own drawing
 * is moved afterwards (turned about its place, then put at its blended place), so the target is
 * given in the coordinates from before that move.
 */
export function tetherTarget(b: Projectile, moved: Placement | undefined, owner: Vec): Vec {
  if (!moved) return owner;
  const turn = -shortestAngle(drawnAngle(b), moved.angles[0]) * DEG,
    cos = Math.cos(turn),
    sin = Math.sin(turn),
    dx = owner.x - moved.x,
    dy = owner.y - moved.y;
  return { x: b.x + dx * cos - dy * sin, y: b.y + dx * sin + dy * cos };
}

/**
 * One draw's view of a world blended `alpha` of the way from the previous rule step to the
 * latest. With no history or alpha 1 every answer is what the world shows now, unchanged. A
 * placement it returns is reused: read it before asking for the same thing again.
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
  private matrix(owner: object, name: string, latest: Readonly<DisplayMatrix>) {
    const history = this.history;
    if (!this.blending || history!.cameraCut) return undefined;
    const track = history!.find(history!.channel(owner, name));
    if (!track) return undefined;
    readMatrix(track.current, latest);
    const placed = history!.blend(track, this.alpha, CAMERA_SNAP_DISTANCE);
    if (!placed) return undefined;
    const [a, b, c, d] = placed.matrix;
    // Back on the 1/20 px grid of the display matrices, after blending.
    return { ...latest, a, b, c, d, tx: Math.round(placed.x * 20), ty: Math.round(placed.y * 20) };
  }
  private transform(owner: object, name: string, latest: FieldTransform): FieldTransform {
    const matrix = latest.matrix && this.matrix(owner, name, latest.matrix);
    if (!matrix) return latest;
    return { ...latest, x: matrix.tx / 20, y: matrix.ty / 20, scale: matrix.a, matrix };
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
  /** The local matrix of the bubble under the avatar, inside the field's root. */
  avatarUnder(field: Field): Readonly<DisplayMatrix> {
    const latest = avatarUnderMatrix(this.world, field);
    return this.matrix(field, AVATAR_UNDER, latest) ?? latest;
  }
  private track(key: object) {
    return this.blending ? this.history!.find(key) : undefined;
  }
  /** Undefined means: draw it as the world holds it. */
  tank(t: Tank, field?: Field) {
    const player = t === this.world.player;
    if (player && this.history?.cameraCut) return undefined;
    const track = this.track(t);
    if (!track) return undefined;
    readTank(track.current, t, field);
    return this.history!.blend(
      track,
      this.alpha,
      player ? CAMERA_SNAP_DISTANCE : THING_SNAP_DISTANCE,
    );
  }
  bullet(b: Projectile, field: Field) {
    const track = this.track(b);
    if (!track || (HELD_BY_OWNER.has(b.kind) && this.history!.cutLately(b.owner))) return undefined;
    readBullet(track.current, b, field);
    return this.history!.blend(track, this.alpha);
  }
  pickup(p: Pickup, field: Field) {
    const track = this.track(p);
    if (!track) return undefined;
    readPickup(track.current, p, field);
    return this.history!.blend(track, this.alpha);
  }
  /** How far a field tank is drawn from its latest place, in stage pixels at `zoom`. */
  tankShift(t: Tank, field: Field, zoom: number): Vec | undefined {
    const latest = this.plain.field(field, 'actors'),
      drawn = this.transform(field, slotName('actors'), latest),
      moved = this.tank(t, field);
    if (!moved && drawn === latest) return undefined;
    const from = fieldPoint({ x: t.x, y: t.y }, latest),
      to = fieldPoint({ x: moved?.x ?? t.x, y: moved?.y ?? t.y }, drawn);
    return { x: (to.x - from.x) * zoom, y: (to.y - from.y) * zoom };
  }
  /**
   * The shifts that keep ally rings and enemy health bars on their drawn tanks. A readout list
   * the world did not recompute in the latest step (paused, stunned) stays where it is.
   */
  hudShifts(zoom: number): HudShifts {
    const allies = new Map<number, Vec>(),
      passives = new Map<number, Vec>();
    if (!this.blending) return { allies, passives };
    const { refreshed } = this.history!,
      hud = this.world.tacticalHud,
      ringed = new Set(refreshed.allies ? hud.allies.map((ally) => ally.uid) : []),
      barred = new Set(
        refreshed.passives
          ? hud.passives.filter((passive) => passive.kind === 'health').map((bar) => bar.uid)
          : [],
      );
    if (ringed.size || barred.size)
      for (const { field } of this.world.attachedFields())
        for (const t of this.world.actorParents.owned(field)) {
          if (!ringed.has(t.uid) && !barred.has(t.uid)) continue;
          const shift = this.tankShift(t, field, zoom);
          if (!shift) continue;
          if (ringed.has(t.uid)) allies.set(t.uid, shift);
          if (barred.has(t.uid)) passives.set(t.uid, shift);
        }
    return { allies, passives };
  }
  /**
   * How far the current field is drawn from its latest place: the part of the latest camera move
   * still to be shown. The background particles hold back by their share of it.
   */
  cameraLag(): Vec {
    const field = this.world.currentWrapper,
      latest = this.plain.field(field),
      drawn = this.transform(field, slotName(), latest);
    return { x: drawn.x - latest.x, y: drawn.y - latest.y };
  }
}
