import type { World } from '../../src/game/simulation/world';
import { botDriver } from './bot';
import type { RunConfig } from './recording';
import type { Driver } from './run';

/** One stored run: how it starts, who plays it, and how long it may last. */
export interface RunSource {
  /** Kebab-case. It is the file name: `recordings/<name>.run.txt`. */
  name: string;
  config: RunConfig;
  /** A new driver for each recording, because a driver may keep state. */
  driver: () => Driver;
  maxFrames: number;
  /** When given, recording fails unless this holds at the end. */
  reached?: (world: World) => boolean;
}

const botFromEmptyStart = (seed: number): RunSource => ({
  name: `bot-seed-${seed}`,
  config: { seed, localTanks: [], history: [], secondaryHelpSeen: false },
  driver: botDriver,
  maxFrames: 200000,
  reached: (world) => world.mode === 'won',
});

/** Every stored run. To add one, add it here and run `bun run record <name>`. */
export const RUN_SOURCES: RunSource[] = [
  botFromEmptyStart(17),
  botFromEmptyStart(1),
  botFromEmptyStart(2),
];
