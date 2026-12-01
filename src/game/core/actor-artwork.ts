import type { Tank } from './types';

/** A host-owned stage pose, separate from compatibility artAge and gameplay Run. */
export interface ActorArtworkPhase {
  readonly frame: number;
  readonly phase: 'constructor' | 'enter' | 'exit';
}
/** Existing numeric playback only; neither phase discovers or constructs mounts. */
export interface ActorArtworkPlayback {
  enterFrame(tank: Tank): void;
  advanceArtwork(tank: Tank): void;
}
const phases = new WeakMap<Tank, ActorArtworkPhase>();
export function readActorArtworkPhase(tank: Tank) {
  return phases.get(tank);
}
export function setActorArtworkPhase(tank: Tank, state: ActorArtworkPhase) {
  phases.set(tank, state);
}
// One playback per source (an asset pack) and tank; records live exactly as long as the tank.
interface Observer {
  playback: ActorArtworkPlayback;
  generation: number;
}
const playbacks = new WeakMap<Tank, Map<object, Observer>>();
const generations = new WeakMap<object, number>();
const generation = (source: object) => generations.get(source) ?? 0;
/** A source's new playback for a tank replaces its previous one, which stops advancing. */
export function observeActorArtwork(tank: Tank, source: object, playback: ActorArtworkPlayback) {
  let observers = playbacks.get(tank);
  if (!observers) playbacks.set(tank, (observers = new Map()));
  observers.set(source, { playback, generation: generation(source) });
}
/** One source stops advancing its playback for one tank (the tank left the world). */
export function unobserveActorArtworkFor(tank: Tank, source: object) {
  playbacks.get(tank)?.delete(source);
}
/** The source is disposed: every playback it registered stops advancing, on any tank. */
export function unobserveActorArtwork(source: object) {
  generations.set(source, generation(source) + 1);
}
function liveObservers(tank: Tank) {
  const observers = playbacks.get(tank);
  if (observers)
    for (const [source, observer] of observers)
      if (observer.generation !== generation(source)) observers.delete(source);
  return observers;
}
export function actorPlaybackCount(tank: Tank) {
  return liveObservers(tank)?.size ?? 0;
}
export function advanceActorPlayback(tank: Tank, entering = false) {
  for (const { playback } of liveObservers(tank)?.values() ?? []) {
    if (entering) playback.enterFrame(tank);
    else playback.advanceArtwork(tank);
  }
}
