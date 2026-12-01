import type { SpriteInfo } from '../core/art/art-types';
import { DisplayListCache } from '../core/art/display-list';
import { ArtClip, type ClipLine } from '../core/art/art-clip';
import type { Effect, Vec } from '../core/types';
import metadata from '../data/effect-clips.json';

const sprites = metadata.sprites as unknown as Record<number, SpriteInfo>;
const lists = new DisplayListCache();
const source = {
  spriteInfo: (id: number) => sprites[id],
  displayList(id: number, frame: number) {
    const sprite = sprites[id];
    return sprite ? lists.get(sprite, frame) : [];
  },
};

export interface RetainedEffectPlayback {
  readonly status: 'retained';
  readonly symbol: number;
  readonly totalFrames: number;
  readonly pose: ArtClip;
  /** The constructor's named child reference, independent of later depths/names. */
  readonly lineTarget?: ArtClip;
  readonly currentFrame: number;
}
export type EffectPlaybackRead =
  RetainedEffectPlayback | Readonly<{ status: 'unknown-clip' | 'procedural'; symbol?: number }>;

/** Pure read shared by renderer and future field geometry. No discovery/clock/entropy. */
export function readEffectPlayback(effect: Effect): EffectPlaybackRead {
  return (
    effect.playback ??
    Object.freeze({
      status: effect.kind === 'clip' ? 'unknown-clip' : 'procedural',
      symbol: effect.symbol,
    })
  );
}

interface Clock {
  pose: ArtClip;
  born: number;
  initialized: boolean;
  effect: Effect;
}

/** All15 plain constructors and their numeric descendants. No asset/browser services.
 * Stage roots remain independent of queue/engine/physical parents. A clock advances, in
 * insertion order, from construction until `release`; memory cleanup plays no part. A
 * released Effect or playback handle stays readable at its last pose.
 */
export class EffectPlayback {
  private cohort = 0;
  private clocks = new Set<Clock>();
  private lifetimes = new WeakMap<ArtClip, Clock>();
  get clockCount() {
    return this.clocks.size;
  }
  /** The effect is back in the world; a clock already advancing keeps its place. */
  retain(effect: Effect) {
    const clock = effect.playback && this.lifetimes.get(effect.playback.pose);
    if (clock) this.clocks.add(clock);
  }
  /** The effect left the world. */
  release(effect: Effect) {
    const clock = effect.playback && this.lifetimes.get(effect.playback.pose);
    if (clock) this.clocks.delete(clock);
  }
  construct(effect: Effect): RetainedEffectPlayback {
    if (effect.playback) return effect.playback;
    const root = metadata.roots.find((root) => root.symbol === effect.symbol);
    if (!root) throw new Error(`Unknown effect clip ${effect.symbol}`);
    const pose = new ArtClip(root.symbol, source, () => {
      throw new Error('Unexpected entropy in the effect graph');
    });
    pose.construct();
    const line = pose.placements.find((placement) => placement.name === 'line_mc');
    const clock: Clock = { pose, effect, born: this.cohort, initialized: false };
    const playback: RetainedEffectPlayback = Object.freeze({
      status: 'retained',
      symbol: root.symbol,
      totalFrames: root.frameCount,
      pose,
      lineTarget: line ? pose.children.get(line.depth)!.clip : undefined,
      get currentFrame() {
        return clock.pose.frame;
      },
    });
    Object.defineProperties(effect, {
      playback: { enumerable: true, value: playback },
      frame: { enumerable: true, get: () => clock.pose.frame },
    });
    this.lifetimes.set(pose, clock);
    this.clocks.add(clock);
    return playback;
  }
  /** Stage entry precedes Main and the world run, including current-frame completion reads. */
  enterFrame() {
    this.cohort++;
    for (const clock of this.clocks) {
      if (!clock.initialized) {
        clock.pose.enterFrame();
        clock.initialized = true;
      } else if (this.cohort >= clock.born + 2) clock.pose.enterFrame();
    }
  }
  /** Inside-ENTER births initialize before EXIT, holding1 through the next entry.
   * Every root constructor is plain; the existing2069 stop action runs normally.
   */
  exitFrame() {
    for (const clock of this.clocks) {
      if (!clock.initialized) {
        clock.pose.enterFrame();
        clock.initialized = true;
      }
      clock.pose.runFrameScripts();
      clock.effect.age++;
    }
  }
}

/** The graphics call targets the constructor's named child once; reads never redraw. */
export function drawEffectLine(effect: Effect, end: Vec) {
  const target = effect.playback?.lineTarget;
  if (!target) throw new Error('Effect has no retained line_mc');
  const line: ClipLine = Object.freeze({
    x: end.x,
    y: end.y,
    width: 2,
    color: 0xffffff,
    alpha: 0.3,
  });
  target.lines = Object.freeze([...target.lines, line]);
  target.invalidate();
}
