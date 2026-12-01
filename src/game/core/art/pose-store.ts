import type { Tank, TankDesign, TankPart } from '../types';
import { Random } from '../math';
import { partById } from '../../data/catalog';
import { INFECTED_ART } from '../../data/status-art';
import { protectionRadius } from '../protection-size';
import { ArtClip } from './art-clip';
import type { ArtLibrary } from './art-library';
import { PartPlayback, type ActorArtworkPhase } from './part-playback';
import { StatusPlayback } from './status-playback';
import { partSize } from './tank-shapes';

interface ForcefieldClone {
  design: TankDesign;
  generation: number;
  parts: Map<string, ArtClip>;
  radius: number;
}

/** One tank's mounted poses and where its artwork stands in the frame. */
interface TankPose {
  state: ActorArtworkPhase;
  parts: Map<string, { part: TankPart; playback: PartPlayback }>;
}

/**
 * The animation poses of every tank. The simulation creates a tank's mounted poses with the
 * tank (`create`) and advances them once per frame (`enter`, `exit`); reading a pose never
 * creates or advances one. Hit tests and sizes read these poses, so they decide what can be
 * hit, the same with or without a renderer. The world owns one store and holds its poses
 * strongly until the tank's artwork is released (`release`, `releaseAllBut`), so nothing
 * depends on when memory is freed.
 *
 * Forcefield, status and infection poses are still created and caught up when they are read.
 */
