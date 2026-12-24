import { afterEach, beforeEach, expect, test } from 'bun:test';
import { DEFAULT_SETTINGS, SIMULATION_BOX } from '../src/game/core/constants';
import { viewGeometry } from '../src/game/core/view-geometry';
import { GameInput } from '../src/game/services/game-input';
import {
  GamepadDevice,
  listenForPadButton,
  STICK_AIM_DISTANCE,
  STICK_DEAD_ZONE,
  STICK_PUSH_ZONE,
} from '../src/game/services/gamepad-device';
import type { DeviceAction } from '../src/game/services/input-device';
import type { Settings } from '../src/game/core/types';
import { installInputDom } from './support/input-dom';

const settings: Settings = { ...DEFAULT_SETTINGS };
const { cx, cy } = SIMULATION_BOX;

/** Where the default layout has the buttons, by their standard index. */
const GAMEPAD_BUTTONS = { fire: 7, secondary: 6, pause: 9, lock: 5, map: 8 } as const;

/** A pad the test moves; `pads` is what a fake `navigator.getGamepads` returns. */
function fakePad(index = 0) {
  const axes = [0, 0, 0, 0],
    buttons = Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 }));
  const pad = { index, connected: true, mapping: 'standard', axes, buttons };
  return {
    pad: pad as unknown as Gamepad,
    raw: pad,
    left: (x: number, y: number) => axes.splice(0, 2, x, y),
    right: (x: number, y: number) => axes.splice(2, 2, x, y),
    hold: (button: keyof typeof GAMEPAD_BUTTONS, held = true) =>
      (buttons[GAMEPAD_BUTTONS[button]].pressed = held),
  };
}

let dom: ReturnType<typeof installInputDom>;
let pads: (Gamepad | null)[];
let pad: ReturnType<typeof fakePad>;
let actions: DeviceAction[];
let blocked: boolean;
let device: GamepadDevice;
const poll = () => device.poll(settings);
beforeEach(() => {
  dom = installInputDom();
  pad = fakePad();
  pads = [null, pad.pad];
  actions = [];
  blocked = false;
  device = new GamepadDevice((a) => actions.push(a), {
    pads: () => pads,
    blocked: () => blocked,
  });
});
afterEach(() => {
  settings.g1 = DEFAULT_SETTINGS.g1;
  device.dispose();
  dom.restore();
});

/** A game input over the test's pad, with what it asked the game for. */
function padGame(options: { blocked?: () => boolean; silenced?: () => boolean } = {}) {
  const asked: string[] = [];
  const game = new GameInput(
    dom.hostElement,
    () => settings,
    () => {
      asked.push('pause');
      // As the viewport does.
      game.clear(false);
    },
    () => asked.push('lock'),
    () => asked.push('release-fire'),
    {
      onMap: () => asked.push('map'),
      devices: [
        (emit) =>
          new GamepadDevice(emit, {
            pads: () => pads,
            closePause: () => asked.push('close'),
            ...options,
          }),
      ],
    },
  );
  return { game, asked };
}

test('a frame without a step: only the pause button acts, and one press once', () => {
  const { game, asked } = padGame();
  for (const button of ['fire', 'secondary', 'lock', 'map'] as const) pad.hold(button);
  pad.left(1, 0);
  game.watch(true);
  expect(asked).toEqual([]);
  pad.hold('pause');
  game.watch(true);
  game.watch(true);
  expect(asked).toEqual(['pause']);
  // The run goes on with everything still held: no second pause, no shot, no movement.
  expect(game.frame()).toMatchObject({ fire: false, secondary: false, move: { x: 0, y: 0 } });
  expect(asked).toEqual(['pause']);
  // Without the flag (the upgrade menu) a press is only kept track of.
  pad.hold('pause', false);
  game.watch();
  pad.hold('pause');
  game.watch();
  game.frame();
  expect(asked).toEqual(['pause']);
  game.dispose();
});

