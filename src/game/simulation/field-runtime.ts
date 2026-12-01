import type { Effect, Field, Pickup, Projectile, Tank } from '../core/types';
import { isArtwork, type EffectRequest, type RegisteredEffects } from './registered-effects';

/** Live Bubblefield collections. Revisits restore enemies, never this detached runtime. */
export class FieldRuntime {
  constructor(
    readonly field: Field,
    private effectsOwner: RegisteredEffects,
  ) {}
  /** Death callbacks queue removal; normal Run flushes before the next actor pass. */
  enemyRemovals: Tank[] = [];
  allyRemovals: Tank[] = [];
  bullets: Projectile[] = [];
  pickups: Pickup[] = [];
  get effects() {
    return this.effectsOwner.effectsFor(this.field);
  }
  private effectRequests: EffectRequest[] = [];
  /** Compatibility artwork read; requests, rather than this snapshot, own the queue. */
  get effectQueue(): readonly Effect[] {
    return this.effectRequests.map(({ clip }) => clip).filter(isArtwork);
  }
  /** Raw queue arguments remain separate from actual clip display setters. */
  get queuedEffectRequests(): readonly EffectRequest[] {
    return Object.freeze([...this.effectRequests]);
  }
  queueEffect(request: EffectRequest) {
    this.effectRequests.push(request);
  }
  flushEffects(register: (request: EffectRequest) => void) {
    // The live queue is traversed and only replaced after a successful tail.
    for (const request of this.effectRequests) register(request);
    this.clearEffectQueue();
  }
  /** Dropped requests that never got a parent stop animating with the queue. */
  clearEffectQueue() {
    this.releaseQueuedEffects();
    this.effectRequests = [];
  }
  /** This field never flushes again: its queued effects stop animating. */
  releaseQueuedEffects() {
    for (const { clip } of this.effectRequests)
      if (isArtwork(clip) && !this.effectsOwner.parent(clip))
        this.effectsOwner.artwork.release(clip);
  }
  allies: Tank[] = [];
  get queuedCarriers() {
    return this.effectRequests.map(({ clip }) => clip).filter((clip) => !isArtwork(clip));
  }
  /** Logical scheduled carriers. Neither this nor queuedCarriers is a parent query. */
  get pending() {
    return [...this.queuedCarriers, ...this.effectsOwner.pendingFor(this.field)];
  }
  collectTimer = -1;
  shootTimer = -1;
  apocalypse = false;
}
