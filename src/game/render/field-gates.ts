import { Container, Graphics } from 'pixi.js';
import { FIELD_RADIUS } from '../core/constants';
import type { Field } from '../core/types';
import type { World } from '../simulation/world';

const WALL = 0xff6b5a;
const GATE_ANGLES = [0, 90, 180, 270];

/** A closed wave arena's wall: a red ring with a barred gate at each side, in field units. */
function drawClosedWall(art: Graphics) {
  art.clear();
  art.circle(0, 0, FIELD_RADIUS - 5).stroke({ color: WALL, alpha: 0.85, width: 10 });
  for (const degrees of GATE_ANGLES) {
    const angle = (degrees * Math.PI) / 180;
    const c = Math.cos(angle),
      s = Math.sin(angle);
    // The bar crosses the rim, with a cross bar over it.
    art
      .moveTo(c * (FIELD_RADIUS - 34), s * (FIELD_RADIUS - 34))
      .lineTo(c * (FIELD_RADIUS + 18), s * (FIELD_RADIUS + 18))
      .stroke({ color: WALL, alpha: 1, width: 18 });
    art
      .moveTo(c * (FIELD_RADIUS - 12) - s * 30, s * (FIELD_RADIUS - 12) + c * 30)
      .lineTo(c * (FIELD_RADIUS - 12) + s * 30, s * (FIELD_RADIUS - 12) - c * 30)
      .stroke({ color: 0xffffff, alpha: 0.9, width: 8 });
  }
}

/**
 * Closed exits. The world says which fields are closed (`World.waveArenaClosed`); this only draws
 * that, one ring per such field, moving with the field's disc.
 */
export class FieldGates {
  root = new Container();
  private nodes = new Map<Field, Graphics>();
  update(
    world: World,
    fields: readonly {
      field: Field;
      transform: { x: number; y: number; scale: number; alpha?: number };
    }[],
  ) {
    const open = new Set(fields.map(({ field }) => field).filter((f) => world.waveArenaClosed(f)));
    for (const [field, art] of this.nodes)
      if (!open.has(field)) {
        art.destroy();
        this.nodes.delete(field);
      }
    for (const { field, transform } of fields) {
      if (!open.has(field)) continue;
      let art = this.nodes.get(field);
      if (!art) {
        art = new Graphics();
        drawClosedWall(art);
        this.root.addChild(art);
        this.nodes.set(field, art);
      }
      art.position.set(transform.x, transform.y);
      art.scale.set(transform.scale);
      art.alpha = transform.alpha ?? 1;
    }
  }
  destroy() {
    this.root.destroy({ children: true });
    this.nodes.clear();
  }
}
