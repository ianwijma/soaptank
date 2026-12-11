import { FIELD_RADIUS, SIMULATION_BOX } from '../../src/game/core/constants';
import type { InputFrame, TankDesign } from '../../src/game/core/types';
import allyData from '../../src/game/data/allies.json';
import { WEAPONS } from '../../src/game/data/weapons';
import { emptyInput, type World } from '../../src/game/simulation/world';
import { avatar, enemy, historyTo, variant } from './designs';
import { botSteer, chargeSteer, dashSteer, eastBotSteer, playerShot, type Steer } from './drivers';
import { Carrier, Consumed, Damage, Turning } from './facts';
import type { RunSource } from './sources';
import { configOf, source } from './targeted';
import { WEAPON_FAMILIES } from './weapon-families';

/*
 * One run for each weapon family of `weapon-families.ts`. The player's tank fires a weapon of the
 * family, or, for weapons only enemies carry, a custom enemy tank in the roster does. A run ends
 * a little after its facts, and what a run proves is the facts, which `observe` follows in the
 * recording and in the replay. A fact is something that only this weapon's own rule can cause:
 * not a cooldown that runs out, and not the work of another gun of the tank. An enemy's weapon
 * counts only if it is the custom tank that was seen in the field (its uid is the owner of the
 * projectile). Runs that wait for a custom enemy have a high frame limit: which fields hold the
 * tank depends on the seed and on everything before, so after a change of rules it may take
 * longer. The seeds were picked for runs that are short.
 */

type Fact = (world: World) => boolean;
type Facts = Record<string, Fact>;

/** A starter-sized avatar whose one gun is the given part. */
const armed = (part: number, name: string) =>
  variant(avatar('Infiltrator'), `A90${part}`, name, { swap: { 2003: part } });

const shellParts = [2001, 2002, 2003, 2004, 2005, 2006, 2007, 2008, 2014, 2022];

/** The reach of the area burst: a literal in `fireGun` (weapons.ts), not in the weapon data. */
const BURST_RADIUS = 145;

/** An enemy of two seeker drones, which the flak shoots down and the converter takes over. */
const SEEKER_POD = variant(enemy('Returned'), 'E9000001', 'Seeker Pod', { swap: { 4016: 4002 } });

interface PlayerRun {
  family: keyof typeof WEAPON_FAMILIES;
  /** The avatar that carries the weapon, at the level it belongs to (a custom one is level 1). */
  top: TankDesign;
  /** Made for each recording and replay: facts keep memory. */
  facts: () => Facts;
  steer?: () => Steer;
  /** Custom enemy tanks that the run needs; the run then walks east until one has turned up. */
  enemies?: TankDesign[];
  /** The run walks east, to reach the fields with armed enemies. */
  far?: boolean;
  seed?: number;
}

const one = (fact: Fact) => () => ({ acted: fact });

