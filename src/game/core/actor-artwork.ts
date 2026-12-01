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
const playbacks = new WeakMap<Tank, Map<object, ActorArtworkPlayback>>();
/** A source's new playback for a tank replaces its previous one, which stops advancing. */
export function observeActorArtwork(tank: Tank, source: object, playback: ActorArtworkPlayback) {
  let observers = playbacks.get(tank);
  if (!observers) playbacks.set(tank, (observers = new Map()));
  observers.set(source, playback);
}
export function actorPlaybackCount(tank: Tank) {
  return playbacks.get(tank)?.size ?? 0;
}
export function advanceActorPlayback(tank: Tank, entering = false) {
  for (const playback of playbacks.get(tank)?.values() ?? []) {
    if (entering) playback.enterFrame(tank);
    else playback.advanceArtwork(tank);
  }
}