test('a step slow motion leaves out keeps a lock, a map press and a fire release, once', () => {
  const { game, asked } = padGame();
  pad.hold('fire');
  game.frame();
  asked.length = 0;
  pad.hold('lock');
  pad.hold('map');
  pad.hold('fire', false);
  game.watch(true, true);
  // Let go of lock again before the next real step: the press is still one press.
  pad.hold('lock', false);
  game.watch(true, true);
  expect(asked).toEqual([]);
  game.frame();
  expect(asked).toEqual(['lock', 'map', 'release-fire']);
  game.frame();
  expect(asked).toEqual(['lock', 'map', 'release-fire']);
  // What a release of the input forgets is not sent later.
  pad.hold('map', false);
  game.watch(true, true);
  pad.hold('map');
  game.watch(true, true);
  game.clear(false);
  asked.length = 0;
  game.frame();
  expect(asked).toEqual([]);
  game.dispose();
});

test('what is held into a hold and let go in it does not stick', () => {
  const { game, asked } = padGame();
  pad.hold('fire');
  expect(game.frame().fire).toBe(true);
  game.clear();
  asked.length = 0;
  game.watch(true);
  // Still held when the run goes on: it shoots only after a new press.
  expect(game.frame().fire).toBe(false);
  pad.hold('fire', false);
  game.watch(true);
  expect(game.frame().fire).toBe(false);
  pad.hold('fire');
  expect(game.frame().fire).toBe(true);
  expect(asked).toEqual([]);
  game.dispose();
});

/** The frames without a step: start-up and a hold, the upgrade menu, slow motion. */
const WITHOUT_STEP = [
  ['a held run', true, false],
  ['start-up or the upgrade menu', false, false],
  ['a step slow motion leaves out', true, true],
] as const;

/** The d-pad's up. The default layout binds no button to a direction: these tests do. */
const DPAD_UP = 12;
const bindDpad = () => (settings.g1 = `Pad${DPAD_UP}`);

for (const [name, pauses, keep] of WITHOUT_STEP) {
  test(`${name}: a stick or d-pad still held then steers at the next step`, () => {
    bindDpad();
    for (const push of [() => pad.left(0, -1), () => (pad.raw.buttons[DPAD_UP].pressed = true)]) {
      const { game } = padGame();
      // The keyboard is in control.
      dom.keydown('KeyD');
      expect(game.frame().move).toEqual({ x: 1, y: 0 });
      push();
      game.watch(pauses, keep);
      game.watch(pauses, keep);
      expect(game.frame().move).toEqual({ x: 0, y: -1 });
      game.dispose();
      dom.keyup('KeyD');
      pad.left(0, 0);
      pad.raw.buttons[DPAD_UP].pressed = false;
    }
  });

  test(`${name}: a push that ended before the next step takes nothing over`, () => {
    bindDpad();
    const { game } = padGame();
    dom.keydown('KeyD');
    game.frame();
    pad.left(0, -1);
    pad.raw.buttons[DPAD_UP].pressed = true;
    game.watch(pauses, keep);
    pad.left(0, 0);
    pad.raw.buttons[DPAD_UP].pressed = false;
    game.watch(pauses, keep);
    expect(game.frame().move).toEqual({ x: 1, y: 0 });
    game.dispose();
  });

  test(`${name}: a worn stick back under the push zone takes nothing over`, () => {
    // Settled before the step, or only just; from rest, or already resting a little off centre.
    for (const [rest, watches] of [
      [0, 2],
      [0, 0],
      [0.24, 2],
      [0.24, 0],
    ] as const) {
      const { game } = padGame();
      if (rest) {
        pad.left(0, -0.6);
        game.frame();
        pad.left(0, -rest);
        game.frame();
        game.frame();
      }
      dom.keydown('KeyD');
      game.frame();
      pad.left(0, -0.36);
      game.watch(pauses, keep);
      pad.left(0, -0.24);
      for (let i = 0; i < watches; i++) game.watch(pauses, keep);
      expect(game.frame().move).toEqual({ x: 1, y: 0 });
      expect(game.frame().move).toEqual({ x: 1, y: 0 });
      game.dispose();
      dom.keyup('KeyD');
      pad.left(0, 0);
    }
  });

  test(`${name}: a latched stick back under the push zone takes nothing over either`, () => {
    // Latched a little off centre; a short push past the zone, or none at all, before the step.
    for (const side of ['left', 'right'] as const)
      for (const between of [[0.31], [0.299], [0.31, 0.295], []]) {
        const { game } = padGame();
        pad[side](0, -0.6);
        game.frame();
        pad[side](0, -0.19);
        game.frame();
        pad[side](0, -0.35);
        game.frame();
        // Eased back to just out of rest, step by step: the stick stays latched there.
        pad[side](0, -0.21);
        game.frame();
        dom.keydown('KeyD');
        game.frame();
        dom.pointerdown();
        for (const push of between) {
          pad[side](0, -push);
          game.watch(pauses, keep);
        }
        // Moved far enough round to be a use, and under the push zone at the step.
        pad[side](0.2, -0.216);
        for (let step = 0; step < 3; step++)
          expect(game.frame()).toMatchObject({ move: { x: 1, y: 0 }, fire: true });
        // Really pushed, it does take over at that step.
        pad[side](0, -0.6);
        expect(game.frame().fire).toBe(false);
        game.dispose();
        dom.keyup('KeyD');
        pad[side](0, 0);
      }
  });

  test(`${name}: a stick that eases off steers as it is at the step`, () => {
    const { game } = padGame();
    pad.left(1, 0);
    game.watch(pauses, keep);
    pad.left(0, -0.5);
    expect(game.frame().move).toEqual({ x: 0, y: -1 });
    game.dispose();
    pad.left(0, 0);
  });
}