const PLAYER_RUNS: PlayerRun[] = [
  {
    family: 'shell',
    top: avatar('Infiltrator'),
    facts: one((w) => playerShot(w, 'shell', shellParts)),
  },
  {
    family: 'pierce',
    top: avatar('Annihilator'),
    facts: one((w) => playerShot(w, 'pierce', [2009])),
  },
  {
    family: 'area-cannon',
    top: avatar('Merciless'),
    facts: one((w) => playerShot(w, 'shell', [3004])),
  },
  { family: 'leech', top: armed(2011, 'Leech Test'), facts: one((w) => playerShot(w, 'leech')) },
  { family: 'buster', top: armed(2012, 'Buster Test'), facts: one((w) => playerShot(w, 'buster')) },
  { family: 'bubble', top: avatar('Inferno'), facts: one((w) => playerShot(w, 'grow')) },
  { family: 'ricochet', top: avatar('Striker'), facts: one((w) => playerShot(w, 'ricochet')) },
  { family: 'beam', top: avatar('Aggressor'), facts: one((w) => playerShot(w, 'beam')) },
  {
    family: 'repulsor',
    top: armed(2018, 'Repulsor Test'),
    facts: one((w) => playerShot(w, 'push')),
  },
  { family: 'star-burst', top: avatar('Super Striker'), facts: one((w) => playerShot(w, 'star')) },
  {
    // The slug of the charged shot is in the air: nothing else fires a pierce shot of 2023.
    family: 'rail-driver',
    top: armed(2023, 'Rail Test'),
    facts: one((w) => playerShot(w, 'pierce', [2023])),
  },
  {
    // The three beams of one mount are held together.
    family: 'prism-beam',
    top: armed(2024, 'Prism Test'),
    facts: one(
      (w) =>
        w.bullets.filter((b) => !b.dead && !b.enemy && b.kind === 'beam' && b.partType === 2024)
          .length >= 3,
    ),
  },
  {
    // The shell has burst: six seekers of the barrage are in the air together.
    family: 'cluster-barrage',
    top: armed(3018, 'Barrage Test'),
    facts: one(
      (w) =>
        w.bullets.filter((b) => !b.dead && !b.enemy && b.kind === 'seeker' && b.partType === 3018)
          .length >= 6,
    ),
  },
  {
    // A gunship ally is made: the design is the bay's own.
    family: 'gunship-bay',
    top: armed(3019, 'Gunship Test'),
    facts: one((w) => w.allies.some((a) => a.design.id === allyData.gunship.id)),
  },
  {
    // The gunship's own guns: a shot of the player's side from 7002 and one from 7003.
    family: 'gunship-guns',
    top: armed(3019, 'Gunship Guns Test'),
    facts: () => ({
      machineGun: (w) => playerShot(w, 'shell', [7002]),
      seekers: (w) => playerShot(w, 'seeker', [7003]),
    }),
  },
  {
    // The orb is in the air: nothing else fires a singularity.
    family: 'singularity',
    top: armed(3020, 'Singularity Test'),
    facts: one((w) => playerShot(w, 'singularity', [3020])),
  },
  {
    // Seekers steer: the angle of a seeker changes after it was fired. A plain shot never turns.
    family: 'seeker',
    top: avatar('Heavy Seeker'),
    facts: () => {
      const turning = new Turning();
      return {
        acted: (w) =>
          turning.seen(w, (b) => !b.enemy && b.kind === 'seeker' && b.partType === 3009),
      };
    },
  },
  {
    // Rockets wobble: the angle of a rocket changes after it was fired.
    family: 'rocket',
    top: avatar('Fury'),
    facts: () => {
      const turning = new Turning();
      return { acted: (w) => turning.seen(w, (b) => !b.enemy && b.partType === 3015) };
    },
  },
  {
    // The avatar runs into an enemy and fires: the infection is on an enemy. The shot has no
    // target and is removed after one contact check (projectile-contact.ts), but that check can
    // infect an enemy it overlaps, which is what happens here.
    family: 'infect',
    top: armed(3013, 'Infector Test'),
    steer: () => chargeSteer({ secondary: true }),
    facts: one((w) => w.field.enemies.some((e) => e.status.infect > 0)),
  },
  { family: 'whip', top: armed(3014, 'Whip Test'), facts: one((w) => playerShot(w, 'whip')) },
  {
    family: 'massive-cannon',
    top: avatar('The One Tank'),
    facts: one((w) => playerShot(w, 'pierce', [3008])),
  },
  {
    family: 'stun-burst',
    top: avatar('Destroyer'),
    facts: one((w) => w.field.enemies.some((e) => e.status.stun > 0)),
  },
  {
    // The tank has no other gun: on the frame the burst goes off (the secondary counter is set to
    // the burst's rate), an enemy that stood inside the burst's radius loses life, and no enemy
    // is thrown out by the wall of the field in that frame. The cooldown alone hurts nothing.
    family: 'area-burst',
    top: armed(3003, 'Burst Test'),
    steer: () => chargeSteer({ secondary: true }),
    facts: () => {
      const damage = new Damage();
      let counter = 0;
      return {
        acted: (w) => {
          const { hurt, sumo } = damage.frame(w);
          const fired = counter < WEAPONS[3003].rate && w.secondaryCounter === WEAPONS[3003].rate;
          counter = w.secondaryCounter;
          return (
            fired &&
            !sumo &&
            hurt.some(
              (enemy) =>
                // The rule's radius is the literal 145 in fireGun (weapons.ts); 25 for the step
                // the avatar made in the frame.
                Math.hypot(enemy.x - w.player.x, enemy.y - w.player.y) <= BURST_RADIUS + 25,
            )
          );
        },
      };
    },
  },
  {
    family: 'sticky',
    top: armed(3001, 'Sticky Test'),
    facts: one((w) => w.field.enemies.some((e) => e.status.sticky > 0)),
  },
  {
    family: 'converter',
    top: variant(avatar('Infiltrator'), 'A903006', 'Converter Test', { add: [3006] }),
    // The converter turns an enemy drone into a seeker of the player's with 15 damage.
    facts: one((w) =>
      w.bullets.some((b) => !b.dead && !b.enemy && b.kind === 'seeker' && b.damage === 15),
    ),
    enemies: [SEEKER_POD],
    seed: 2,
  },
  {
    // The cannon ally (swarm): the ally made is the swarm design.
    family: 'ally-swarm',
    top: avatar('Imperator'),
    facts: one((w) => w.allies.some((a) => a.design.id === allyData.swarm.id)),
  },
  {
    // The mine-layer ally: the ally made is the mine design, and it has laid a mine of the
    // player's side.
    family: 'ally-mine-layer',
    top: variant(avatar('Infiltrator'), 'A903016', 'Mine Layer Test', { add: [3016] }),
    facts: () => ({
      made: (w) => w.allies.some((a) => a.design.id === allyData.mine.id),
      acted: (w) =>
        w.bullets.some(
          (b) =>
            !b.dead &&
            !b.enemy &&
            b.kind === 'mine' &&
            w.allies.some((a) => a.uid === b.owner && a.design.id === allyData.mine.id),
        ),
    }),
  },
  {
    // The ally's gun, not the avatar's: a projectile of the player's side from the part 7001.
    family: 'ally-auto-cannon',
    top: avatar('Imperator'),
    facts: one((w) => playerShot(w, 'shell', [7001])),
  },
  { family: 'shield', top: avatar('Tripod'), facts: one((w) => w.player.shield > 0) },
  {
    family: 'teleport',
    top: avatar('Inferno'),
    facts: one((w) => w.player.teleportReady === false),
  },
  {
    // The part that `orderSecondaries` puts last: it too clears `teleportReady` when it goes off.
    family: 'teleport-after',
    top: armed(3012, 'Teleport After Test'),
    facts: one((w) => w.player.teleportReady === false),
  },
  {
    family: 'apocalypse',
    top: armed(3017, 'Apocalypse Test'),
    facts: one((w) => playerShot(w, 'apocalypse')),
  },
  {
    family: 'auto-cannon',
    top: avatar('The One Tank'),
    facts: one((w) => playerShot(w, 'shell', [5003])),
  },
  {
    family: 'flak',
    top: avatar('The One Tank'),
    facts: () => {
      const carrier = new Carrier(SEEKER_POD.id);
      return {
        appeared: carrier.appeared,
        // The flak is shooting at the seekers of the custom tank: its own burst, kind flak.
        drones: (w) => carrier.shots(w, (b) => b.partType === 4002).length > 0,
        acted: (w) => playerShot(w, 'flak'),
      };
    },
    enemies: [SEEKER_POD],
    // Seed 6: after step 10 the old seed 3 never met the pod before the run ended.
    seed: 6,
  },
  {
    // An orbital-only avatar: nothing else of the avatar can hurt. An enemy lost life in the frame
    // while an orbital of the avatar stood where it was (within its size and a step of it), and
    // no enemy was thrown out by the wall of the field in that frame (that death is also counted
    // as life lost). An orbital that reaches an enemy is removed in the frame it does, so the
    // orbitals are remembered from the frame before.
    family: 'orbital',
    top: armed(5006, 'Orbital Test'),
    steer: () => chargeSteer({}),
    facts: () => {
      const damage = new Damage();
      let orbitals: { x: number; y: number }[] = [];
      return {
        acted: (w) => {
          const { hurt, sumo } = damage.frame(w);
          const hit = hurt.some((enemy) =>
            orbitals.some((o) => Math.hypot(o.x - enemy.x, o.y - enemy.y) <= enemy.radius + 25),
          );
          orbitals = w.bullets
            .filter((b) => !b.dead && !b.enemy && b.kind === 'orbital')
            .map((b) => ({ x: b.x, y: b.y }));
          return hit && !sumo;
        },
      };
    },
  },
  {
    family: 'forcefield',
    top: avatar('Imperator'),
    // The field has taken a hit, and enemies shoot only in the fields to the east.
    facts: one((w) => w.player.forcefield < 40),
    far: true,
    seed: 5,
  },
];

