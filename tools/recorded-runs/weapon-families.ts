/**
 * What the game calls a weapon family: a group of parts that the simulation runs through the
 * same code. There is no such list in the data, so this is it, read off the code:
 *
 * - `ProjectileKind` (`src/game/core/types.ts`) names the kinds of projectile, and each
 *   `WEAPONS` entry (`src/game/data/weapons.ts`) says which kind it fires.
 * - `fireGun` (`src/game/simulation/weapons.ts`) is a chain of `if (id === ...)` branches. Each
 *   branch that does something of its own (shield, teleport, the bursts, the converter, the ally
 *   bays, the spawner, the neutralizer, the ripple, the spike, the turrets, the sapper) is a family.
 * - `tickGuns` (same file) runs the auto cannon and the seeker flak through `tickAutomatic`,
 *   the forcefield through `refreshForcefield`, and every behavior part (category 6) through
 *   `tickBehavior`.
 * - Status effects (`Status` in `types.ts`) are applied by the bullets that carry one: stun by the
 *   stun burst, sticky by `sticky`, ink by `ink`, jam by `jam`, infect by `infect`. Nothing in the
 *   game applies `weaken`; the damage code only reads it.
 *
 * `bun test tests/recorded-runs.test.ts` checks that every part of the catalog from 2000 up is in
 * exactly one family, and that every family has a recorded run (`weapon-<family>`) or says why not.
 */
export interface WeaponFamily {
  /** Every part id of the family. */
  parts: number[];
  /**
   * `player`: a built-in avatar or a small custom one fires it. `enemy`: only enemy tanks carry
   * it, so the run has a custom enemy tank. `bot`: only enemies carry it, and the stored bot runs
   * already meet it. `none`: nothing in a recorded run can reach it, see the note.
   */
  run: 'player' | 'enemy' | 'bot' | 'none';
  /** What the bot runs show, or why there is no run. Required unless the run is `player`/`enemy`. */
  note?: string;
}

const range = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => from + i);

export const WEAPON_FAMILIES: Record<string, WeaponFamily> = {
  // Plain shots: `spawnVolley` with the kind `shell`, whatever the rate, count or spread.
  shell: {
    parts: [...range(2001, 2008), 2014, 2022, 4001, ...range(4004, 4008), 4015, 4016, 4017],
    run: 'player',
  },
  pierce: { parts: [2009, 2010], run: 'player' },
  'area-cannon': { parts: [3004], run: 'player' },
  leech: { parts: [2011], run: 'player' },
  buster: { parts: [2012], run: 'player' },
  bubble: { parts: [2015], run: 'player' },
  ricochet: { parts: [2016], run: 'player' },
  beam: { parts: [2017], run: 'player' },
  repulsor: { parts: [2018], run: 'player' },
  'star-burst': { parts: [3005], run: 'player' },
  seeker: { parts: [3009, 4002], run: 'player' },
  rocket: { parts: [3015, 4020], run: 'player' },
  infect: { parts: [3013], run: 'player' },
  whip: { parts: [3014], run: 'player' },
  'massive-cannon': { parts: [3008], run: 'player' },
  'stun-burst': { parts: [3002], run: 'player' },
  'area-burst': { parts: [3003], run: 'player' },
  sticky: { parts: [3001, 4011], run: 'player' },
  converter: { parts: [3006], run: 'player' },
  allies: { parts: [3007, 3016, 7001], run: 'player' },
  shield: { parts: [3010], run: 'player' },
  teleport: { parts: [3011, 3012], run: 'player' },
  apocalypse: { parts: [3017, 4023], run: 'player' },
  'auto-cannon': { parts: [5003], run: 'player' },
  flak: { parts: [5004], run: 'player' },
  orbital: { parts: [5006, 4010], run: 'player' },
  forcefield: { parts: [5005], run: 'player' },
  // Enemy tanks only.
  mine: { parts: [4009, 4021, 4022], run: 'enemy' },
  jam: { parts: [4025], run: 'enemy' },
  healer: { parts: [6002], run: 'enemy' },
  phasing: { parts: [6004], run: 'enemy' },
  turret: { parts: [4032], run: 'enemy' },
  sapper: { parts: [4012], run: 'enemy' },
  // What the three stored bot runs (seeds 17, 1 and 2) show, measured on 2026-12-02 by looking at
  // the enemies of the field and at the projectiles of every frame.
  spin: { parts: [4019], run: 'bot', note: 'Fired in all three bot runs.' },
  ink: { parts: [4018], run: 'bot', note: 'Fired in all three bot runs; seed 1 inked the player.' },
  spawner: {
    parts: [4003, 4013],
    run: 'bot',
    note: 'The spawner (4003) was in the field in all three bot runs, the carrier (4013) in two. Neither fires a projectile.',
  },
  ripple: { parts: [4024], run: 'bot', note: 'In the field in two bot runs (seeds 17 and 1).' },
  spike: { parts: [4026], run: 'bot', note: 'In the field in all three bot runs.' },
  behavior: {
    parts: [6001, 6003, 6005],
    run: 'bot',
    note: 'Aggressor, skittish and wall flower enemies appear in all three bot runs.',
  },
  // Parts that fire nothing.
  display: {
    parts: [5001, 5002],
    run: 'none',
    note: 'Radar and health readout only draw on the HUD; they have no effect on the rules.',
  },
};
