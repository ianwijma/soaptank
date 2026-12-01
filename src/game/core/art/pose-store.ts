import type { StatusDecoration, Tank, TankPart } from '../types';
import { Random } from '../math';
import { partById } from '../../data/catalog';
import { INFECTED_ART } from '../../data/status-art';
import { protectionRadius } from '../protection-size';
import { ArtClip, type ArtClipView } from './art-clip';
import type { ArtLibrary } from './art-library';
import { PartPlayback, type ActorArtworkPhase } from './part-playback';
import { createStatusClips } from './status-playback';
import { partSize } from './tank-shapes';

interface ForcefieldClone {
  generation: number;
  parts: Map<string, { part: TankPart; clip: ArtClip }>;
  radius: number;
}

/** The poses a tank's attachments show. Each is made by a rule event and stepped each frame. */
interface Attachments {
  forcefield?: ForcefieldClone;
  status?: { decoration: StatusDecoration; clips: ArtClip[] };
  infection?: { startedAt: number; clip: ArtClip };
}

/** One tank's mounted poses, its attachments' poses and where its artwork stands in the frame. */
interface TankPose extends Attachments {
  state: ActorArtworkPhase;
  parts: Map<string, { part: TankPart; playback: PartPlayback }>;
}

/**
 * What the renderer, the components and the shape queries may do with the world's poses: read
 * them. Nothing here creates, advances or drops a pose, and the clips come as `ArtClipView`, so
 * code typed with this cannot move one. Only the simulation holds the `PoseStore` itself
 * (`World.poseStore`).
 */
export interface PoseReader {
  readonly art: ArtLibrary;
  readonly size: number;
  has(tank: Tank): boolean;
  phase(tank: Tank): Readonly<ActorArtworkPhase> | undefined;
  partClip(tank: Tank, part: TankPart): ArtClipView;
  statusClip(tank: Tank, index: number): ArtClipView;
  infectionClip(tank: Tank): ArtClipView;
  forcefieldRadius(tank: Tank): number;
  forcefieldPartClip(tank: Tank, part: TankPart): ArtClipView;
}

/**
 * The animation poses of every tank. The simulation creates a tank's poses at the rule events
 * that give it one and advances them once per frame; reading a pose never creates or advances
 * one. Hit tests and sizes read these poses, so they decide what can be hit, the same with or
 * without a renderer.
 *
 * - Mounted parts: created with the tank (`create`), stepped by `enter` and `exit`.
 * - Forcefield: created with a tank that has the part and where the field is set up again
 *   (`startForcefield`).
 * - Status marks and infection: created where the effect begins (`startStatus`,
 *   `startInfection`).
 * - Attachments are stepped by `advanceAttachments`, once per frame, after the art age moved.
 *
 * The world owns one store and holds its poses strongly until the tank's artwork is released
 * (`release`, `releaseAllBut`), so nothing depends on when memory is freed.
 */