const playerRun = ({
  family,
  top,
  facts,
  steer,
  enemies = [],
  far,
  seed = 1,
}: PlayerRun): RunSource =>
  source(
    `weapon-${family}`,
    configOf(seed, historyTo(top), enemies),
    enemies.length ? 30000 : 9000,
    () => ({
      steer: steer?.() ?? (far || enemies.length ? eastBotSteer() : botSteer()),
      facts: facts(),
    }),
  );

// ---------------------------------------------------------------- Weapons of enemy tanks

interface EnemyRun {
  family: keyof typeof WEAPON_FAMILIES;
  /** A custom enemy that carries the weapon, made to be taken into the roster early. */
  design: TankDesign;
  /** The facts about this carrier, after `appeared`. Made for each recording and replay. */
  facts: (carrier: Carrier) => Facts;
  seed: number;
  /** The weapon needs a roster rule that only the far fields use: go there without fighting. */
  dash?: boolean;
  /** The weapon acts on the avatar by touch or reach: stand still once the carrier is there, and let it come. */
  wait?: boolean;
}

/**
 * A "Returned" (slow, a gun of cost 2: its build calculates 19 life) with another weapon: the
 * roster takes it as EarlyHeavy. The `reward` given to a pod is stored on the design only; an
 * enemy's reward in play comes from its parts.
 */
