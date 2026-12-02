import { botDriver } from './bot';
import type { Start } from './drivers';
import type { RunConfig } from './recording';
import { TARGETED_SOURCES } from './targeted';
import { WEAPON_SOURCES } from './weapon-runs';

/** One stored run: how it starts, who plays it, and how long it may last. */
export interface RunSource {
  /** Kebab-case. It is the file name: `recordings/<name>.run.txt`. */
  name: string;
  config: RunConfig;
  maxFrames: number;
  /**
   * Called for each recording and each replay, because a driver and what `observe` keeps are
   * state. Recording fails, and so does the replay test, unless `reached` holds for the final
   * world after `observe` has seen every frame.
   */
  start: () => Start;
}

const botFromEmptyStart = (seed: number): RunSource => ({
  name: `bot-seed-${seed}`,
  config: { seed, localTanks: [], history: [], secondaryHelpSeen: false },
  maxFrames: 200000,
  start: () => ({ driver: botDriver(), reached: (world) => world.mode === 'won' }),
});

/** Every stored run. To add one, add it here and run `bun run record <name>`. */
export const RUN_SOURCES: RunSource[] = [
  botFromEmptyStart(17),
  botFromEmptyStart(1),
  botFromEmptyStart(2),
  ...TARGETED_SOURCES,
  ...WEAPON_SOURCES,
];
