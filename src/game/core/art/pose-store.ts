import type { Tank, TankDesign, TankPart } from '../types';
import { Random } from '../math';
import { partById } from '../../data/catalog';
import { INFECTED_ART } from '../../data/status-art';
import {
  observeActorArtwork,
  readActorArtworkPhase,
  unobserveActorArtwork,
  unobserveActorArtworkFor,
} from '../actor-artwork';
import { protectionRadius } from '../protection-size';
import { ArtClip } from './art-clip';
import type { ArtLibrary } from './art-library';
import { MountedParts, PartPlayback } from './part-playback';
import { StatusPlayback } from './status-playback';
import { partSize } from './tank-shapes';

interface ForcefieldClone {
  design: TankDesign;
  generation: number;
  parts: Map<string, ArtClip>;
  radius: number;
}

/**
 * The animation poses of every tank, created the first time something reads them and caught up
 * to the tank's art age on each read. Hit tests and sizes read these poses, so they decide what
 * can be hit. The world owns one store and holds its poses strongly until the tank's artwork is
 * released (`release`, `releaseAllBut`), so nothing depends on when memory is freed.
 */
export class PoseStore {
  private partClips = new Map<Tank, MountedParts>();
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
  private frozenParts = new WeakMap<Tank, MountedParts>();
  private freeze(tank: Tank) {
    const owner = this.partClips.get(tank);
    if (!owner) return;
    this.frozenParts.set(tank, owner);
    unobserveActorArtworkFor(tank, this);
  }
  /** The tank left the world: its poses are dropped, so nothing keeps the tank alive. */
  release(tank: Tank) {
    this.freeze(tank);
    this.partClips.delete(tank);
    this.infections.delete(tank);
    this.forcefieldClones.delete(tank);
    this.statuses.release(tank);
  }
  /** Field unload: only the tanks the world still holds keep their poses. */
  releaseAllBut(kept: ReadonlySet<Tank>) {
    for (const tank of [...this.partClips.keys()]) if (!kept.has(tank)) this.freeze(tank);
    for (const map of [this.partClips, this.infections, this.forcefieldClones])
      for (const tank of map.keys()) if (!kept.has(tank)) map.delete(tank);
    this.statuses.releaseAllBut(kept);
  }
  partClip(tank: Tank, part: TankPart) {
    const frozen = this.partClips.has(tank) ? undefined : this.frozenParts.get(tank);
    if (frozen) {
      const held = frozen.parts.get(part.key)?.playback;
      if (held) return held.clip;
      // A part nobody read before the release is built once, caught up to the frozen frame.
      const state = readActorArtworkPhase(tank);
      const playback = new PartPlayback(this.newPartClip(tank, part));
      frozen.parts.set(part.key, { part, playback });
      return state ? playback.present(state, part.y) : playback.advance(tank.artAge + 1, part.y);
    }
    let owner = this.partClips.get(tank);
    if (!owner || owner.design !== tank.design) {
      owner = new MountedParts(tank.design);
      this.partClips.set(tank, owner);
      observeActorArtwork(tank, this, owner);
    }
    const state = readActorArtworkPhase(tank);
    const age = tank.artAge + 1;
    let playback = owner.parts.get(part.key)?.playback;
    if (!playback || (!state && playback.clip.age > age)) {
      // Painting/contact queries share a private stream rather than consuming gameplay RNG.
      playback = new PartPlayback(this.newPartClip(tank, part));
      owner.parts.set(part.key, { part, playback });
    }
    const play = tank.guns.find((g) => g.part.key === part.key)?.mountedPlay;
    if (state) return playback.present(state, part.y, play);
    return playback.advance(
      age,
      part.y,
      tank.guns.find((g) => g.part.key === part.key)?.mountedPlay,
    );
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
  /** Every playback this store registered stops advancing; its poses are dropped. */
  dispose() {
    this.partClips.clear();
    this.frozenParts = new WeakMap();
    unobserveActorArtwork(this);
    this.infections.clear();
    this.forcefieldClones.clear();
    this.statuses = new StatusPlayback(this.art);
  }
}