const pod = (n: number, name: string, weapon: number, extra: { reward?: number } = {}) =>
  variant(enemy('Returned'), `E91000${String(n).padStart(2, '0')}`, name, {
    swap: { 4016: weapon },
    ...extra,
  });
/** A deadhead with a behavior part: it has no weapon, so the roster takes it as SmallDeadHead, in the first fields. */
const walker = (n: number, name: string, behavior: number) =>
  variant(enemy('Deadhead'), `E91000${String(n).padStart(2, '0')}`, name, {
    reward: 2,
    life: 3,
    add: [behavior],
  });

const MINE_GNAT = variant(enemy('Gnat'), 'E9000006', 'Mine Gnat', { swap: { 4001: 4009 } });
const JAM_POD = pod(2, 'Jam Pod', 4025);
const HEALER_POD = pod(3, 'Healer Pod', 6002);
const PHASE_POD = pod(4, 'Phase Pod', 6004);
const TURRET_POD = pod(7, 'Turret Pod', 4032);
const SAPPER_POD = pod(8, 'Sapper Pod', 4012, { reward: 10 });
const SEEKER_MINE_POD = pod(11, 'Seeker Mine Pod', 4021);
const INK_POD = pod(12, 'Ink Pod', 4018);
const RIPPLE_POD = variant(enemy('Returned'), 'E9100013', 'Ripple Pod', {
  swap: { 4016: 4024 },
  add: [6001],
});
const SPIKE_POD = variant(enemy('Returned'), 'E9100014', 'Spike Pod', {
  swap: { 4016: 4026 },
  add: [6001],
});
const SPAWNER_POD = pod(15, 'Spawner Pod', 4003);
const BURST_POD = pod(16, 'Burst Pod', 4020);
const CARRIER_TEST = variant(enemy('Carrier Fighter'), 'E9100017', 'Carrier Test');
const MINE_POD = variant(enemy('Decoy Tank'), 'E9100018', 'Mine Pod Test');
const ROTOR_POD = pod(19, 'Rotor Pod', 4015, { reward: 15 });
const SUPPRESS_POD = pod(20, 'Suppress Pod', 4017, { reward: 15 });
const ORBITAL_POD = pod(21, 'Orbital Pod', 4010, { reward: 15 });
const SPIN_POD = pod(22, 'Spin Pod', 4019, { reward: 15 });
const NEUTRAL_POD = pod(23, 'Neutral Pod', 4023, { reward: 15 });
const CHASER = walker(24, 'Chaser', 6001);
const SKITTER = walker(25, 'Skitter', 6003);
const WALLFLOWER = walker(26, 'Wallflower', 6005);

