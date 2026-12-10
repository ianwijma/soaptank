/**
 * What the game calls a weapon family: parts that run the same code and no other. The data has no
 * such list, so this is it, read off the code by going through every catalog part from 2000 up
 * and asking "does this part run code that no other part of its family runs?". If it does, it is
 * a family of its own. `code` names the code that sets a family apart.
 *
 * Where the code is, in `src/game/simulation`:
 * - `weapons.ts`: `tickGuns` (the per-category and per-part branches before the common timer),
 *   `tickAutomatic` (auto cannon and flak), `fireGun` (one `if (id === ...)` branch for each part
 *   with a rule of its own) and `spawnVolley` (every plain shot).
 * - `projectiles.ts`: `tickBullet` dispatches on `Projectile.kind` and `releaseCarrier`.
 * - `behaviors.ts`: `tickBehavior` dispatches the parts of category 6.
 * - `status.ts` and `projectile-contact.ts`: what a status does to its target. No weapon applies
 *   the status `weaken`: damage reads it (`damage.ts`) and `tickStatusTail` counts it down.
 *
 * `bun test tests/recorded-runs.test.ts` checks that every part from 2000 up is in exactly one
 * family, that every family has a recorded run (`weapon-<family>`), and that the only parts left
 * out are those in `NO_RULE_PARTS`, which no weapon or behavior code reads.
 */
export interface WeaponFamily {
  /** Every part id of the family. */
  parts: number[];
  /** Who carries it in the run: the player (a built-in or a small custom avatar), or a custom enemy tank. */
  carrier: 'player' | 'enemy';
  /**
   * Parts the run's carrier design equips instead of the family's own, when the family's part
   * is carried by something that the equipped part makes (an ally's gun, made by an ally bay).
   */
  equipped?: number[];
  /** The code that only this family runs. */
  code: string;
}

const range = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => from + i);