test('a stick and the d-pad held into a hold steer on; a button acts once only', () => {
  bindDpad();
  for (const push of [() => pad.left(0, -1), () => (pad.raw.buttons[DPAD_UP].pressed = true)]) {
    const { game, asked } = padGame();
    push();
    pad.hold('fire');
    pad.hold('map');
    expect(game.frame()).toMatchObject({ move: { x: 0, y: -1 }, fire: true });
    game.hold();
    asked.length = 0;
    game.watch(true);
    expect(game.frame()).toMatchObject({ move: { x: 0, y: -1 }, fire: false });
    expect(asked).toEqual([]);
    // A new press shoots again.
    pad.hold('fire', false);
    game.frame();
    pad.hold('fire');
    expect(game.frame().fire).toBe(true);
    game.dispose();
    pad.left(0, 0);
    pad.raw.buttons[DPAD_UP].pressed = false;
    pad.hold('fire', false);
    pad.hold('map', false);
  }
});

test('a stick let go during a hold steers no longer', () => {
  const { game } = padGame();
  pad.left(1, 0);
  game.frame();
  game.hold();
  game.watch(true);
  pad.left(0, 0);
  game.watch(true);
  expect(game.frame().move).toEqual({ x: 0, y: 0 });
  game.dispose();
});

test('the keyboard stays in control over a hold, with a resting or a worn stick', () => {
  for (const x of [0.1, 0.6]) {
    const { game } = padGame();
    pad.left(x, 0);
    game.frame();
    dom.keydown('KeyW');
    expect(game.frame().move).toEqual({ x: 0, y: -1 });
    game.hold();
    game.watch(true);
    // The repeat of the key held brings it back.
    dom.keydown('KeyW');
    expect(game.frame().move).toEqual({ x: 0, y: -1 });
    game.dispose();
    dom.keyup('KeyW');
    pad.left(0, 0);
  }
});

test('a pause after a hold still mutes the stick until it is let go', () => {
  const { game } = padGame();
  pad.left(1, 0);
  game.frame();
  game.hold();
  game.clear(false);
  expect(game.frame().move).toEqual({ x: 0, y: 0 });
  pad.left(0, 0);
  game.frame();
  pad.left(1, 0);
  expect(game.frame().move).toEqual({ x: 1, y: 0 });
  game.dispose();
});

test('a pad unplugged during a hold leaves nothing held, and pauses once when back', () => {
  const { game, asked } = padGame();
  pad.hold('fire');
  pad.left(1, 0);
  game.frame();
  game.clear();
  asked.length = 0;
  const plugged = pads;
  pads = [];
  game.watch(true);
  pad.hold('fire', false);
  pad.left(0, 0);
  pad.hold('pause');
  pads = plugged;
  game.watch(true);
  game.watch(true);
  expect(asked).toEqual(['pause']);
  pad.hold('pause', false);
  expect(game.frame()).toMatchObject({ fire: false, move: { x: 0, y: 0 } });
  game.dispose();
});