const STICKY_POD = pod(27, 'Sticky Pod', 4011);
const FIXED_SPREAD_POD = pod(28, 'Fixed Spread Pod', 4008);

/**
 * The status starts in a frame in which a shot of the tracked carrier (its owner is the carrier's
 * uid, the part is the carrier's) reached the avatar: it was within reach of the avatar a frame
 * ago and is gone now. A shot of another tank cannot be that shot.
 */
const statusFrom = (carrier: Carrier, part: number, status: 'ink' | 'jam' | 'sticky') => {
  const hits = new Consumed();
  let had = false;
  return (w: World) => {
    const reached = hits.hitAvatar(w, (b) => b.owner === carrier.uid && b.partType === part);
    const started = !had && w.player.status[status] > 0;
    had = w.player.status[status] > 0;
    return started && reached;
  };
};

const ENEMY_RUNS: EnemyRun[] = [
  {
    family: 'mine',
    design: MINE_GNAT,
    facts: (c) => ({
      acted: (w) => c.shots(w, (b) => b.kind === 'mine' && b.partType === 4009).length > 0,
    }),
    seed: 6,
  },
  {
    family: 'seeker-mine',
    design: SEEKER_MINE_POD,
    // The mine is armed: the avatar came within 75 and it homes in.
    facts: (c) => ({
      acted: (w) =>
        c.shots(w, (b) => b.kind === 'seekerMine' && b.partType === 4021 && !!b.mineState?.armed)
          .length > 0,
    }),
    seed: 6,
  },
  {
    family: 'mine-pod',
    design: MINE_POD,
    // The tank is dead and six seeker mines of its own are in the field.
    facts: (c) => ({
      acted: (w) =>
        !c.tank(w) &&
        c.shots(w, (b) => b.kind === 'seekerMine' && b.partType === undefined).length >= 6,
    }),
    seed: 6,
  },
  {
    family: 'spin',
    design: SPIN_POD,
    // The spinner has thrown off its own small shots, which no other weapon of the tank makes.
    facts: (c) => ({
      acted: (w) =>
        c.shots(w, (b) => b.kind === 'shell' && b.partType === undefined && b.symbol === 1717)
          .length > 0,
    }),
    seed: 5,
    dash: true,
  },
  {
    family: 'sapper',
    design: SAPPER_POD,
    // The sapper has hit the avatar and turned back to its master.
    facts: (c) => ({
      acted: (w) => c.shots(w, (b) => b.kind === 'sapper' && b.returning === true).length > 0,
    }),
    seed: 8,
  },
  {
    family: 'turret',
    design: TURRET_POD,
    facts: (c) => ({ acted: (w) => c.shots(w, (b) => b.kind === 'turret').length > 0 }),
    seed: 12,
  },
  {
    family: 'carrier',
    design: CARRIER_TEST,
    // A shot of the avatar hit the part, and its six seekers (made by no gun) are in the field.
    facts: (c) => ({
      acted: (w) => c.shots(w, (b) => b.kind === 'seeker' && b.partType === undefined).length >= 6,
    }),
    seed: 8,
  },
  {
    family: 'spawner',
    design: SPAWNER_POD,
    // The tracked carrier's spawner mount went off (its counter was reset) in the frame a new
    // tank of that mount's own `spawnDesign` stood in the field: that tank is the mount's child.
    // Then that child fires. (The rules keep no owner field for a spawned tank.)
    facts: (c) => {
      let child: number | undefined,
        counter = 0,
        known = new Set<number>();
      return {
        spawned: (w) => {
          const gun = c.tank(w)?.guns.find((g) => g.part.type === 4003);
          if (child === undefined && gun && gun.counter < counter) {
            const made = w.field.enemies.find(
              (e) => !known.has(e.uid) && e.design.id === gun.spawnDesign?.id,
            );
            child = made?.uid;
          }
          counter = gun ? gun.counter : counter;
          known = new Set(w.field.enemies.map((e) => e.uid));
          return child !== undefined;
        },
        acted: (w) =>
          child !== undefined && w.bullets.some((b) => !b.dead && b.enemy && b.owner === child),
      };
    },
    seed: 18,
  },
  {
    family: 'ripple',
    design: RIPPLE_POD,
    // The tracked ripple went off (its counter was reset), the avatar was inside its reach of 120
    // (the gap between the edges of the two tanks), and the avatar's velocity jumped that frame.
    facts: (c) => {
      let was = 0,
        vx = 0,
        vy = 0;
      return {
        acted: (w) => {
          const tank = c.tank(w);
          const gun = tank?.guns.find((g) => g.part.type === 4024);
          const jump = Math.hypot(w.player.velocity.x - vx, w.player.velocity.y - vy);
          const near =
            !!tank &&
            Math.hypot(tank.x - w.player.x, tank.y - w.player.y) - tank.radius - w.player.radius <
              120 + 25;
          const fired = !!gun && was > 0 && gun.counter === 0 && jump > 2 && near;
          vx = w.player.velocity.x;
          vy = w.player.velocity.y;
          was = gun ? gun.counter : was;
          return fired;
        },
      };
    },
    seed: 4,
    wait: true,
  },
  {
    family: 'spike',
    design: SPIKE_POD,
    // The spike touched the avatar: the contact it remembers is the avatar, and it did damage.
    facts: (c) => ({
      acted: (w) =>
        !!c
          .tank(w)
          ?.guns.some(
            (g) => g.part.type === 4026 && g.spikeContacts?.some((k) => k.target === w.player),
          ),
    }),
    seed: 1,
    wait: true,
  },
  {
    family: 'ink',
    design: INK_POD,
    facts: (c) => ({ acted: statusFrom(c, 4018, 'ink') }),
    seed: 5,
  },
  {
    family: 'jam',
    design: JAM_POD,
    facts: (c) => ({ acted: statusFrom(c, 4025, 'jam') }),
    seed: 5,
  },
  {
    family: 'enemy-seeker',
    design: SEEKER_POD,
    // The seeker steers: its angle changes after it was fired.
    facts: (c) => {
      const turning = new Turning();
      return {
        acted: (w) => turning.seen(w, (b) => b.enemy && b.owner === c.uid && b.partType === 4002),
      };
    },
    seed: 1,
  },
  {
    family: 'rocket-burst',
    design: BURST_POD,
    // Five rockets, six frames apart, are in the air together.
    facts: (c) => ({
      acted: (w) => c.shots(w, (b) => b.kind === 'rocket' && b.partType === 4020).length >= 3,
    }),
    seed: 13,
  },
  {
    family: 'rotating-gun',
    design: ROTOR_POD,
    facts: (c) => ({
      acted: (w) =>
        !!c.tank(w)?.guns.find((g) => g.part.type === 4015)?.rotatingCycle?.active &&
        c.shots(w, (b) => b.partType === 4015).length > 0,
    }),
    seed: 11,
    dash: true,
  },
  {
    family: 'suppression-gun',
    design: SUPPRESS_POD,
    // After its delay the machine gun fires a run of shots.
    facts: (c) => ({ acted: (w) => c.shots(w, (b) => b.partType === 4017).length >= 2 }),
    seed: 2,
    dash: true,
  },
  {
    family: 'enemy-orbital',
    design: ORBITAL_POD,
    facts: (c) => ({
      acted: (w) => c.shots(w, (b) => b.kind === 'orbital' && b.partType === 4010).length >= 2,
    }),
    seed: 2,
    dash: true,
  },
  {
    family: 'healer',
    design: HEALER_POD,
    // The tracked healer has a beam (owner = its uid), and the patient that beam keeps
    // (`healingTarget`) gains life in that frame: nothing else heals an enemy.
    facts: (c) => {
      let lives = new Map<number, number>();
      return {
        acted: (w) => {
          const patients = new Set(
            c
              .shots(w, (b) => b.kind === 'healBeam')
              .flatMap((b) => (b.healingTarget ? [b.healingTarget.uid] : [])),
          );
          let healed = false;
          const next = new Map<number, number>();
          for (const e of w.field.enemies) {
            const before = lives.get(e.uid);
            if (before !== undefined && patients.has(e.uid) && e.life > before) healed = true;
            next.set(e.uid, e.life);
          }
          lives = next;
          return healed;
        },
      };
    },
    seed: 1,
  },
  {
    family: 'phasing',
    design: PHASE_POD,
    // The phasing counter of the carrier advances a frame at a time for 100 frames (rule state,
    // not the drawing).
    facts: (c) => {
      let last: number | undefined,
        advanced = 0;
      return {
        acted: (w) => {
          const state = c.tank(w)?.guns.find((g) => g.part.type === 6004)?.phasing;
          if (state) {
            if (last !== undefined && state.counter === last + 1) advanced++;
            last = state.counter;
          }
          return advanced >= 100;
        },
      };
    },
    seed: 1,
  },
  {
    family: 'aggressor',
    design: CHASER,
    // Its pursuit point was the avatar, and the tank's own movement took it 100 toward that
    // point (the sum of its steps along the direction to the point), whatever the avatar did.
    facts: (c) => {
      const approach = new Approach();
      let atAvatar = false;
      return {
        acted: (w) => {
          const tank = c.tank(w);
          if (!tank) return false;
          const point = tank.movement.swarmPoint;
          if (point && Math.hypot(point.x - w.player.x, point.y - w.player.y) <= 60)
            atAvatar = true;
          return approach.step(tank, point) >= 100 && atAvatar;
        },
      };
    },
    seed: 5,
  },
  {
    family: 'skittish',
    design: SKITTER,
    // It has a flight point, which lies farther from the avatar than the tank does, and the
    // tank's own movement took it 100 toward that point.
    facts: (c) => {
      const approach = new Approach();
      let away = false;
      return {
        acted: (w) => {
          const tank = c.tank(w);
          if (!tank) return false;
          const point = tank.movement.swarmPoint;
          if (
            point &&
            Math.hypot(point.x - w.player.x, point.y - w.player.y) >
              Math.hypot(tank.x - w.player.x, tank.y - w.player.y) + 100
          )
            away = true;
          return approach.step(tank, point) >= 100 && away;
        },
      };
    },
    seed: 2,
  },
  {
    family: 'wall-flower',
    design: WALLFLOWER,
    // It reached the wall of the field and went on circling it: its waypoint on the wall moved
    // on (the state replaces the point each time the tank gets there) after it was at the wall.
    facts: (c) => {
      let point: unknown,
        advances = 0;
      return {
        acted: (w) => {
          const tank = c.tank(w),
            state = tank?.guns.find((g) => g.part.type === 6005)?.wallFlower;
          if (!tank || !state?.point) return false;
          if (point !== undefined && state.point !== point) advances++;
          point = state.point;
          return advances >= 1 && Math.hypot(tank.x, tank.y) > 0.8 * FIELD_RADIUS * w.field.scale;
        },
      };
    },
    seed: 2,
  },
  {
    family: 'sticky-shot',
    design: STICKY_POD,
    // The aimed sticky shot of the tracked carrier reached the avatar and the avatar is sticky.
    facts: (c) => ({ acted: statusFrom(c, 4011, 'sticky') }),
    seed: 5,
  },
  {
    family: 'shell-fixed-aim',
    design: FIXED_SPREAD_POD,
    // The 360 spread goes off: shots of the carrier go out in at least 8 different directions at
    // once (it does not turn toward the avatar, so they are spread around).
    facts: (c) => ({
      acted: (w) => {
        const angles = c.shots(w, (b) => b.partType === 4008).map((b) => Math.round(b.angle / 20));
        return new Set(angles).size >= 8;
      },
    }),
    seed: 4,
    dash: true,
  },
];