export class PoseStore implements PoseReader {
  private live = new Map<Tank, TankPose>();
  constructor(readonly art: ArtLibrary) {}
  /**
   * A released tank's poses stop advancing and stay at their last frame for any reader that still
   * holds the tank. The lookup is never iterated, so garbage collection cannot change what a
   * read returns.
   */
  private frozen = new WeakMap<Tank, TankPose>();
  /**
   * A tank the world never built (a test's or a fixture's) has no animation: its parts, field,
   * marks and infection show their first frame. That is a function of the tank alone, so
   * remembering it does not depend on when anything reads it.
   */
  private unowned = new WeakMap<Tank, Attachments & { parts: Map<string, ArtClip> }>();
  /** The number of tanks whose poses the world still advances. */
  get size() {
    return this.live.size;
  }
  /** Whether the world advances this tank's poses (it was built by the world). */
  has(tank: Tank) {
    return this.live.has(tank);
  }
  /** A tank's poses, with its artwork at the constructor frame, before any script runs. */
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
    const pose: TankPose = { state, parts };
    this.live.set(tank, pose);
    if (tank.design.parts.some((part) => part.type === 5005)) this.startForcefield(tank);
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
    return this.poseOf(tank)?.state;
  }
  private poseOf(tank: Tank) {
    return this.live.get(tank) ?? this.frozen.get(tank);
  }
  /** The forcefield's fresh full-design clone, as the field is set up (again). */
  startForcefield(tank: Tank) {
    const pose = this.live.get(tank);
    if (pose) pose.forcefield = this.newForcefield(tank);
  }
  /** The status marks' clips, as the tank's current decoration begins. */
  startStatus(tank: Tank) {
    const pose = this.live.get(tank);
    if (pose) pose.status = this.newStatus(tank);
  }
  /** The infection pop's clip, as the infection begins. */
  startInfection(tank: Tank) {
    const pose = this.live.get(tank);
    if (pose) pose.infection = this.newInfection(tank);
  }
  /**
   * Moves the attachments' clips to the tank's art age. The art age moves in the artwork pass, so
   * this runs once per frame, after it. A forcefield that is detached, a status that ran out
   * and an infection that is over stop moving; the next start replaces them.
   */
  advanceAttachments(tank: Tank) {
    const pose = this.live.get(tank);
    if (!pose) return;
    if (pose.forcefield && tank.forcefieldAttached) {
      const age = tank.artAge - tank.forcefieldStartedAt + 1;
      for (const { part, clip } of pose.forcefield.parts.values()) clip.advance(age, part.y);
    }
    if (pose.status) {
      const { decoration, clips } = pose.status;
      if (tank.statusDecoration === decoration)
        for (const [i, clip] of clips.entries())
          clip.advance(decoration.artAge + 1, decoration.marks[i].y);
      else pose.status = undefined;
    }
    if (pose.infection && tank.status.infect > 0)
      pose.infection.clip.advance(tank.artAge - pose.infection.startedAt + 1);
  }
  private freeze(tank: Tank) {
    const pose = this.live.get(tank);
    if (pose) this.frozen.set(tank, pose);
    this.live.delete(tank);
  }
  /** The tank left the world: its poses are dropped, so nothing keeps the tank alive. */
  release(tank: Tank) {
    this.freeze(tank);
  }
  /** Field unload: only the tanks the world still holds keep their poses. */
  releaseAllBut(kept: ReadonlySet<Tank>) {
    for (const tank of [...this.live.keys()]) if (!kept.has(tank)) this.freeze(tank);
  }
  private firstFrames(tank: Tank) {
    let first = this.unowned.get(tank);
    if (!first) this.unowned.set(tank, (first = { parts: new Map() }));
    return first;
  }
  /** Reads a part's mounted pose. It never creates or advances one. */
  partClip(tank: Tank, part: TankPart) {
    const held = this.poseOf(tank)?.parts.get(part.key);
    if (held) return held.playback.clip;
    const first = this.firstFrames(tank);
    let clip = first.parts.get(part.key);
    if (!clip) {
      clip = this.newPartClip(tank, part);
      clip.advance(1, part.y);
      first.parts.set(part.key, clip);
    }
    return clip;
  }
  private newPartClip(tank: Tank, part: TankPart, clone = false) {
    // Painting/contact queries share a private stream rather than consuming gameplay RNG.
    let seed = Math.imul(tank.uid + 1, 0x9e3779b1) ^ (clone ? 0x46f13d : 0);
    if (clone) seed ^= Math.imul(tank.forcefieldGeneration, 0x85ebca6b);
    for (const c of part.key) seed = Math.imul(seed, 31) + c.charCodeAt(0);
    const random = new Random(seed >>> 0 || 1);
    return new ArtClip(partById(part.type)!.symbol, this.art, () => random.next());
  }
  /** Stopped root frames retain independent children; stun roots keep playing. */
  statusClip(tank: Tank, index: number) {
    const held = this.poseOf(tank)?.status;
    if (held && held.decoration === tank.statusDecoration) return held.clips[index];
    const first = this.firstFrames(tank);
    if (first.status?.decoration !== tank.statusDecoration) first.status = this.newStatus(tank);
    return first.status!.clips[index];
  }
  /** The marks start at their first retained frame; the art age moves them from there. */
  private newStatus(tank: Tank) {
    const decoration = tank.statusDecoration!;
    return { decoration, clips: createStatusClips(tank, decoration, this.art) };
  }
  /** Nine independently initialized infection-pop clips share paint/contact identity. */
  infectionClip(tank: Tank) {
    const held = this.poseOf(tank)?.infection;
    if (held?.startedAt === tank.infectStartedAt) return held.clip;
    const first = this.firstFrames(tank);
    if (first.infection?.startedAt !== tank.infectStartedAt)
      first.infection = this.newInfection(tank);
    return first.infection.clip;
  }
  private newInfection(tank: Tank) {
    const random = new Random(
      (Math.imul(tank.uid + 1, 0x9e3779b1) ^ tank.infectStartedAt ^ 0x1f3ec7ed) >>> 0 || 1,
    );
    const clip = new ArtClip(INFECTED_ART, this.art, () => random.next());
    clip.advance(1); // The infection starts at its first frame; the art age moves it from there.
    return { startedAt: tank.infectStartedAt, clip };
  }
  private newForcefield(tank: Tank): ForcefieldClone {
    const parts = new Map<string, { part: TankPart; clip: ArtClip }>();
    const children = tank.design.parts.map((part) => {
      const pose = this.art.hasPartTimeline(part.type)
        ? this.newPartClip(tank, part, true)
        : undefined;
      pose?.advance(1, part.y);
      if (pose) parts.set(part.key, { part, clip: pose });
      return { x: part.x, y: part.y, ...partSize(this.art, tank, part, pose, true) };
    });
    // A new field starts at its first frame and moves with the art age from there.
    return { generation: tank.forcefieldGeneration, parts, radius: protectionRadius(children) };
  }
  private forcefieldOf(tank: Tank) {
    const held = this.poseOf(tank)?.forcefield;
    if (held?.generation === tank.forcefieldGeneration) return held;
    const first = this.firstFrames(tank);
    if (first.forcefield?.generation !== tank.forcefieldGeneration)
      first.forcefield = this.newForcefield(tank);
    return first.forcefield;
  }
  forcefieldRadius(tank: Tank) {
    return this.forcefieldOf(tank).radius;
  }
  forcefieldPartClip(tank: Tank, part: TankPart) {
    return this.forcefieldOf(tank).parts.get(part.key)!.clip;
  }
  /** Every pose the store holds is dropped, so nothing advances. */
  dispose() {
    this.live.clear();
    this.frozen = new WeakMap();
    this.unowned = new WeakMap();
  }
}