test('over a dialog the pause button closes the menu, over the crash pop-up it does nothing', () => {
  let crashed = false;
  const { game, asked } = padGame({ blocked: () => true, silenced: () => crashed });
  for (const press of [() => game.watch(true), () => void game.frame()])
    for (const up of [false, true]) {
      crashed = up;
      pad.hold('pause');
      press();
      pad.hold('pause', false);
      press();
    }
  expect(asked).toEqual(['close', 'close']);
  game.dispose();
});

test('a stick inside the dead zone neither moves, aims nor counts as used', () => {
  const rest = {
    move: { x: 0, y: 0 },
    held: { x: false, y: false },
    fire: false,
    secondary: false,
    aim: null,
    used: false,
  };
  expect(poll()).toEqual(rest);
  pad.left(STICK_DEAD_ZONE, 0);
  pad.right(0.1, -0.1);
  expect(poll()).toEqual(rest);
});

test('the left stick gives a direction of length 1, however far it is pushed', () => {
  for (const push of [STICK_PUSH_ZONE + 0.01, 0.7, 1]) {
    pad.left(push, 0);
    expect(poll().move).toEqual({ x: 1, y: 0 });
  }
  pad.left(0, -1);
  expect(poll().move).toEqual({ x: 0, y: -1 });
  // A square-ish stick reports a corner longer than 1.
  pad.left(1, 1);
  const { move } = poll();
  expect(Math.hypot(move.x, move.y)).toBeCloseTo(1, 10);
  expect(move.x).toBeCloseTo(move.y, 10);
});

test('a stick is pushed past the outer edge and rests again at the inner one', () => {
  const moves = (x: number) => {
    pad.left(x, 0);
    return poll().move.x;
  };
  expect([moves(STICK_PUSH_ZONE), moves(0.31), moves(0.25), moves(0.21)]).toEqual([0, 1, 1, 1]);
  expect([moves(STICK_DEAD_ZONE), moves(0.25), moves(STICK_PUSH_ZONE)]).toEqual([0, 0, 0]);
});

test('a worn stick wobbling at an edge never takes the game from the mouse', () => {
  const game = new GameInput(
    dom.hostElement,
    () => settings,
    () => {},
    () => {},
    () => {},
    { devices: [(emit) => new GamepadDevice(emit, { pads: () => pads })] },
  );
  dom.pointermove(700, 300);
  dom.pointerdown();
  const mouse = game.frame();
  expect(mouse.fire).toBe(true);
  for (let step = 0; step < 6; step++) {
    pad.left(step % 2 ? 0.21 : 0.19, 0);
    pad.right(0, step % 2 ? -0.19 : -0.21);
    expect(game.frame()).toEqual(mouse);
  }
  // The same wobble left over after a real push: the pad was used once, and the mouse stays.
  pad.left(1, 0);
  expect(game.frame().fire).toBe(false);
  pad.left(0, 0);
  game.frame();
  dom.pointerdown();
  dom.pointermove(700, 301);
  for (let step = 0; step < 6; step++) {
    pad.left(step % 2 ? 0.21 : 0.19, 0);
    expect(game.frame()).toMatchObject({ fire: true, move: { x: 0, y: 0 } });
  }
  game.dispose();
});

test('the right stick aims at a fixed distance from the tank, however far it is pushed', () => {
  for (const push of [0.4, 0.7, 1]) {
    pad.right(0, -push);
    const { aim } = poll();
    expect(aim!.x).toBeCloseTo(cx, 10);
    expect(aim!.y).toBeCloseTo(cy - STICK_AIM_DISTANCE, 10);
  }
  pad.right(-0.6, 0.8);
  const { aim } = poll();
  expect(aim!.x).toBeCloseTo(cx - 0.6 * STICK_AIM_DISTANCE, 10);
  expect(aim!.y).toBeCloseTo(cy + 0.8 * STICK_AIM_DISTANCE, 10);
});