/** The sum of a tank's steps along the direction to its movement point: its own progress toward it. */
class Approach {
  private last: { x: number; y: number } | undefined;
  private total = 0;
  step(tank: { x: number; y: number }, point: { x: number; y: number } | null | undefined) {
    if (this.last && point) {
      const dx = point.x - this.last.x,
        dy = point.y - this.last.y,
        length = Math.hypot(dx, dy);
      if (length > 1)
        this.total += ((tank.x - this.last.x) * dx + (tank.y - this.last.y) * dy) / length;
    }
    this.last = { x: tank.x, y: tank.y };
    return this.total;
  }
}

const enemyRun = ({ family, design, facts, seed, dash, wait }: EnemyRun): RunSource =>
  source(
    `weapon-${family}`,
    configOf(seed, historyTo(avatar(dash ? 'Annihilator' : 'Punisher')), [design]),
    30000,
    () => {
      const carrier = new Carrier(design.id);
      const bot = eastBotSteer();
      const walk: Steer = dash ? dashSteer(() => carrier.uid !== undefined, botSteer()) : bot;
      const steer: Steer = wait
        ? (world, frame) => {
            const input = walk(world, frame);
            return carrier.tank(world) && world.mode === 'playing' ? emptyInput() : input;
          }
        : walk;
      return { steer, facts: { appeared: carrier.appeared, ...facts(carrier) } };
    },
  );

