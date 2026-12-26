'use client';
import { useLayoutEffect, useRef, type RefObject } from 'react';
import { KIT_LOOKS, type KitTone, type KitWater } from '@/game/render/kit/tones';
import {
  kick,
  restingMotion,
  stepMotion,
  type KitGoal,
  type KitMotion,
  type KitTouch,
} from '@/game/render/kit/motion';
import {
  KIT_MARGIN,
  KitPainter,
  type KitKnob,
  type KitShape,
  type KitSpot,
} from '@/game/render/kit/painter';
import type { Foam } from '@/game/render/menu-foam';
import { deviceReducedMotion } from '@/game/render/reduced-motion';
import { kitResolution, menuReefPixelRatio } from '@/game/render/sharpness';
import { RenderScaleSource } from '@/game/services/render-scale';

/**
 * The skins of the kit's parts on the page. Each part has a small canvas behind its content, so
 * stacking, clipping and moving stay the page's own work; one painter fills them all. Frames are only
 * asked for while something moves: a part at rest costs nothing, which matters over a running game.
 */
export interface SkinState {
  tone: KitTone;
  water: KitWater;
  /** Reacts to the pointer and the keyboard. */
  pressable?: boolean;
  /** A switch: on or off. */
  on?: boolean;
  /** A choice: its chosen button is the child with `aria-pressed="true"`. */
  choice?: boolean;
}
interface Skin {
  canvas: HTMLCanvasElement;
  node: HTMLElement;
  state: SkinState;
  touch: KitTouch;
  motion: KitMotion | null;
  seed: number;
  /** Has to be measured and painted again. */
  stale: boolean;
}

const skins = new Set<Skin>();
/** How sharp the screen is; a window that moves to another screen has its parts painted again. */
const ratio = new RenderScaleSource();
ratio.subscribe(refreshAll);
/**
 * It holds a graphics context, of which a phone has few (docs/photoreal-only-spec.md, section 5): made
 * when there is something to paint, given back a moment after the last painting. The parts keep their
 * pictures. `null`: this browser has no WebGL 2.
 */
let painter: KitPainter | null | undefined;
const REST = 3000;
let resting: ReturnType<typeof setTimeout> | undefined;
let frame = 0;
let before = 0;
let made = 0;
let sizes: ResizeObserver | undefined;

function wake() {
  if (frame || painter === null) return;
  before = performance.now();
  frame = requestAnimationFrame(step);
}
function letGo() {
  // (`null` stays: this browser has nothing to give back and nothing to try again.)
  if (!painter) return;
  painter.release();
  painter = undefined;
}
let blocks = 0;
/**
 * Lets the context go and makes none until the returned call: the parts wait, and go on then. For the
 * game's repair, which needs the context to itself (`GamePicture`'s `block`).
 */
export function blockKit(): () => void {
  blocks++;
  letGo();
  let over = false;
  return () => {
    if (over) return;
    over = true;
    if (--blocks === 0) wake();
  };
}
/**
 * Paints what is due. Nothing when the context is lost, or none can be had. If it worked before, that is
 * a shortage that passes: a moment later a new painter tries again, not sooner.
 */
let short = false;
let worked = false;
function withPainter<T>(use: (painter: KitPainter, resolution: number) => T | null): T | null {
  if (short || blocks || painter === null) return null;
  clearTimeout(resting);
  painter ??= KitPainter.make() ?? (worked ? undefined : null);
  if (painter === null) return null;
  const spots = painter ? use(painter, kitResolution(ratio.current)) : null;
  worked ||= !!spots;
  short = !spots;
  if (short) letGo();
  resting = setTimeout(() => {
    letGo();
    if (!short) return;
    short = false;
    wake();
  }, REST);
  return spots;
}
const paint = (shapes: readonly KitShape[]) =>
  withPainter((painter, resolution) => painter.paint(shapes, resolution));
