/**
 * The look's own randomness: seeded from what a record names, never from the sim's `Random`
 * (`core/math.ts`), so drawing an effect can never move a rule's random stream.
 */

/** A 32-bit hash of a tank, a part key and a frame (FNV-1a over their text). */
export function fxSeed(
  tankId: string | number,
  part: string | number | null,
  frame: number,
): number {
  const text = `${tankId}|${part ?? ''}|${frame}`;
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/** mulberry32: the same seed gives the same sequence of numbers in [0, 1). */
export function fxRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