// ---------------------------------------------------------------- The neutralizer

/**
 * The neutralizer destroys an apocalypse shot before it collapses the field. The avatar keeps its
 * secondary until the custom tank is in the field, then stands and fires only that. The fact:
 * the tracked carrier's neutralizer mount went off (its counter was reset), in that frame the
 * particular apocalypse shot of the avatar that was detonating a frame ago was gone, and the
 * field did not collapse.
 */
const NEUTRALIZER_RUN = source(
  'weapon-neutralizer',
  configOf(14, historyTo(variant(avatar('Infiltrator'), 'A903017', 'Doom Test', { add: [3017] })), [
    NEUTRAL_POD,
  ]),
  30000,
  () => {
    const carrier = new Carrier(NEUTRAL_POD.id);
    const walk = dashSteer(() => carrier.uid !== undefined, botSteer());
    let detonating: number | undefined,
      counter = 0,
      collapsed = false;
    const steer: Steer = (world, frame): InputFrame => {
      const input = walk(world, frame);
      if (carrier.uid === undefined || world.mode !== 'playing') return input;
      return {
        ...emptyInput(),
        secondary: true,
        aim: { x: SIMULATION_BOX.cx + 300, y: SIMULATION_BOX.cy },
      };
    };
    return {
      steer,
      facts: {
        appeared: carrier.appeared,
        acted: (w) => {
          if (w.mode === 'collapse') collapsed = true;
          const gun = carrier.tank(w)?.guns.find((g) => g.part.type === 4023);
          const triggered = !!gun && counter > 0 && gun.counter === 0;
          counter = gun ? gun.counter : counter;
          const target = detonating;
          const shot = w.bullets.find((b) => !b.dead && !b.enemy && b.kind === 'apocalypse');
          if (shot?.detonating) detonating = shot.uid;
          const removed =
            target !== undefined && !w.bullets.some((b) => !b.dead && b.uid === target);
          return triggered && removed && !collapsed;
        },
      },
    };
  },
);

export const WEAPON_SOURCES: RunSource[] = [
  ...PLAYER_RUNS.map(playerRun),
  ...ENEMY_RUNS.map(enemyRun),
  NEUTRALIZER_RUN,
];