/** Puts what lies at a spot of the sheet on a canvas of that size, in place of what it has. */
function copy(canvas: HTMLCanvasElement, spot: KitSpot) {
  if (canvas.width !== spot.width) canvas.width = spot.width;
  if (canvas.height !== spot.height) canvas.height = spot.height;
  const context = canvas.getContext('2d')!,
    { x, y, width, height } = spot;
  context.globalCompositeOperation = 'copy';
  context.drawImage(painter!.sheet, x, y, width, height, 0, 0, width, height);
  context.globalCompositeOperation = 'source-over';
  return context;
}
/** This device cannot make the foam's program: it is not asked again, and the plain bubbles stay. */
let noFoam = false;
/**
 * Paints a lump of foam on a canvas, with the painter of the parts: no graphics context of its own.
 * `picture` is the canvas's size and the lump's middle in it, CSS pixels. Answers with the canvas to
 * draw on further, at `ratio` canvas pixels to a CSS pixel; null when it could not be painted now.
 */
export function paintFoam(
  canvas: HTMLCanvasElement,
  foam: Foam,
  picture: { width: number; height: number; x: number; y: number },
): { context: CanvasRenderingContext2D; ratio: number } | null {
  if (noFoam) return null;
  const spot = withPainter((painter) => {
    try {
      return painter.paintFoam(foam, picture, menuReefPixelRatio());
    } catch (problem) {
      noFoam = true;
      console.warn('kit: no foam', problem);
      return null;
    }
  });
  return spot && { context: copy(canvas, spot), ratio: spot.width / picture.width };
}
/** Has every part measured and painted again; the shell calls it when the stage's scale changes. */
export function refreshAll() {
  for (const skin of skins) skin.stale = true;
  wake();
}
/** The player's choice, which the shell keeps on the page (decision 150); else the device's. */
function reducedMotion() {
  const chosen = document.documentElement.dataset.reducedMotion;
  return chosen ? chosen === 'on' : deviceReducedMotion();
}
function goalOf({ node, state }: Skin): KitGoal {
  if (state.on !== undefined) return { at: state.on ? 1 : 0, half: 0 };
  const chosen = state.choice && node.querySelector<HTMLElement>('[aria-pressed="true"]');
  if (!chosen) return { at: 0, half: 0 };
  return {
    at: (chosen.offsetLeft + chosen.offsetWidth / 2) / (node.offsetWidth || 1),
    half: chosen.offsetWidth / 2,
  };
}
/** What lies in the part now: it stretches while it slides. */
function knobOf(state: SkinState, motion: KitMotion, width: number, height: number) {
  if (state.on !== undefined) {
    const inset = height * 0.09,
      radius = height / 2 - inset,
      stretch = Math.min(Math.abs(motion.atSpeed) * height * 0.024, height * 0.24);
    return {
      x: (motion.at * 2 - 1) * (width / 2 - height / 2),
      halfWidth: radius + stretch,
      halfHeight: radius - stretch * 0.25,
      sun: false,
      liquid: Math.min(1, Math.max(0, motion.at * 1.6)),
    } satisfies KitKnob;
  }
  if (!state.choice || !motion.half) return undefined;
  const stretch = Math.min(Math.abs(motion.atSpeed) * height * 0.11, height * 0.26);
  return {
    x: motion.at * width - width / 2,
    halfWidth: motion.half + stretch,
    halfHeight: height * 0.41 - stretch * 0.2,
    sun: true,
    liquid: 0,
  } satisfies KitKnob;
}
function step(now: number) {
  frame = 0;
  const seconds = (now - before) / 1000,
    still = reducedMotion(),
    due: Skin[] = [],
    shapes: KitShape[] = [];
  before = now;
  let moving = false;
  for (const skin of skins) {
    const { node, state } = skin,
      goal = goalOf(skin);
    if (!skin.motion || still) {
      const now = { ...restingMotion(goal), lit: skin.touch === 'none' ? 0 : 1 },
        { motion } = skin;
      if (!motion || motion.at !== now.at || motion.half !== now.half || motion.lit !== now.lit)
        skin.stale = true;
      skin.motion = now;
    } else if (stepMotion(skin.motion, skin.touch, goal, seconds)) {
      moving = true;
      skin.stale = true;
    }
    if (!skin.stale) continue;
    const width = node.offsetWidth,
      height = node.offsetHeight;
    // Not on the screen: it is painted once the size observer sees it.
    if (!width || !height) continue;
    due.push(skin);
    shapes.push({
      width,
      height,
      scale: node.getBoundingClientRect().width / width,
      look: KIT_LOOKS[state.water][state.tone],
      seed: skin.seed,
      lit: skin.motion.lit,
      sway: skin.motion.sway,
      knob: knobOf(state, skin.motion, width, height),
    });
  }
  const spots = due.length ? paint(shapes) : [];
  // The parts are still due.
  if (!spots) return;
  for (const [i, spot] of spots.entries()) {
    const { canvas, node } = due[i]!,
      { width, height, scale } = shapes[i]!,
      margin = KIT_MARGIN / scale;
    if (canvas.width !== spot.width || canvas.height !== spot.height)
      Object.assign(canvas.style, {
        left: `${-margin}px`,
        top: `${-margin}px`,
        width: `${width + 2 * margin}px`,
        height: `${height + 2 * margin}px`,
      });
    copy(canvas, spot);
    // Until now it had its plain look (`kit.css`).
    node.dataset.kitSkin = '';
    // The film may still be moving; a part that lies still is done.
    due[i]!.stale = false;
  }
  if (moving) frame = requestAnimationFrame(step);
}
/** A hidden page holds no context: a phone takes those first. */
let unhide: (() => void) | undefined;
function onVisibility() {
  if (document.visibilityState === 'hidden') unhide ??= blockKit();
  else {
    unhide?.();
    unhide = undefined;
  }
}
function add(skin: Skin) {
  if (painter === null) return;
  if (!sizes) {
    sizes = new ResizeObserver((entries) => {
      const nodes = new Set(entries.map(({ target }) => target));
      for (const one of skins) if (nodes.has(one.node)) one.stale = true;
      wake();
    });
    document.addEventListener('visibilitychange', onVisibility);
    onVisibility();
  }
  // The stage's scale changes with the window, which no size observer reports.
  if (!skins.size) {
    window.addEventListener('resize', refreshAll);
    ratio.start();
  }
  skins.add(skin);
  sizes.observe(skin.node);
  wake();
}
function remove(skin: Skin) {
  skins.delete(skin);
  sizes?.unobserve(skin.node);
  if (skins.size) return;
  window.removeEventListener('resize', refreshAll);
  ratio.dispose();
}