test('in a wide view the aim is the same distance from the tank at the box centre', () => {
  const game = new GameInput(
    dom.hostElement,
    () => settings,
    () => {},
    () => {},
    () => {},
    {
      view: () => viewGeometry({ visible: { width: 1000, height: 600 } }),
      devices: [(emit) => new GamepadDevice(emit, { pads: () => pads })],
    },
  );
  pad.right(1, 0);
  expect(game.frame().aim).toEqual({ x: cx + STICK_AIM_DISTANCE, y: cy });
  game.dispose();
});

test('every action has the button the settings bind to it', () => {
  const bound = { ...settings, g7: 'Pad0', g9: 'Pad3', g1: 'Pad12', g2: 'Pad13', g5: '' };
  const press = (button: number, pressed = true) => (pad.raw.buttons[button]!.pressed = pressed);
  const read = () => device.poll(bound);
  // The trigger and Start no longer do anything.
  press(7);
  press(9);
  expect(read()).toMatchObject({ fire: false, used: false });
  press(0);
  press(3);
  expect(read()).toMatchObject({ fire: true, used: true });
  expect(actions).toEqual(['map']);
  press(0, false);
  read();
  expect(actions).toEqual(['map', 'release-fire']);
  // Direction buttons move like keys while the left stick rests.
  press(12);
  expect(read().move).toEqual({ x: 0, y: -1 });
  press(13);
  expect(read()).toMatchObject({ move: { x: 0, y: 0 }, held: { x: false, y: true } });
  pad.left(1, 0);
  expect(read()).toMatchObject({ move: { x: 1, y: 0 }, held: { x: false, y: false } });
});

test('a button held while the bindings change is no press of its new action', () => {
  pad.raw.buttons[0]!.pressed = true;
  poll();
  device.poll({ ...settings, g9: 'Pad0' });
  expect(actions).toEqual([]);
});

test('listening gives the next button pressed, not one already held', () => {
  const heard: string[] = [],
    looks: (() => void)[] = [];
  let stopped = 0;
  pad.raw.buttons[7]!.pressed = true;
  const stop = listenForPadButton(
    (code) => heard.push(code),
    () => pads,
    (look) => looks.push(look),
    () => stopped++,
  );
  const look = () => looks.at(-1)!();
  look();
  expect(heard).toEqual([]);
  pad.raw.buttons[2]!.pressed = true;
  look();
  look();
  expect(heard).toEqual(['Pad2']);
  pad.raw.buttons[7]!.pressed = false;
  look();
  pad.raw.buttons[7]!.pressed = true;
  look();
  expect(heard).toEqual(['Pad2', 'Pad7']);
  stop();
  expect(stopped).toBe(1);
});

test('how far the aim stick is pushed sets the teleport distance, a full push to the view edge', () => {
  let view = viewGeometry();
  const game = new GameInput(
    dom.hostElement,
    () => settings,
    () => {},
    () => {},
    () => {},
    { view: () => view, devices: [(emit) => new GamepadDevice(emit, { pads: () => pads })] },
  );
  const at = (x: number, y: number) => {
    pad.right(x, y);
    return game.frame();
  };
  // The 550x450 view: its edge is 275 to the side and 225 up from the tank.
  expect(at(0.5, 0).teleport).toEqual({ x: cx + 137.5, y: cy });
  expect(at(1, 0).teleport).toEqual({ x: cx + 275, y: cy });
  expect(at(0, -0.5).teleport).toEqual({ x: cx, y: cy - 112.5 });
  expect(at(0, -1).teleport).toEqual({ x: cx, y: cy - 225 });
  // A square-ish stick past full push stops at the edge, here the top one first.
  const corner = at(1, -1).teleport!;
  expect(corner.x).toBeCloseTo(cx + 225, 10);
  expect(corner.y).toBeCloseTo(cy - 225, 10);
  // Everything else aims at the fixed distance.
  expect(at(1, 0).aim).toEqual({ x: cx + STICK_AIM_DISTANCE, y: cy });
  // A wider view reaches farther.
  view = viewGeometry({ visible: { width: 1000, height: 600 } });
  expect(at(1, 0).teleport).toEqual({ x: cx + 500, y: cy });
  // At rest there is no teleport point: it goes to the aim point, which stays.
  const rest = at(0, 0);
  expect(rest).not.toHaveProperty('teleport');
  game.dispose();
});

