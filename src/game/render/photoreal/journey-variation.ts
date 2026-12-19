// The photoreal pinch-off journey's variation (docs/photoreal-journey-spec.md): everything that may
// differ from one crossing to the next comes from one seed, render side only. Ported from
// `makeVariation` and `rng` in `design/photoreal-lab/live/journeys/journeys.js`; the ranges are the
// lab's. The rules draw nothing for it, and nothing here moves or turns the tank.

/** The lab's seeded generator (mulberry32). Same seed, same sequence. */
export function mulberry32(seed: number): () => number {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Where a crossing came from and went to, and the step it began on: what the seed is made of. */
export interface JourneySeedInput {
  fromCol: number;
  fromRow: number;
  toCol: number;
  toRow: number;
  /** `world.stats.frames - transit.age`: the frame the jump happened on. */
  jumpFrame: number;
}

/** A 32-bit hash of the crossing (FNV-1a over the five integers). */
export function journeySeed(input: JourneySeedInput): number {
  let h = 0x811c9dc5;
  for (const value of [input.fromCol, input.fromRow, input.toCol, input.toRow, input.jumpFrame]) {
    h ^= value | 0;
    h = Math.imul(h, 0x01000193);
    h ^= h >>> 15;
    h = Math.imul(h, 0x2c1b3c6d);
  }
  return h | 0;
}

export type TinyPattern = 'string' | 'cluster' | 'spray' | 'big + satellites';
const PATTERNS: readonly TinyPattern[] = ['string', 'cluster', 'spray', 'big + satellites'];

/** Lengths in the lab's pixels where the lab's own bubble is 164 px; scale them by `rb / 164`. */
export interface JourneyVariation {
  seed: number;
  /** 0 short and thick neck .. 1 long and thin. */
  neck: number;
  /** 0 calm .. 1 lively. */
  lively: number;
  /** Neck smooth-min width k, 130..420 (lab px). The neck breaks when the gap reaches k / 2. */
  k: number;
  /** The neck leans to one side: -1..1 (a lean of up to 0.11 rad, of the neck only). */
  lean: number;
  aKick: number;
  /** One dominant shape mode over a weak rest (modes 2..5). */
  aMix: number[];
  aZeta: number;
  /** Ripple amplitude on the left film, 14..58 (lab px), and its speed. */
  aRip: number;
  aRipSp: number;
  nTiny: number;
  pattern: TinyPattern;
  rMin: number;
  rMax: number;
  pPop: number;
  pMerge: number;
  rise: number;
  sway: number;
  tinyDrift: [number, number];
  nChain: number;
  /** Own bubble wobble kick, and the spin of its colour bands (rad per second). */
  tWob: number;
  spin: number;
  /** Where along the shared wall it lets go: -0.62, 0 or 0.62 plus a little. */
  popAt: number;
  /** How far the walls press in before the shared wall pops, 40..120 (lab px). */
  dent: number;
  bKick: number;
  bMix: number[];
  bZeta: number;
  bRip: number;
  /** Tiny bubbles left where the shared wall lets go, 0..12. */
  leftN: number;
  seedTiny: number;
}

/** The lab's `makeVariation` with its `on` switch fixed on. */
export function makeVariation(seed: number): JourneyVariation {
  const r = mulberry32(Math.imul(seed | 0, 9973) + 17);
  const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
  const f = (a: number, b: number) => lerp(a, b, r());
  const n = (a: number, b: number) => Math.floor(lerp(a, b + 0.999, r()));
  const mix = () => {
    const dominant = n(0, 3),
      w = [0.35, 0.3, 0.25, 0.2];
    w[dominant] = 1.7;
    return w;
  };
  const neck = f(0, 1);
  const lively = f(0, 1);
  // The order of the draws is the lab's, so a seed reads the same values as there. The lab's
  // values the rules make moot (exit position and angle, push time, drift) are still drawn.
  f(-120, 120); // exitY, unused
  f(-0.21, 0.21); // exitAng, unused
  const lean = f(-1, 1);
  f(-0.12, 0.12); // pushT, unused
  const k = lerp(130, 420, neck);
  const aKick = lerp(0.025, 0.105, lively);
  const aMix = mix();
  const aZeta = lerp(0.075, 0.025, lively);
  const aRip = lerp(14, 58, lively);
  const aRipSp = f(0.35, 0.6);
  const nTiny = n(3, 25);
  const pattern = PATTERNS[n(0, 3)]!;
  const rMin = f(3, 6);
  const rMax = f(8, 22);
  const pPop = f(0, 0.4);
  const pMerge = f(0, 0.4);
  const rise = f(0.06, 0.22);
  const sway = f(3, 16);
  const tinyDrift: [number, number] = [f(-30, 30), f(-30, 30)];
  const nChain = n(3, 7);
  f(-130, 130); // drift, unused
  const tWob = lerp(0.04, 0.24, lively);
  const spin = f(-0.5, 0.5);
  f(-0.26, 0.26); // entryAng, unused
  f(0.45, 1.0); // hold, unused
  const popAt = [-0.62, 0, 0.62][n(0, 2)]! + f(-0.1, 0.1);
  const dent = f(40, 120);
  const bKick = lerp(0.06, 0.16, f(0, 1));
  const bMix = mix();
  const bZeta = f(0.025, 0.07);
  const bRip = f(22, 60);
  const leftN = n(0, 12);
  const seedTiny = n(1, 1e6);
  return {
    seed,
    neck,
    lively,
    k,
    lean,
    aKick,
    aMix,
    aZeta,
    aRip,
    aRipSp,
    nTiny,
    pattern,
    rMin,
    rMax,
    pPop,
    pMerge,
    rise,
    sway,
    tinyDrift,
    nChain,
    tWob,
    spin,
    popAt,
    dent,
    bKick,
    bMix,
    bZeta,
    bRip,
    leftN,
    seedTiny,
  };
}

/** The variation of one crossing. */
export function variationFor(input: JourneySeedInput): JourneyVariation {
  return makeVariation(journeySeed(input));
}
