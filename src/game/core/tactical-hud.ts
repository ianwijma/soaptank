import { HUD } from './hud';
import { angleTo, clamp } from './math';
import type { Tank, Vec } from './types';
import { VISIBLE_AREA } from './constants';
import { fieldToVisible, outsideVisible, viewGeometry, type ViewGeometry } from './view-geometry';

/**
 * What the HUD state needs to know of the view: the visible area it is drawn in and the zoom. The
 * World holds the area as a drawing-only plain property (`World.viewArea`, the browser sets it each
 * step) and the zoom as `viewZoom`; no rule reads either. Positions in the state are in visible-area
 * pixels of this view.
 */
export interface HudView {
  readonly visible: { readonly width: number; readonly height: number };
  readonly zoom: number;
}
/** The area a World shows until the browser says otherwise: the 550x450 of fixtures and tests. */
export const DEFAULT_VIEW_AREA: HudView['visible'] = VISIBLE_AREA;
const DEFAULT_HUD_VIEW: HudView = { visible: DEFAULT_VIEW_AREA, zoom: 1 };
const geometry = (view: HudView): ViewGeometry =>
  viewGeometry({ visible: view.visible, zoom: view.zoom });

export interface AllyHealthIndicator extends Vec {
  uid: number;
  width: number;
  frame: number;
}
export interface EnemyHealthIndicator extends Vec {
  kind: 'health';
  uid: number;
  width: number;
  fill: number;
}
export interface RadarIndicator {
  kind: 'radar';
  uid: number;
  angle: number;
}
export const stagePoint = (point: Vec, avatar: Vec, view: HudView = DEFAULT_HUD_VIEW): Vec =>
  fieldToVisible(geometry(view), point, avatar);
export const enemyHealthWidth = (classId: number) => (classId * 20 > 120 ? 100 : classId * 20);
export const allyHealthFrame = (life: number, maxLife: number) =>
  clamp(101 - Math.trunc((life / maxLife) * 100), 1, HUD.tactical.allyLife.frames);
function allyIndicator(ally: Tank, avatar: Vec, view: HudView): AllyHealthIndicator {
  return {
    uid: ally.uid,
    ...stagePoint(ally, avatar, view),
    width: ally.radius * 2.1,
    frame: allyHealthFrame(ally.life, ally.maxLife),
  };
}

/** Fixed-stage snapshots: ally rings follow the interface clock, passive readouts follow the avatar run. */
export class TacticalHudState {
  allies: AllyHealthIndicator[] = [];
  passives: (EnemyHealthIndicator | RadarIndicator)[] = [];

  updateAllies(allies: readonly Tank[], avatar: Vec, view: HudView = DEFAULT_HUD_VIEW) {
    this.allies = allies
      .filter((ally) => !ally.dead)
      .map((ally) => allyIndicator(ally, avatar, view));
  }
  includeNewAllies(allies: readonly Tank[], avatar: Vec, view: HudView = DEFAULT_HUD_VIEW) {
    // Newly summoned allies exist before the rings update; retain older allies' pre-field-run snapshots.
    const known = new Set(this.allies.map((ally) => ally.uid));
    for (const ally of allies)
      if (!ally.dead && !known.has(ally.uid)) this.allies.push(allyIndicator(ally, avatar, view));
  }
  updatePassives(
    avatar: Tank,
    enemies: readonly Tank[],
    view: HudView = DEFAULT_HUD_VIEW,
    controlsPaused = false,
  ) {
    // Stun skips the passive update entirely. Jam instead runs the final part call to remove both readouts.
    if (avatar.stunned) return;
    this.passives = [];
    if (avatar.status.jam > 0) return;
    // Registration deduplicates interface parts, preserving their first mounted order.
    const registered = new Set<number>();
    for (const part of avatar.design.parts) {
      if (![5001, 5002].includes(part.type) || registered.has(part.type)) continue;
      registered.add(part.type);
      for (const enemy of enemies) {
        if (enemy.dead) continue;
        const point = stagePoint(enemy, avatar, view);
        if (part.type === 5002) {
          if (controlsPaused) continue; // The bars are explicitly cleared in world state3.
          this.passives.push({
            kind: 'health',
            uid: enemy.uid,
            x: point.x,
            y: point.y - 10 - enemy.radius,
            width: enemyHealthWidth(enemy.design.classId),
            fill: enemy.life / enemy.maxLife,
          });
        } else if (outsideVisible(geometry(view), point)) {
          this.passives.push({ kind: 'radar', uid: enemy.uid, angle: angleTo(avatar, enemy) });
        }
      }
    }
  }
  clearPassives() {
    this.passives = [];
  }
  clear() {
    this.allies = [];
    this.passives = [];
  }
}