test('the triggers fire, and letting the primary one go releases the fire', () => {
  pad.hold('fire');
  expect(poll()).toMatchObject({ fire: true, secondary: false, used: true });
  pad.hold('secondary');
  expect(poll()).toMatchObject({ fire: true, secondary: true });
  expect(actions).toEqual([]);
  pad.hold('fire', false);
  expect(poll()).toMatchObject({ fire: false, secondary: true, used: false });
  expect(actions).toEqual(['release-fire']);
});

test('pause, lock and map leave as actions, once a press, and not while a dialog is open', () => {
  for (const button of ['pause', 'lock', 'map'] as const) {
    pad.hold(button);
    poll();
    poll();
    pad.hold(button, false);
    poll();
  }
  expect(actions).toEqual(['pause', 'lock', 'map']);
  blocked = true;
  pad.hold('map');
  poll();
  blocked = false;
  // Held through the dialog: not pressed again when it closes.
  poll();
  expect(actions).toEqual(['pause', 'lock', 'map']);
});

test('with a dialog open the pause button closes the pause menu, and nothing else is done', () => {
  let closed = 0;
  const menu = new GamepadDevice((a) => actions.push(a), {
    pads: () => pads,
    blocked: () => true,
    closePause: () => closed++,
  });
  for (const button of ['lock', 'map', 'pause', 'pause'] as const) {
    pad.hold(button);
    menu.poll(settings);
    pad.hold(button, false);
    menu.poll(settings);
  }
  expect(closed).toBe(2);
  expect(actions).toEqual([]);
  menu.dispose();
});

test('what is pressed during a menu is no new press once play goes on', () => {
  poll();
  pad.left(1, 0);
  pad.hold('pause');
  pad.hold('map');
  device.watch();
  expect(actions).toEqual([]);
  // Held through the menu's end: the pushed stick is a use now, the buttons are no press.
  expect(poll()).toMatchObject({ move: { x: 1, y: 0 }, used: true });
  expect(actions).toEqual([]);
  // Let go during a menu and pressed after it: a press again.
  pad.hold('map', false);
  device.watch();
  pad.hold('map');
  expect(poll().used).toBe(true);
  expect(actions).toEqual(['map']);
});

test('a press or a push is a use, once; holding, letting go and spring-back are not', () => {
  const used = () => poll().used;
  pad.left(1, 0);
  expect([used(), used()]).toEqual([true, false]);
  // The noise of a held stick.
  pad.left(0.98, 0.03);
  expect(used()).toBe(false);
  // Turned at full push.
  pad.left(0, 1);
  expect(used()).toBe(true);
  // On its way back, then at rest.
  for (const y of [0.7, 0.4, 0]) {
    pad.left(0, y);
    expect(used()).toBe(false);
  }
  // Pushed out again, further each time.
  for (const x of [0.4, 0.7]) {
    pad.left(x, 0);
    expect(used()).toBe(true);
  }
  pad.hold('fire');
  expect([used(), used()]).toEqual([true, false]);
  pad.hold('fire', false);
  expect(used()).toBe(false);
});

test('a release lets everything go until each control has been let go itself', () => {
  pad.left(1, 0);
  pad.hold('fire');
  pad.hold('pause');
  poll();
  actions.length = 0;
  device.release(false);
  expect(poll()).toMatchObject({ move: { x: 0, y: 0 }, fire: false, used: false });
  expect(actions).toEqual([]);
  pad.left(0, 0);
  pad.hold('fire', false);
  pad.hold('pause', false);
  poll();
  pad.left(1, 0);
  pad.hold('pause');
  expect(poll()).toMatchObject({ move: { x: 1, y: 0 }, used: true });
  expect(actions).toEqual(['pause']);
});

test('a pause that releases the device while it is polled does not press itself again', () => {
  const pausing = new GamepadDevice(
    (action) => {
      actions.push(action);
      if (action === 'pause') pausing.release(false);
    },
    { pads: () => pads },
  );
  pad.hold('pause');
  pausing.poll(settings);
  pausing.poll(settings);
  pausing.poll(settings);
  expect(actions).toEqual(['pause']);
  pausing.dispose();
});