/** Paints the parent of the canvas as a kit part. The canvas is the parent's first child. */
export function useSkin(state: SkinState): RefObject<HTMLCanvasElement | null> {
  const ref = useRef<HTMLCanvasElement>(null),
    held = useRef<Skin | null>(null);
  useLayoutEffect(() => {
    const canvas = ref.current,
      node = canvas?.parentElement;
    if (!canvas || !node) return;
    const skin: Skin = {
      canvas,
      node,
      state,
      touch: 'none',
      motion: null,
      seed: (made++ * 1.7) % 6.3,
      stale: true,
    };
    held.current = skin;
    add(skin);
    const listening = new AbortController(),
      { signal } = listening;
    let over = false,
      down = false;
    const touch = () => {
      const next = !skin.state.pressable
        ? 'none'
        : down
          ? 'down'
          : over || node.matches(':focus-visible')
            ? 'over'
            : 'none';
      if (next === skin.touch) return;
      skin.touch = next;
      if (skin.motion) kick(skin.motion, next);
      wake();
    };
    const listen = (type: string, change: (event: Event) => void) =>
      node.addEventListener(
        type,
        (event) => {
          change(event);
          touch();
        },
        { signal },
      );
    // A finger is only there while it presses.
    listen('pointerenter', (event) => (over = (event as PointerEvent).pointerType !== 'touch'));
    listen('pointerleave', () => (over = down = false));
    listen('pointerdown', () => (down = true));
    for (const type of ['pointerup', 'pointercancel']) listen(type, () => (down = false));
    for (const type of ['focus', 'blur']) listen(type, () => {});
    return () => {
      listening.abort();
      remove(skin);
      held.current = null;
    };
    // Once: the part itself stays the same, and its state is handed over below.
  }, []);
  // After every render: a choice moves with its children's attributes.
  useLayoutEffect(() => {
    const skin = held.current;
    if (!skin) return;
    if (skin.state.tone !== state.tone || skin.state.water !== state.water) skin.stale = true;
    skin.state = state;
    wake();
  });
  return ref;
}
