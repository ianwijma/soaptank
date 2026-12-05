import { angleTo, length } from '../core/math';
import type { InputFrame, Tank, TankDesign, Vec } from '../core/types';
import { SIMULATION_BOX } from '../core/constants';
import { playerHandling } from './play-stats';

/** The turn step, including its positive/negative exact-opposite tie choices. */
export function movementTurn(rotation: number, velocity: Vec, turnPerSpeed: number) {
  const target = angleTo({ x: 0, y: 0 }, velocity),
    step = length(velocity) * turnPerSpeed;
  if (rotation >= 0) {
    const opposite = rotation - 180;
    if (target < rotation && target > opposite) return Math.max(-step, target - rotation);
    return target >= 0 && target !== opposite ? Math.min(step, target - rotation) : step;
  }
  const opposite = rotation + 180;
  if (target < opposite && target > rotation) return Math.min(step, target - rotation);
  return target < 0 ? Math.max(-step, target - rotation) : -step;
}

/** Whether a player's hull faces the aim; if not, it turns with its movement. */
export const facesAim = (design: Pick<TankDesign, 'classId'>) => design.classId <= 3;

/** Avatar direction control runs before acceleration and even in state2. */
export function controlPlayerDirection(tank: Tank, input: InputFrame) {
  if (facesAim(tank.design))
    tank.rotation = angleTo(
      { x: 0, y: 0 },
      { x: input.aim.x - SIMULATION_BOX.cx, y: input.aim.y - SIMULATION_BOX.cy },
    );
  else {
    const { turnPerSpeed } = playerHandling(tank.design);
    tank.rotation += movementTurn(tank.rotation, tank.velocity, turnPerSpeed);
    // Rotation is normalized when assigned.
    while (tank.rotation > 180) tank.rotation -= 360;
    while (tank.rotation < -180) tank.rotation += 360;
  }
}