test('blur and a hidden page release the pad', () => {
  for (const leave of [() => dom.blur(), () => dom.visibility(true)]) {
    pad.hold('fire');
    expect(poll().fire).toBe(true);
    actions.length = 0;
    leave();
    expect(actions).toEqual(['release-fire']);
    expect(poll().fire).toBe(false);
    pad.hold('fire', false);
    poll();
  }
});

test('a disconnected pad releases everything it held', () => {
  pad.left(1, 0);
  pad.right(0, 1);
  pad.hold('fire');
  pad.hold('secondary');
  poll();
  pads = [null, null];
  expect(poll()).toEqual({
    move: { x: 0, y: 0 },
    held: { x: false, y: false },
    fire: false,
    secondary: false,
    aim: null,
    used: false,
  });
  expect(actions).toEqual(['release-fire']);
  // Back again, still held: that is a new use.
  pads = [pad.pad];
  expect(poll()).toMatchObject({ move: { x: 1, y: 0 }, fire: true, used: true });
});

test('only a connected pad with the standard mapping is read', () => {
  pad.raw.mapping = '';
  pad.hold('fire');
  expect(poll()).toMatchObject({ fire: false, used: false });
  pad.raw.mapping = 'standard';
  pad.raw.connected = false;
  expect(poll().fire).toBe(false);
});

test('a browser without gamepads, or one that refuses them, gives an idle device', () => {
  const saved = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const read = (navigator: unknown) => {
    Object.defineProperty(globalThis, 'navigator', { configurable: true, value: navigator });
    const plain = new GamepadDevice(() => {});
    const input = plain.poll(settings);
    plain.dispose();
    return input;
  };
  try {
    expect(read({}).used).toBe(false);
    expect(
      read({
        getGamepads: () => {
          throw new Error('SecurityError');
        },
      }).used,
    ).toBe(false);
    pad.hold('fire');
    expect(read({ getGamepads: () => pads }).fire).toBe(true);
  } finally {
    if (saved) Object.defineProperty(globalThis, 'navigator', saved);
  }
});

test('the pad takes the game over when used and gives it up to the keyboard and mouse', () => {
  let fireStops = 0;
  const game = new GameInput(
    dom.hostElement,
    () => settings,
    () => {},
    () => {},
    () => fireStops++,
    { devices: [(emit) => new GamepadDevice(emit, { pads: () => pads })] },
  );
  dom.keydown('KeyW');
  expect(game.frame().move).toEqual({ x: 0, y: -1 });
  // A resting stick that reads a little off centre takes nothing.
  pad.left(0.1, 0.1);
  expect(game.frame().move).toEqual({ x: 0, y: -1 });
  pad.left(1, 0);
  pad.right(0, 1);
  pad.hold('fire');
  expect(game.frame()).toMatchObject({
    move: { x: 1, y: 0 },
    fire: true,
    aim: { x: cx, y: cy + STICK_AIM_DISTANCE },
  });
  // The key still held is no new use; a new press takes the game back, movement and fire.
  expect(game.frame().move).toEqual({ x: 1, y: 0 });
  dom.keydown('KeyA');
  expect(game.frame()).toMatchObject({
    fire: false,
    move: { x: -Math.SQRT1_2, y: -Math.SQRT1_2 },
  });
  // The trigger let go on the pad, which is not in control, leaves the fire alone.
  pad.hold('fire', false);
  game.frame();
  expect(fireStops).toBe(0);
  // Both used in the same step: the one in control keeps it.
  dom.keydown('KeyS');
  pad.hold('fire');
  expect(game.frame().fire).toBe(false);
  game.dispose();
});

test('with no device in control, the keyboard and mouse win a tie with the pad', () => {
  const game = new GameInput(
    dom.hostElement,
    () => settings,
    () => {},
    () => {},
    () => {},
    { devices: [(emit) => new GamepadDevice(emit, { pads: () => pads })] },
  );
  dom.keydown('KeyW');
  pad.left(1, 0);
  expect(game.frame().move).toEqual({ x: 0, y: -1 });
  game.dispose();
});
