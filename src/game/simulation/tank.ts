import type { Tank, TankDesign } from '../core/types';
import { ENEMIES, tankRadius } from '../data/catalog';
import { createDegradation, degradeTank } from './degradation';
import { tankRosterIdentity } from '../core/tank-identity';
import { initialTankChildren } from './tank-display';
import { Random } from '../core/math';
import type { World } from './world';
import { createPhasing } from './phasing';
import { createActorMovement } from './actor-movement';
import { BOSS_PLAYER_WEAPONS } from './hive-mother';
import { playerHealth, playStats } from './play-stats';
import { createWallFlower, setupSkittish } from './behavior-destinations';
import { acquireBehaviorTarget, createBehaviorTarget } from './behavior-targets';
import { acquireHealerTarget, requireHealerData } from './healer-target';
import { weaponAimFlags } from '../core/weapon-aim';
/**
 * Decision 180, open question: player parts an enemy does NOT fire for now. Drone Converter,
 * Ally Bay Swarm / Mine Layer / Gunship Bay, the two Teleports and the Apocalypse Cannon have no
 * agreed enemy behaviour yet (they read the player's input, allies or the player-only field state).
 */
export const ENEMY_EXCLUDED_PLAYER_PARTS: readonly number[] = [
  3006, 3007, 3011, 3012, 3016, 3017, 3019,
];

export function createTank(
  uid: number,
  design: TankDesign,
  side: Tank['side'],
  x = 0,
  y = 0,
  maxLifeOverride?: number,
  lifeOverride?: number,
  world?: World,
  /** True only for the game's own boss encounter's tank (see `Tank.boss`); enemies only. */
  boss = false,
  /** True only for the piñata the wave spawn adds (see `Tank.pinata`); enemies only. */
  pinata = false,
): Tank {
  const isBoss = boss && side === 'enemy',
    isPinata = pinata && side === 'enemy' && !isBoss,
    stats = side === 'enemy' ? playStats(design, isBoss, isPinata) : undefined,
    // A player tank's health bar comes from its build (`playerHealth`); an ally keeps its own.
    maxLife =
      maxLifeOverride ?? stats?.life ?? (side === 'player' ? playerHealth(design) : design.life),
    life = lifeOverride ?? maxLife;
  // Decision 180: an enemy that is not a boss keeps its primary, secondary and passive parts too.
  const cats =
    side === 'player' ? [2, 3, 5] : side === 'ally' ? [4, 6, 7] : isBoss ? [4, 6] : [2, 3, 4, 5, 6];
  // A hand-set boss may also fire the two player weapons it is built with (never a regular enemy).
  const bossWeapons = isBoss ? BOSS_PLAYER_WEAPONS : [];
  const rng = world?.rng ?? new Random(uid || 1),
    registeredBehaviors = new Set<number>();
  const t: Tank = {
    uid,
    design,
    dataActive: true,
    rosterIdentity: tankRosterIdentity(design),
    side,
    x,
    y,
    rotation: 0,
    life,
    maxLife,
    reward: stats?.reward ?? design.reward,
    boss: isBoss,
    ...(isPinata && { pinata: true }),
    radius: tankRadius(design),
    velocity: { x: 0, y: 0 },
    push: { x: 0, y: 0 },
    guns: [],
    status: { stun: 0, jam: 0, sticky: 0, ink: 0, weaken: 0, infect: 0 },
    infectCounter: 0,
    infectStartedAt: 0,
    infectionAngle: 0,
    stunned: false,
    shield: 0,
    shieldAge: 0,
    shieldHitAge: 16,
    shieldHitAngle: 0,
    shieldClips: [],
    teleportReady: true,
    hurtCounter: -1,
    forcefield: 40,
    forcefieldReady: true,
    forcefieldCounter: 0,
    forcefieldFrame: 1,
    forcefieldAngle: 0,
    forcefieldAttached: true,
    forcefieldGeneration: 0,
    forcefieldStartedAt: 0,
    displayChildren: initialTankChildren(design, side),
    age: 0,
    artAge: 0,
    movement: createActorMovement(),
    phase: uid % 50,
    alpha: 1,
    hiddenParts: new Set(),
    removedParts: new Set(),
    degradation: createDegradation(design),
    dead: false,
  };
  t.guns = design.parts.flatMap((part) => {
    const category = Math.floor(part.type / 1000);
    if (!cats.includes(category) && !bossWeapons.includes(part.type)) return [];
    if (side === 'enemy' && !isBoss && ENEMY_EXCLUDED_PLAYER_PARTS.includes(part.type)) return [];
    // The clip constructor runs before behavior registration rejects duplicate IDs.
    const phasing = part.type === 6004 ? createPhasing(rng) : undefined;
    const wallFlower = part.type === 6005 ? createWallFlower(rng) : undefined;
    if (category === 6) {
      if (registeredBehaviors.has(part.type)) return [];
      registeredBehaviors.add(part.type);
    }
    const state = createBehaviorTarget(),
      behaviorTarget = category === 6 ? state : undefined,
      targeting = category !== 6 ? state : undefined;
    if (side === 'player' || [4026, 4032].includes(part.type)) state.master = side;
    if (part.type === 6003) setupSkittish(t);
    if (world && side !== 'player' && ![4022, 4026, 4032].includes(part.type)) {
      const population = {
        avatar: world.player,
        enemies: world.currentWrapper.enemies,
        allies: world.runtimeFor(world.currentWrapper).allies,
      };
      if (part.type === 6002) acquireHealerTarget(state, t, population, rng);
      else acquireBehaviorTarget(state, side, population, rng);
    }
    // Weapon setup acquires its target before part setup caches a code.
    const fighters =
      part.type === 4003
        ? (world?.roster.units.get('SmallFighter') ??
          ENEMIES.filter((enemy) => ['Pew Pew', 'Flittering Terror'].includes(enemy.name)))
        : undefined;
    const spawnDesign = fighters ? fighters[rng.int(0, fighters.length - 1)] : undefined;
    return [
      {
        part,
        counter: side === 'player' ? -1 : part.type === 4023 ? 240 : 0,
        angle: part.rotation,
        aim: weaponAimFlags(part.type, design.classId),
        burst: 0,
        burstTimer: 0,
        phasing,
        wallFlower,
        behaviorTarget,
        targeting,
        spawnDesign,
      },
    ];
  });
  world?.actorArtwork.construct(t);
  return t;
}
/** Weapon deactivation clears targets; the retained tank/beam artwork remains separate. */
export function deactivateTankData(tank: Tank) {
  for (const gun of tank.guns) {
    if (gun.targeting) gun.targeting.target = null;
    if (gun.part.type === 4032) gun.turretTarget = null;
    if (gun.behaviorTarget) gun.behaviorTarget.target = null;
    gun.patientId = undefined;
  }
  tank.dataActive = false;
  // Tank deactivation wipes the tank: every child of the live actor is removed.
  // Its empty outer container remains parented until the field callback removes it.
  tank.displayChildren = [];
  tank.shieldClips = [];
  tank.forcefieldAttached = false;
}
export function healTank(t: Tank, value: number) {
  t.life = (t.life + (value | 0)) | 0;
  // Adding life increments its int property before the first life read.
  const data = requireHealerData(t);
  // The player's health never goes over its bar, whatever the design (an avatar's never did).
  if (t.life > data.maxLife && (data.design.avatar || t.side === 'player'))
    t.life = data.maxLife | 0;
  if (t.side === 'enemy') {
    // AddLife restores bodies, then adds missing-health debt without clearing old debt/minimum.
    t.hiddenParts.clear();
    degradeTank(t, t.maxLife - t.life);
  }
}
