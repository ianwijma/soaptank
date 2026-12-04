import { afterEach, beforeEach, expect, test } from 'bun:test';
import { DEFAULT_SETTINGS, SIMULATION_BOX } from '../src/game/core/constants';
import type { Settings, Vec } from '../src/game/core/types';
import {
  AIM_ASSIST_CONE_DEGREES,
  AIM_ASSIST_PULL,
  assistAim,
} from '../src/game/services/aim-assist';
import { GameInput } from '../src/game/services/game-input';
import { GamepadDevice } from '../src/game/services/gamepad-device';
import { installInputDom } from './support/input-dom';

const { cx, cy } = SIMULATION_BOX;
/** A place seen from the tank, `degrees` clockwise from straight right. */
const at = (degrees: number, distance: number): Vec => ({
  x: distance * Math.cos((degrees * Math.PI) / 180),
  y: distance * Math.sin((degrees * Math.PI) / 180),
});
/** An aim point at the stick's distance, in the simulation box. */
const aim = (degrees: number, distance = 100): Vec => ({
  x: cx + at(degrees, distance).x,
  y: cy + at(degrees, distance).y,
});
/** The direction of an aim point from the tank, in degrees, and its distance. */
const read = (point: Vec) => ({
  degrees: (Math.atan2(point.y - cy, point.x - cx) * 180) / Math.PI,
  distance: Math.hypot(point.x - cx, point.y - cy),
});

test('the aim turns part of the way to an enemy inside the cone, at the same distance', () => {
  for (const off of [-AIM_ASSIST_CONE_DEGREES + 0.1, -5, 5, AIM_ASSIST_CONE_DEGREES - 0.1]) {
    const pulled = read(assistAim(aim(30), [at(30 + off, 250)]));
    expect(pulled.degrees).toBeCloseTo(30 + off * AIM_ASSIST_PULL, 8);
    expect(pulled.distance).toBeCloseTo(100, 8);
  }
  // Straight left, where the angles wrap around.
  expect(read(assistAim(aim(176), [at(-176, 80)])).degrees).toBeCloseTo(
    176 + 8 * AIM_ASSIST_PULL,
    8,
  );
});

test('with no enemy in the cone the aim is left exactly as it is', () => {
  const point = aim(30);
  for (const enemies of [
    [],
    [at(30 + AIM_ASSIST_CONE_DEGREES + 0.1, 50)],
    [at(30 - AIM_ASSIST_CONE_DEGREES - 0.1, 50), at(210, 50)],
    [{ x: 0, y: 0 }],
  ])
    expect(assistAim(point, enemies)).toBe(point);
});

test('the nearest enemy in the cone wins, whatever lies outside it', () => {
  const enemies = [at(8, 300), at(-6, 120), at(40, 20), at(2, 400)];
  expect(read(assistAim(aim(0), enemies)).degrees).toBeCloseTo(-6 * AIM_ASSIST_PULL, 8);
});

let dom: ReturnType<typeof installInputDom>;
let settings: Settings;
let enemies: Vec[];
const pad = {
  index: 0,
  connected: true,
  mapping: 'standard',
  axes: [0, 0, 0, 0],
  buttons: Array.from({ length: 17 }, () => ({ pressed: false })),
};
let game: GameInput;
beforeEach(() => {
  dom = installInputDom();
  settings = { ...DEFAULT_SETTINGS };
  enemies = [at(10, 200)];
  pad.axes.fill(0);
  game = new GameInput(
    dom.hostElement,
    () => settings,
    () => {},
    () => {},
    () => {},
    {
      devices: [(emit) => new GamepadDevice(emit, { pads: () => [pad as unknown as Gamepad] })],
      enemies: () => enemies,
    },
  );
});
afterEach(() => {
  game.dispose();
  dom.restore();
});
const right = (x: number, y: number) => pad.axes.splice(2, 2, x, y);
const pulledTo = 10 * AIM_ASSIST_PULL;

test("a gamepad's aim is assisted, also while its stick rests, but not a teleport", () => {
  right(1, 0);
  const frame = game.frame();
  expect(read(frame.aim).degrees).toBeCloseTo(pulledTo, 8);
  // The push's own teleport point is straight where the stick points.
  expect(frame.teleport!.y).toBeCloseTo(cy, 8);
  right(0, 0);
  const rest = game.frame();
  expect(read(rest.aim).degrees).toBeCloseTo(pulledTo, 8);
  expect(rest).not.toHaveProperty('teleport');
  // The pull is from the stick's direction every time: it does not add up, and ends with the enemy.
  expect(game.frame().aim).toEqual(rest.aim);
  enemies = [];
  expect(game.frame().aim).toEqual(aim(0));
});

test('the off switch leaves the aim alone', () => {
  settings = { ...settings, aimAssist: false };
  right(1, 0);
  expect(game.frame().aim).toEqual(aim(0));
});

test("the mouse's aim is never assisted, nor a mouse aim that a pad takes over", () => {
  // The pointer 200 pixels right of the visible centre: the fake stage is drawn at twice its size.
  dom.pointermove(100 + 2 * (cx + 200), 50 + 2 * cy);
  expect(game.frame().aim).toEqual({ x: cx + 200, y: cy });
  // The pad takes control with the left stick only: the aim in force is still the mouse's.
  pad.axes.splice(0, 2, 1, 0);
  expect(game.frame().aim).toEqual({ x: cx + 200, y: cy });
  // The pad aims, then the keyboard takes control without moving the pointer.
  pad.axes.splice(0, 2, 0, 0);
  right(1, 0);
  expect(read(game.frame().aim).degrees).toBeCloseTo(pulledTo, 8);
  right(0, 0);
  dom.keydown('KeyW');
  expect(game.frame().aim).toEqual({ x: cx + 200, y: cy });
});

test("a touch stick's aim is assisted", () => {
  const touch = (type: string, x: number, y: number) =>
    dom.host.emit(type, {
      pointerType: 'touch',
      pointerId: 7,
      clientX: x,
      clientY: y,
      button: 0,
      target: { closest: () => null },
    });
  touch('pointerdown', 900, 500);
  touch('pointermove', 1000, 500);
  expect(read(game.frame().aim).degrees).toBeCloseTo(pulledTo, 8);
});