export const WEAPON_FAMILIES: Record<string, WeaponFamily> = {
  shell: {
    parts: [...range(2001, 2008), 2014, 2022, 4001, ...range(4004, 4007), 4016],
    carrier: 'player',
    code: 'spawnVolley (weapons.ts): kind shell, whatever the rate, count and spread. The enemy parts turn toward their target like the player aims: one branch of tickGuns, data only',
  },
  'shell-fixed-aim': {
    parts: [4008],
    carrier: 'enemy',
    code: 'weaponAimFlags (core/weapon-aim.ts): 4008 is in fixedNpc, so the gun never turns to its target',
  },
  'rotating-gun': {
    parts: [4015],
    carrier: 'enemy',
    code: 'advanceRotatingCycle (weapon-cycles.ts), called from tickGuns for the enemy part 4015',
  },
  'suppression-gun': {
    parts: [4017],
    carrier: 'enemy',
    code: 'triggerSuppressionCycle (weapon-cycles.ts), called from fireGun for 4017',
  },
  pierce: { parts: [2009, 2010], carrier: 'player', code: 'kind pierce with explode (tickBullet)' },
  'area-cannon': {
    parts: [3004],
    carrier: 'player',
    code: 'explode on contact for a shell (projectile-contact.ts)',
  },
  leech: {
    parts: [2011],
    carrier: 'player',
    code: 'kind leech: spawnPickups on contact (projectile-contact.ts)',
  },
  buster: { parts: [2012], carrier: 'player', code: 'kind buster: deflectFirstEnemy' },
  bubble: { parts: [2015], carrier: 'player', code: 'kind grow: tickGrow (grow.ts)' },
  ricochet: {
    parts: [2016],
    carrier: 'player',
    code: 'kind ricochet: the wall bounce in tickBullet',
  },
  beam: { parts: [2017], carrier: 'player', code: 'fireDamageBeam and tickDamageBeam (beams.ts)' },
  repulsor: { parts: [2018], carrier: 'player', code: 'kind push: tickRepulsor (repulsor.ts)' },
  'rail-driver': {
    parts: [2023],
    carrier: 'player',
    code: 'fireGun 2023: scheduleShot after the 40-frame charge, a pierce slug with one wall bounce (tickBullet, hasBounceLeft)',
  },
  'prism-beam': {
    parts: [2024],
    carrier: 'player',
    code: 'fireDamageBeam with the weapon angles: three beams, tick 3 and reach 520 (beams.ts)',
  },
  'cluster-barrage': {
    parts: [3018],
    carrier: 'player',
    code: 'kind cluster: tickCluster bursts into six homing seekers (cluster.ts)',
  },
  'gunship-bay': {
    parts: [3019],
    carrier: 'player',
    code: 'fireGun 3019: spawnAlly with the gunship design (60 life, at most four alive)',
  },
  'gunship-guns': {
    parts: [7002, 7003],
    carrier: 'player',
    equipped: [3019],
    code: "a gunship ally's machine gun and seekers: tickGuns of an ally (weapon-targets.ts aim)",
  },
  singularity: {
    parts: [3020],
    carrier: 'player',
    code: 'kind singularity: tickSingularity pulls tanks in, hurts on contact and explodes (singularity.ts)',
  },
  'star-burst': {
    parts: [3005],
    carrier: 'player',
    code: 'kind star: tickStarburst (starburst.ts)',
  },
  seeker: {
    parts: [3009],
    carrier: 'player',
    code: "the player's seeker: tickAvatarSeeker (avatar-seeker.ts)",
  },
  'enemy-seeker': {
    parts: [4002],
    carrier: 'enemy',
    code: "the enemy's seeker: tickHomingProjectile (homing-projectiles.ts)",
  },
  rocket: {
    parts: [3015],
    carrier: 'player',
    code: "the player's rocket launcher: startRocketTimer (fireGun, 3015) and the rocket wobble",
  },
  'rocket-burst': {
    parts: [4020],
    carrier: 'enemy',
    code: 'g.burst: five rockets six frames apart (fireGun 4020 and tickGuns)',
  },
  infect: {
    parts: [3013],
    carrier: 'player',
    code: 'kind infect and the infect status (status.ts)',
  },
  whip: { parts: [3014], carrier: 'player', code: 'kind whip: tickWhip (whip.ts)' },
  'massive-cannon': {
    parts: [3008],
    carrier: 'player',
    code: 'fireGun 3008: the charge and scheduleShot after 26 frames',
  },
  'stun-burst': {
    parts: [3002],
    carrier: 'player',
    code: 'fireGun 3002: stun of every enemy in 145',
  },
  'area-burst': {
    parts: [3003],
    carrier: 'player',
    code: 'fireGun 3003: damage in 145 and the removal of destroyable bullets',
  },
  sticky: {
    parts: [3001],
    carrier: 'player',
    code: "the player's radial volley of 36 sticky shots: fixedAvatar aim, angles of spawnVolley",
  },
  'sticky-shot': {
    parts: [4011],
    carrier: 'enemy',
    code: 'an enemy shot aimed at the avatar (weaponAimPoint) that applies the sticky status',
  },
  ink: { parts: [4018], carrier: 'enemy', code: 'the ink status (status.ts)' },
  jam: { parts: [4025], carrier: 'enemy', code: 'the jam status: tickGuns skips a jammed avatar' },
  converter: { parts: [3006], carrier: 'player', code: 'convertDrones (converter.ts)' },
  'ally-swarm': {
    parts: [3007],
    carrier: 'player',
    code: 'fireGun 3007: spawnAlly with the swarm design, which carries 6001 and 7001',
  },
  'ally-mine-layer': {
    parts: [3016],
    carrier: 'player',
    code: 'fireGun 3016: spawnAlly with the mine layer design, which carries 4009',
  },
  'ally-auto-cannon': {
    parts: [7001],
    carrier: 'player',
    equipped: [3007],
    code: "an ally's auto cannon: the aim of weapon-targets.ts for 7001",
  },
  shield: {
    parts: [3010],
    carrier: 'player',
    code: 'fireGun 3010: attachMountedShield (shields.ts)',
  },
  teleport: {
    parts: [3011],
    carrier: 'player',
    code: 'fireGun 3011/3012 and orderSecondaries, which puts 3011 first',
  },
  'teleport-after': {
    parts: [3012],
    carrier: 'player',
    code: 'orderSecondaries puts 3012 last, so it goes off after the other secondaries',
  },
  apocalypse: {
    parts: [3017],
    carrier: 'player',
    code: 'kind apocalypse: beginCollapse (tickBullet)',
  },
  neutralizer: {
    parts: [4023],
    carrier: 'enemy',
    code: 'fireGun 4023: removes the apocalypse projectile before it collapses the field',
  },
  'auto-cannon': { parts: [5003], carrier: 'player', code: 'tickAutomatic: target a tank' },
  flak: {
    parts: [5004],
    carrier: 'player',
    code: 'tickAutomatic: target a seeker, and kind flak (flak.ts)',
  },
  orbital: {
    parts: [5006],
    carrier: 'player',
    code: "the player's orbitals: tickGuns keeps up to six per gun (5006)",
  },
  'enemy-orbital': {
    parts: [4010],
    carrier: 'enemy',
    code: "the enemy's orbitals: tickGuns fires 4010 by counter, without aim",
  },
  forcefield: {
    parts: [5005],
    carrier: 'player',
    code: 'refreshForcefield and damageTank (damage.ts)',
  },
  mine: { parts: [4009], carrier: 'enemy', code: 'kind mine: tickStaticMine (mines.ts)' },
  'seeker-mine': {
    parts: [4021],
    carrier: 'enemy',
    code: 'kind seekerMine: tickSeekerMine arms near the avatar and homes (mines.ts)',
  },
  'mine-pod': {
    parts: [4022],
    carrier: 'enemy',
    code: 'deactivateNpc (world.ts): six seeker mines when the tank dies',
  },
  spin: { parts: [4019], carrier: 'enemy', code: 'kind spin: tickSpinner (spinner.ts)' },
  sapper: { parts: [4012], carrier: 'enemy', code: 'fireSapper and tickSapper (sapper.ts)' },
  turret: { parts: [4032], carrier: 'enemy', code: 'kind turret and builder: turrets.ts' },
  carrier: {
    parts: [4013],
    carrier: 'enemy',
    code: 'releaseCarrier (projectiles.ts): six seekers when a shot hits the part',
  },
  spawner: { parts: [4003], carrier: 'enemy', code: 'fireGun 4003: spawnEnemy' },
  ripple: {
    parts: [4024],
    carrier: 'enemy',
    code: 'fireGun 4024: a push on the avatar and allies',
  },
  spike: {
    parts: [4026],
    carrier: 'enemy',
    code: 'tickSpike (spikes.ts): contact damage and knockback',
  },
  healer: { parts: [6002], carrier: 'enemy', code: 'tickHealer and tickHealingBeam (healing.ts)' },
  phasing: { parts: [6004], carrier: 'enemy', code: 'tickPhasing (phasing.ts)' },
  aggressor: { parts: [6001], carrier: 'enemy', code: 'tickBehavior 6001: setPursuitPoint' },
  skittish: { parts: [6003], carrier: 'enemy', code: 'tickSkittish (behavior-destinations.ts)' },
  'wall-flower': {
    parts: [6005],
    carrier: 'enemy',
    code: 'tickWallFlower (behavior-destinations.ts)',
  },
};

/**
 * The parts that have no rule of their own: no weapon table and no simulation code reads them,
 * and nothing that a recorded run could see changes with them. This is the only exemption.
 */
export const NO_RULE_PARTS: Record<number, string> = {
  5001: 'Radar: it only points at enemies off screen on the HUD (tactical-hud.ts reads the part, not the rules).',
  5002: 'Health readout: it only shows the health bars of enemies on the HUD.',
};