export class PoseStore {
  private live = new Map<Tank, TankPose>();
  private infections = new Map<Tank, { startedAt: number; clip: ArtClip }>();
  private statuses: StatusPlayback;
  private forcefieldClones = new Map<Tank, ForcefieldClone>();
  constructor(readonly art: ArtLibrary) {
    this.statuses = new StatusPlayback(art);
  }
  /**
   * A released tank's mounted pose stops advancing and stays at its last frame for any reader
   * that still holds the tank. The lookup is never iterated, so garbage collection cannot change
   * what a read returns.
   */
  private frozen = new WeakMap<Tank, TankPose>();
  /**
   * A tank the world never built (a test's or a fixture's) has no animation: each part shows its
   * first frame. That is a function of the tank and the part alone, so remembering it does not
   * depend on when anything reads it.
   */
  private unowned = new WeakMap<Tank, Map<string, ArtClip>>();
  /** The number of tanks whose mounted poses the world still advances. */
  get size() {
    return this.live.size;
  }
  /** Whether the world advances this tank's mounted poses (it was built by the world). */
  has(tank: Tank) {
    return this.live.has(tank);
  }
  /** A tank's mounted poses, with its artwork at the constructor frame, before any script runs. */
  create(tank: Tank) {
    if (this.live.has(tank)) return;
    const state: ActorArtworkPhase = { frame: 0, phase: 'constructor' };
    const parts = new Map<string, { part: TankPart; playback: PartPlayback }>();
    for (const part of tank.design.parts) {
      if (!this.art.hasPartTimeline(part.type)) continue;
      // Parts sharing a key share one pose, and the first such mount in design order owns it.
      if (parts.has(part.key)) continue;
      const playback = new PartPlayback(this.newPartClip(tank, part));
      playback.present(state, part.y);
      parts.set(part.key, { part, playback });
    }
    this.live.set(tank, { state, parts });
  }
  /** Timelines enter before Main reads geometry or writes mounted placement. */
  enter(tank: Tank, frame: number) {
    this.step(tank, { frame, phase: 'enter' });
  }
  /** Current scripts run after Main. */
  exit(tank: Tank, frame: number) {
    this.step(tank, { frame, phase: 'exit' });
  }
  private step(tank: Tank, state: ActorArtworkPhase) {
    const pose = this.live.get(tank);
    if (!pose) return;
    pose.state = state;
    for (const { part, playback } of pose.parts.values()) {
      const play = tank.guns.find((gun) => gun.part.key === part.key)?.mountedPlay;
      playback.present(state, part.y, play);
    }
  }
  /** The frame and half-frame the tank's artwork stands at, kept after a release. */
  phase(tank: Tank) {
    return (this.live.get(tank) ?? this.frozen.get(tank))?.state;
  }
  private freeze(tank: Tank) {
    const pose = this.live.get(tank);
    if (pose) this.frozen.set(tank, pose);
    this.live.delete(tank);
  }
  /** The tank left the world: its poses are dropped, so nothing keeps the tank alive. */
  release(tank: Tank) {
    this.freeze(tank);
    this.infections.delete(tank);
    this.forcefieldClones.delete(tank);
    this.statuses.release(tank);
  }
  /** Field unload: only the tanks the world still holds keep their poses. */
  releaseAllBut(kept: ReadonlySet<Tank>) {
    for (const tank of [...this.live.keys()]) if (!kept.has(tank)) this.freeze(tank);
    for (const map of [this.infections, this.forcefieldClones])
      for (const tank of map.keys()) if (!kept.has(tank)) map.delete(tank);
    this.statuses.releaseAllBut(kept);
  }
  /** Reads a part's mounted pose. It never creates or advances one. */
  partClip(tank: Tank, part: TankPart) {
    const held = (this.live.get(tank) ?? this.frozen.get(tank))?.parts.get(part.key);
    if (held) return held.playback.clip;
    let first = this.unowned.get(tank);
    if (!first) this.unowned.set(tank, (first = new Map()));
    let clip = first.get(part.key);
    if (!clip) {
      clip = this.newPartClip(tank, part);
      clip.advance(1, part.y);
      first.set(part.key, clip);
    }
    return clip;
  }
  newPartClip(tank: Tank, part: TankPart, clone = false) {
    let seed = Math.imul(tank.uid + 1, 0x9e3779b1) ^ (clone ? 0x46f13d : 0);
    if (clone) seed ^= Math.imul(tank.forcefieldGeneration, 0x85ebca6b);
    for (const c of part.key) seed = Math.imul(seed, 31) + c.charCodeAt(0);
    const random = new Random(seed >>> 0 || 1);
    return new ArtClip(partById(part.type)!.symbol, this.art, () => random.next());
  }
  /** Stopped root frames retain independent children; stun roots keep playing. */
  statusClip(tank: Tank, index: number) {
    return this.statuses.clip(tank, index);
  }
  /** Nine independently initialized infection-pop clips share paint/contact identity. */
  infectionClip(tank: Tank) {
    const age = tank.artAge - tank.infectStartedAt + 1;
    let state = this.infections.get(tank);
    if (!state || state.startedAt !== tank.infectStartedAt || state.clip.age > age) {
      const random = new Random(
        (Math.imul(tank.uid + 1, 0x9e3779b1) ^ tank.infectStartedAt ^ 0x1f3ec7ed) >>> 0 || 1,
      );
      state = {
        startedAt: tank.infectStartedAt,
        clip: new ArtClip(INFECTED_ART, this.art, () => random.next()),
      };
      this.infections.set(tank, state);
    }
    state.clip.advance(age);
    return state.clip;
  }
  private forcefieldClone(tank: Tank) {
    let clone = this.forcefieldClones.get(tank);
    if (!clone || clone.design !== tank.design || clone.generation !== tank.forcefieldGeneration) {
      const parts = new Map<string, ArtClip>();
      const children = tank.design.parts.map((part) => {
        const pose = this.art.hasPartTimeline(part.type)
          ? this.newPartClip(tank, part, true)
          : undefined;
        pose?.advance(1, part.y);
        if (pose) parts.set(part.key, pose);
        return { x: part.x, y: part.y, ...partSize(this.art, tank, part, pose, true) };
      });
      clone = {
        design: tank.design,
        generation: tank.forcefieldGeneration,
        parts,
        radius: protectionRadius(children),
      };
      this.forcefieldClones.set(tank, clone);
    }
    return clone;
  }
  forcefieldRadius(tank: Tank) {
    return this.forcefieldClone(tank).radius;
  }
  forcefieldPartClip(tank: Tank, part: TankPart) {
    const pose = this.forcefieldClone(tank).parts.get(part.key)!;
    pose.advance(tank.artAge - tank.forcefieldStartedAt + 1, part.y);
    return pose;
  }
  /** Every pose the store holds is dropped, so nothing advances. */
  dispose() {
    this.live.clear();
    this.frozen = new WeakMap();
    this.unowned = new WeakMap();
    this.infections.clear();
    this.forcefieldClones.clear();
    this.statuses = new StatusPlayback(this.art);
  }
}
