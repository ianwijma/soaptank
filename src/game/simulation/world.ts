import type { WorldCommand } from '../core/commands';
import * as exactMath from '../core/exact-math';
import { NEXT_FIELD_WAKE_STEPS, entrySlope, journeyProgress, journeySteps } from './journey-steps';
import { enemySourcesOf, validEnemySources, type EnemySources } from '../core/enemy-sources';
import { shownFavorites, tankIdentity } from '../core/tank-identity';
import { BOSS_TRIGGER_GROWTH, GROWTH_LENGTH, SIMULATION_BOX } from '../core/constants';
import { fieldRadius } from '../core/field-radius';
import { isHeavyShot } from '../core/heavy-shot';
import { killShot } from './kill-shot';
import {
  classLimitForLevel,
  FIRST_BOSS_LEVEL,
  LEVEL_COUNT,
  MAX_LEVEL,
  PLAYER_MAX_LEVEL,
} from '../core/tiers';
import { direction, distance, length, Random, rotate } from '../core/math';
import { displayPixel, displayTwips } from '../core/display-values';
import { displayMatrixPoint, inverseDisplayMatrix } from '../core/display-transform';
import { catalogArt } from '../core/art/art-library';
import { PoseStore, type PoseReader } from '../core/art/pose-store';
import {
  hitPart as shapeHitPart,
  hitTest as shapeHitTest,
  tankDisplayWidth,
  tankProtectionRadius,
} from '../core/art/tank-shapes';
import { ActorArtwork } from './actor-artwork';
import { detachForcefield } from './forcefield';
import { removeTankChild } from './tank-display';
import { killMountedShield } from './shields';
import { MainEffects } from './main-effects';
import { ScreenShake } from './screen-shake';
import { RunPartUnlocks } from '../core/part-unlocks';
import { builtinHighTierTank, defaultUpgradeTank, upgradeClasses } from '../core/upgrade-offers';
import { ProfileClassAllowance } from '../core/profile-class';
import type {
  CollisionTest,
  Effect,
  Field,
  GunState,
  InputFrame,
  Pickup,
  Progression,
  Projectile,
  Rect,
  Stats,
  Tank,
  TankDesign,
  TankPart,
  Vec,
  WorldEvent,
  FxEndCause,
  FxKind,
  FxRecord,
  WorldMode,
} from '../core/types';
import { AVATARS, STARTER } from '../data/catalog';
import { usableTanks, type UsableTank } from './usable-tanks';
import { normalizeDesign } from './design-stats';
import { WEAPONS, type WeaponSpec } from '../data/weapons';
import emitterData from '../data/emitters.json';
import { moveActor } from './actor-movement';
import { ActorParents } from './actor-parents';
import {
  RegisteredEffects,
  EffectChildRemovalError,
  EffectCompletionReadError,
  EffectLayerReadError,
  type PendingEffect,
  type EffectRequest,
} from './registered-effects';
import { HealerTargetReadError } from './healer-target';
import { TurretTargetReadError } from './turrets';
import { SpikeTargetReadError } from './spikes';
import { initializeHomingProjectile, HomingTargetReadError } from './homing-projectiles';
import { FieldRuntime } from './field-runtime';
import { StepTimers } from './step-timers';
import { controlPlayerDirection } from './player-direction';
import { playerVelocity } from './player-velocity';
import { playerHandling } from './play-stats';
import { DAMAGE_TARGET, arenaEnemy, fitsInField, type PracticeTarget } from './arena';
import {
  tickGuns,
  triggerPlayerPrimaries,
  fireGun,
  spawnVolley,
  orderSecondaries,
} from './weapons';
import { tickBullet, starSplit, releaseCarrier, explode } from './projectiles';
import { isBeamCannon, stopDamageBeam } from './beams';
import { createTank, deactivateTankData } from './tank';
import { spawnPickups, tickPickups } from './pickups';
import { PickupDisplays, PickupChildRemovalError, clearPickups } from './pickup-display';
import { damageTank } from './damage';
import { applyDevCommand, unlockBossBeaten, unlockLevel } from './dev-cheats';
import { bossBadge, HIVE_MOTHER_ID, tickBossPhases } from './hive-mother';
import { bossChance, bossPool, miniBossChance, rollBossWave, rollWave, UnitRoster } from './waves';
import { PINATA_UID_BASE, pinataReward, pinataSeed, rollPinata } from './pinata';
import {
  ARENA_SCALE,
  ARENA_WAVE_COUNT,
  WaveArena,
  rollWaveArena,
  tickWaveArena,
  type WaveArenaReadout,
} from './wave-arena';
import { pickSuggested, suggestSeed, SUGGESTED_COUNT } from './suggested';
import { PINATA } from '../data/catalog';
import { tickStatusDecoration, tickStatusTail } from './status';
import fieldGeometry from '../data/field-geometry.json';
import { nextMapMode, type MapMode } from '../core/minimap';
import { HudState, firePanelHeight } from '../core/hud';
import { EditSliderState } from '../core/edit-slider';
import { tutorialForAttachment } from '../core/tutorial';
import { FieldVisit, holdsNoField, pinataAlive } from '../core/field-visit';
import { DEFAULT_VIEW_AREA, TacticalHudState, type HudView } from '../core/tactical-hud';
import { disabledTargetLocks, type TargetLockHooks } from '../core/target-lock';
import { combatEffect, type CombatEffect, type EffectOptions } from './effects';
import { aimInfection } from './infection-projectile';
import { ProjectileTimelines } from './projectile-timelines';
import { forgetLayerMine } from './mine-layers';
import { projectileFlags } from './projectile-flags';
import mineArt from '../data/mine-art.json';
import { initializeSapper } from './sapper';
import { initializeAvatarSeeker } from './avatar-seeker';
import { projectileShapeBounds } from '../core/art/projectile-bounds';
import { authoredProjectileBounds } from '../core/art/projectile-geometry';
import {
  WorldFlow,
  CrossingTargetReadError,
  DeactivatedActorRunError,
  FieldChildRemovalError,
} from './world-flow';
import { BAY_PARTS } from './ally-bays';
import { FieldCache, type StoredField } from './field-cache';
import { FieldDisplays, type UnderAvatarSizeResolver } from './field-display';
import { resolveUnderAvatarSize } from './under-avatar-size';
import { WorldDisplays } from './world-display';

export interface Transit {
  next: Field;
  visit: FieldVisit;
  offset: Vec;
  target: Vec;
  direction: Vec;
  age: number;
  stopShoot: boolean;
  /**
   * Only with the `journey` option (docs/photoreal-test-spec.md, section 4): the transit's planned
   * length in steps, and where the avatar was when it began. The avatar then goes in a straight
   * line from `start` to `target` over `plannedSteps` steps along `journeyProgress(age / plannedSteps,
   * entrySlope)`. The renderer reads the same three values.
   */
  plannedSteps?: number;
  start?: Vec;
  /** The tank's speed on the jump frame, as the curve's start slope (decision 225). */
  entrySlope?: number;
}
export interface FieldConnection {
  from: Pick<Field, 'col' | 'row'>;
  to: Pick<Field, 'col' | 'row'>;
}
export function fieldConnectionKey(from: FieldConnection['from'], to: FieldConnection['to']) {
  return [`${from.col},${from.row}`, `${to.col},${to.row}`].sort().join('|');
}
/** The most FX records one step may add, and the most the buffer holds before the oldest go. */
export const FX_STEP_CAP = 32;
export const FX_BUFFER_CAP = 256;
export const emptyInput = (): InputFrame => ({
  move: { x: 0, y: 0 },
  held: { x: false, y: false },
  fire: false,
  secondary: false,
  aim: { x: SIMULATION_BOX.cx + 100, y: SIMULATION_BOX.cy },
});
export class World {
  private flow = new WorldFlow();
  get mode(): WorldMode {
    return this.flow.mode;
  }
  set mode(value: WorldMode) {
    this.flow.mode = value;
  }
  hitSoundTimer = -1;
  readonly actorParents = new ActorParents();
  /** The animation poses of every tank, for the simulation: only it creates and advances them. */
  readonly poseStore = new PoseStore(catalogArt);
  /** The same poses for readers: hits and sizes, the renderer and the components. */
  get poses(): PoseReader {
    return this.poseStore;
  }
  readonly actorArtwork = new ActorArtwork(this.poseStore);
  readonly pickupDisplays = new PickupDisplays();
  readonly effectEngine = new RegisteredEffects();
  player: Tank;
  private currentField!: Field;
  private fieldContext: Field | null = null;
  private orphaned: { field: Field; screen: Vec }[] = [];
  private callbackFields = new WeakMap<Tank, Field>();
  readonly cache = new FieldCache();
  readonly fieldDisplays: FieldDisplays;
  readonly worldDisplays: WorldDisplays;
  mapPosition = { col: 0, row: 0 };
  private previousMapPosition = { col: 0, row: 0 };
  private runtimes = new WeakMap<Field, FieldRuntime>();
  private projectileParents = new WeakMap<Projectile, FieldRuntime>();
  get currentWrapper(): Field {
    return this.currentField;
  }
  get field(): Field {
    return this.fieldContext ?? this.currentField;
  }
  set field(value: Field) {
    this.currentField = value;
  }
  runtimeFor(field: Field): FieldRuntime {
    let runtime = this.runtimes.get(field);
    if (!runtime) {
      runtime = new FieldRuntime(field, this.effectEngine);
      this.runtimes.set(field, runtime);
    }
    return runtime;
  }
  /** The field's runtime if it has one; unlike `runtimeFor` it never makes one (read-only use). */
  peekRuntime(field: Field): FieldRuntime | undefined {
    return this.runtimes.get(field);
  }
  private get runtime() {
    return this.runtimeFor(this.field);
  }
  get bullets() {
    return this.runtime.bullets;
  }
  set bullets(value: Projectile[]) {
    this.replaceBullets(this.runtime, value);
  }
  private replaceBullets(runtime: FieldRuntime, bullets: Projectile[]) {
    const retained = new Set(bullets);
    for (const bullet of runtime.bullets)
      if (!retained.has(bullet) && this.projectileParents.get(bullet) === runtime)
        this.projectileParents.delete(bullet);
    runtime.bullets = bullets;
    for (const bullet of bullets) this.projectileParents.set(bullet, runtime);
  }
  /** A detached wrapper's bullet layer still parents its surviving children. */
  hasBulletParent(bullet: Projectile) {
    return this.projectileParents.has(bullet);
  }
  bulletGlobal(bullet: Projectile) {
    const parent = this.projectileParents.get(bullet);
    return parent
      ? this.worldDisplays.layerGlobal(bullet, parent.field, 'bullet', this.shake.position)
      : null;
  }
  get pickups() {
    return this.runtime.pickups;
  }
  set pickups(value: Pickup[]) {
    this.runtime.pickups = value;
  }
  get effects() {
    return this.runtime.effects;
  }
  get allies() {
    return this.runtime.allies;
  }
  set allies(value: Tank[]) {
    this.runtime.allies = value;
  }
  activeFields() {
    return [
      {
        field: this.currentField,
        runtime: this.runtimeFor(this.currentField),
        offset: { x: 0, y: 0 },
      },
      ...(this.transit
        ? [
            {
              field: this.transit.next,
              runtime: this.runtimeFor(this.transit.next),
              offset: this.transit.offset,
            },
          ]
        : []),
    ];
  }
  /** Superseded next wrappers remain attached at their last stage-relative position. */
  attachedFields() {
    const player = this.avatarPosition();
    return [
      ...this.activeFields().slice(0, 1),
      ...this.orphaned.map(({ field, screen }) => ({
        field,
        runtime: this.runtimeFor(field),
        offset: { x: screen.x + player.x, y: screen.y + player.y },
      })),
      ...this.activeFields().slice(1),
    ];
  }
  private avatarPosition() {
    return this.actorParents.point(this.player, this.currentField)!;
  }
  /** Tank scalars are a receiver-local bridge, not a second accumulated camera position. */
  private projectAvatar(field: Field) {
    const point = this.actorParents.point(this.player, field)!;
    this.player.x = point.x;
    this.player.y = point.y;
  }
  /** Every actor keeps field-local coordinates; only the shared avatar needs projection. */
  private inField(field: Field, run: () => void) {
    const previous = this.fieldContext;
    this.fieldContext = field;
    this.projectAvatar(field);
    try {
      run();
    } finally {
      this.fieldContext = previous;
      this.projectAvatar(previous ?? this.currentField);
    }
  }
  /** Spawning declines new shots while in transit. Timers still run. */
  addBullet(bullet: Projectile, home?: Tank, target?: Tank, prepare?: () => void) {
    if (this.transit) return false;
    // The arena's switch: an enemy's shot is not made at all, like one declined in transit. Some
    // shots (the sapper, the turret) are marked as an enemy's only in `prepare`, so the shooter
    // counts too.
    if (!this.enemyFire && (bullet.enemy || home?.side === 'enemy')) return false;
    prepare?.();
    // Spawning assigns display coordinates before virtual Setup reads them.
    bullet.x = displayPixel(bullet.x);
    bullet.y = displayPixel(bullet.y);
    if (bullet.kind === 'healBeam')
      bullet.healingHome ??= home ?? this.allTanks().find((tank) => tank.uid === bullet.owner);
    if (bullet.kind === 'apocalypse') bullet.missExempt ??= true;
    if (bullet.kind === 'turret') {
      bullet.turretHome = home;
      bullet.motion ??= direction(bullet.angle, bullet.speed);
    }
    this.projectileTimelines.initialize(bullet);
    initializeSapper(this, bullet, home, target);
    initializeAvatarSeeker(this, bullet, target);
    initializeHomingProjectile(this, bullet, home, target);
    if (bullet.kind === 'infect' && bullet.targetId === null) aimInfection(this, bullet);
    // Spawning writes this AFTER virtual Setup, even if Setup queued removal.
    bullet.movementEnabled = true;
    this.bullets.push(bullet);
    this.projectileParents.set(bullet, this.runtime);
    if (bullet.enemy) this.stats.enemyShots++;
    else {
      this.stats.shots++;
      if (this.runtime.shootTimer === -1) {
        this.emit('shoot');
        this.runtime.shootTimer = 5;
      }
    }
    return true;
  }
  /**
   * Takes a shot out of its field. `cause` is why it ended (render-only, decision 167); null means
   * no cause was recorded, and a heavy shot then ends without a burst.
   */
  removeBullet(bullet: Projectile, cause: FxEndCause | null, field = this.field) {
    const runtime = this.runtimeFor(field);
    const index = runtime.bullets.indexOf(bullet);
    if (index < 0) return false;
    forgetLayerMine(this, bullet);
    runtime.bullets.splice(index, 1);
    // A heavy shot (see isHeavyShot) ends here, once, wherever it ended: the burst's render hook.
    if (cause !== null && isHeavyShot(bullet))
      this.emitFx(() => ({
        kind: 'burst',
        x: bullet.x,
        y: bullet.y,
        field: `${field.col},${field.row}`,
        tankId: bullet.owner,
        part: null,
        angle: bullet.angle,
        size: bullet.radius,
        cause,
      }));
    if (this.projectileParents.get(bullet) === runtime) this.projectileParents.delete(bullet);
    return true;
  }
  /**
   * Spawning an enemy on the current wrapper (or the given field) has no crossing birth gate.
   */
  spawnEnemy(design: TankDesign, point: Vec, field: Field = this.currentWrapper) {
    const enemy = createTank(this.nextId(), design, 'enemy', 0, 0, undefined, undefined, this);
    // Tank setup completes before the spawn assigns its display pose.
    enemy.x = point.x;
    enemy.y = point.y;
    this.attachActor(enemy, field);
    field.enemies.push(enemy);
    return enemy;
  }
  /** Spawning an ally attaches before recording its callback and live-array entry. */
  spawnAlly(design: TankDesign, point: Vec) {
    const field = this.currentWrapper;
    // An ally design carries its own life (15 for the swarm and the mine layer, 60 for the
    // gunship); `createTank` reads it, the one allowed place for a stored ally life.
    const ally = createTank(this.nextId(), design, 'ally', 0, 0, undefined, undefined, this);
    ally.x = point.x;
    ally.y = point.y;
    this.attachActor(ally, field);
    this.runtimeFor(field).allies.push(ally);
    return ally;
  }
  /** addChild followed by setting the callback; Run-array insertion is separate. */
  attachActor(tank: Tank, field: Field) {
    this.actorParents.attach(tank, field);
    this.callbackFields.set(tank, field);
  }
  fieldVisit = new FieldVisit(true);
  fields = new Map<string, Field>();
  connections = new Map<string, FieldConnection>();
  mapMode: MapMode = 1;
  mapHovered = false;
  progression: Progression = { level: 0, history: [STARTER] };
  /**
   * The player's growth bar, from 0 to `growthLength`: the part of each collected bubble that
   * health has no room for. Filling it upgrades the tank; hits never reduce it.
   */
  growth = 0;
  /** The length of the growth bar at the run's level. */
  get growthLength() {
    return GROWTH_LENGTH[this.progression.level];
  }
  /**
   * The field the player was in before it arrived in the current one, or null while it has not
   * left the start field. A lethal hit at level 0 throws the tank back there.
   */
  cameFrom: { col: number; row: number } | null = null;
  private readonly partUnlocks = new RunPartUnlocks();
  get unlockedParts() {
    return this.partUnlocks.parts;
  }
  /**
   * The limits the in-run editor works under: the level, the highest tier and the parts it may
   * use. With the unlock-all cheat they are the unlocked ones (`unlockLevel`), on a copy, so
   * nothing of the run is changed; off, they are the run's own.
   */
  get editorLimits() {
    if (!this.devUnlockAll)
      return {
        level: this.progression.level,
        maxTier: classLimitForLevel(this.progression.level, this.firstBossBeaten),
        unlockedParts: this.unlockedParts,
      };
    const level = unlockLevel(this);
    const unlocks = new RunPartUnlocks();
    unlocks.restore(this.partUnlocks.parts);
    unlocks.unlockThrough(level);
    return {
      level,
      maxTier: classLimitForLevel(level, unlockBossBeaten(this)),
      unlockedParts: unlocks.parts,
    };
  }
  /** Only a restore sets the unlocked parts from outside. */
  restoreUnlockedParts(parts: readonly number[]) {
    this.partUnlocks.restore([...parts]);
  }
  /**
   * The random state and the unlocked parts the run keeps: an open edit menu's draws are left
   * out, as Back would leave them.
   */
  get keptDraws() {
    return {
      rng: this.editMenu?.rng ?? this.rng.state,
      unlockedParts: this.editMenu?.unlocks ?? this.partUnlocks.parts,
    };
  }
  offers: TankDesign[] = [];
  /**
   * While the edit menu is open and nothing is chosen: the random generator and the unlocked
   * parts as they were before it drew its offers. `cancel-edit` (Back) puts both back, so Back
   * leaves the run exactly as it was.
   */
  private editMenu: { rng: number; unlocks: readonly number[] } | null = null;
  stats: Stats = {
    damageDone: 0,
    enemyShots: 0,
    friendlyMissed: 0,
    enemyMissed: 0,
    kills: 0,
    deadheads: 0,
    fighters: 0,
    sumo: 0,
    collected: 0,
    completed: 0,
    visited: 0,
    shots: 0,
    frames: 0,
  };
  events: WorldEvent[] = [];
  /**
   * Render-only FX records (decision 149). Off unless the browser game turns it on, so the server,
   * recordings and tools emit nothing. Add-only: no rule reads it, and it is in no checkpoint.
   */
  fxEnabled = false;
  private fx: FxRecord[] = [];
  private fxThisStep = 0;
  /**
   * A save moment has passed and no save was taken for it yet (plan, workstream C): the start of
   * the run, the arrival in a field, a field clear and a pause set it. Whoever saves the run clears
   * it, between frames (`captureForSave`). No rule reads it. The arena has no save moments.
   */
  saveDue = true;
  achievements = new Set<string>();
  transit: Transit | null = null;
  targetLocks: TargetLockHooks = disabledTargetLocks;
  viewZoom = 1;
  /**
   * The visible area in stage pixels, set by the browser each step like `viewZoom`: the radar's
   * off-screen test and the HUD's positions are drawn in it. Drawing only; no rule reads it, and the
   * recorded-run fingerprint leaves it out.
   */
  viewArea: HudView['visible'] = DEFAULT_VIEW_AREA;
  bossTriggered = false;
  bossDefeated = false;
  /** The ids of the bosses beaten in this run, in the order they fell. Saved in the checkpoint. */
  bossesBeaten: string[] = [];
  /** The id of the boss removed in the field being completed; read once by `completeField`. */
  fallenBossId: string | null = null;
  /** The wave arena the player is in or on the way to, if any. Never saved. */
  waveArena: WaveArena | null = null;
  /** Map keys of wave arenas that were left unfinished: met again, they start over (never saved). */
  readonly arenaSites = new Set<string>();
  /** Whether the field's edge is closed: a wave arena whose last wave is not cleared yet. */
  waveArenaClosed(field: Field): boolean {
    return this.waveArena !== null && this.waveArena.field === field && !this.waveArena.finished;
  }
  /** The player is in a wave arena that is not cleared: nothing is saved, nothing is left. */
  get insideWaveArena(): boolean {
    return this.waveArenaClosed(this.currentField);
  }
  /** What the wave counter shows, or null outside a closed wave arena. Reads, changes nothing. */
  waveArenaReadout(): WaveArenaReadout | null {
    const arena = this.waveArena;
    if (!arena || !this.insideWaveArena) return null;
    return { wave: Math.max(1, arena.wave), waves: ARENA_WAVE_COUNT, countdown: arena.timer };
  }
  secondaryCounter = 0;
  /** Rule state: hit tests read the offset. The shake setting only decides whether it is drawn. */
  readonly shake = new ScreenShake();
  collapse: {
    age: number;
    angle: number;
    shakeTimer: number;
    shakeCount: number;
    flashTimer: number;
    effect: Effect;
    field: Field;
    /** The offset baked into the ring's position. Drawing takes it out unless shake is drawn. */
    shakeAtStart: Vec;
  } | null = null;
  hud = new HudState();
  tacticalHud = new TacticalHudState();
  editSlider = new EditSliderState();
  revision = 0;
  private uid = 1;
  private stepTimers = new StepTimers();
  projectileTimelines = new ProjectileTimelines(() => this.rng.next());
  get mineTimelines() {
    return this.projectileTimelines;
  }
  rng: Random;
  /** For draws only the renderer sees. Nothing a rule reads may come from it. */
  visualRng: Random;
  /**
   * The piñata's own random stream (derived from the seed, saved with a checkpoint), apart from
   * `rng` so that adding it moves no seeded sequence of the rules.
   */
  pinataRng: Random;
  /**
   * The upgrade screen's Suggested draws come from this stream (derived from the seed, saved with
   * a checkpoint), apart from `rng` so that the suggestions move no seeded sequence of the rules.
   */
  suggestRng: Random;
  /**
   * The ids of the player's favorite tanks, set by the shell from the profile. The Suggested
   * section reads them; no rule does, so they are not part of a run's recording.
   */
  favoriteTanks: readonly string[] = [];
  /** The four tanks the upgrade screen suggests, drawn when it opens; empty otherwise. */
  suggested: TankDesign[] = [];
  /** How many piñatas this world has spawned; they take uids from `PINATA_UID_BASE` upward. */
  private pinataCount = 0;
  roster: UnitRoster;
  /** The run's enemy sources: chosen when it starts, never changed, kept in its save. */
  readonly enemySources: EnemySources;
  /**
   * The photoreal test's planned transit (docs/photoreal-test-spec.md, section 4): set only by the
   * hidden switch. Without it every branch of it is skipped and the rules are as they were.
   */
  readonly journey: boolean;
  /**
   * A run of the photoreal test: nothing of it is saved (no checkpoint, profile write or record).
   * The browser services read it; the rules do not.
   */
  readonly testRun: boolean;
  /*
   * The tank shapes, from the numbers in `src/game/data` and this world's animation poses
   * (`core/art/tank-shapes.ts`). They are the same in a browser, in a test and on a server.
   * They stay fields only so an existing test can stand in a shape; nothing under `src/`
   * assigns them (`tests/layer-imports.test.ts`).
   */
  hitTest: CollisionTest = (t, x, y) => shapeHitTest(this.poses, t, x, y);
  displayWidth = (tank: Tank) => tankDisplayWidth(this.poses, tank);
  protectionRadius = (tank: Tank) => tankProtectionRadius(this.poses, tank);
  /** A stopped, finished turret is bounded with its gun aimed at its living owner. */
  projectileBounds(b: Projectile): Rect {
    const owner =
      b.kind === 'turret' ? this.allTanks().find((tank) => tank.uid === b.owner) : undefined;
    return authoredProjectileBounds(b, owner) ?? projectileShapeBounds(b);
  }
  projectileWidth = (b: Projectile) => this.projectileBounds(b).width;
  hitPart = (t: Tank, p: TankPart, x: number, y: number) => shapeHitPart(this.poses, t, p, x, y);
  onProgression: (history: TankDesign[]) => void = () => {};
  onAchievement: (name: string) => void = () => {};
  onCameraMove: (x: number, y: number) => void = () => {};
  onSecondaryHelp: () => void = () => {};
  onUpgradeMenuOpen: () => void = () => {};
  /** Field completion notification, before the calling field completes its tail. */
  onWinScreenOpen: () => void = () => {};
  onBackgroundChange: (running: boolean) => void = () => {};
  private backgroundActive = true;
  /** Last World command; Settings can independently force the browser background on/off. */
  get backgroundRunning() {
    return this.backgroundActive;
  }
  private backgroundState(running: boolean) {
    this.backgroundActive = running;
    this.onBackgroundChange(running);
  }
  constructor(
    public localTanks: TankDesign[] = [],
    history: TankDesign[] = [],
    seed?: number,
    readonly mainEffects = new MainEffects(),
    readonly profileClass = new ProfileClassAllowance(),
    public avatarLibrary: readonly TankDesign[] = localTanks.filter((tank) => tank.avatar),
    underAvatarSizeResolver: UnderAvatarSizeResolver = resolveUnderAvatarSize,
    /** True once the player has had the secondary weapon help, in any run. */
    public secondaryHelpSeen = false,
    /**
     * The test arena (plan, workstream F): one field, with no waves, upgrades or game over, and
     * nothing awarded or saved. See `arena.ts`.
     */
    readonly arena = false,
    /**
     * The enemy sources of the run, fixed for its whole length. Left out, the choice is the one a
     * run had before sources existed: the player's tanks in `localTanks`, if any, mixed in.
     */
    enemySources: EnemySources = enemySourcesOf(localTanks.length > 0),
    /** The photoreal test's options (`journey`, `testRun`); none is set in a normal run. */
    options: { journey?: boolean; testRun?: boolean } = {},
  ) {
    this.journey = options.journey === true;
    this.testRun = options.testRun === true;
    this.enemySources = validEnemySources(enemySources);
    this.fieldDisplays = new FieldDisplays(underAvatarSizeResolver);
    this.worldDisplays = new WorldDisplays(this.fieldDisplays, this.effectEngine);
    this.fieldDisplays.onCollapseSiblingScale = (field, kind, axis, value) =>
      this.worldDisplays.setCollapseScale(field, kind, axis, value);
    this.fieldDisplays.onCollapseHighlightAlpha = (field, value) =>
      this.worldDisplays.setHighlightAlpha(field, value);
    this.rng = new Random(seed);
    // Derived from the run's seed, so drawings repeat too. Zero would stall the generator.
    this.visualRng = new Random((this.rng.state ^ 0x9e3779b9) >>> 0 || 1);
    this.pinataRng = new Random(pinataSeed(this.rng.state));
    this.suggestRng = new Random(suggestSeed(this.rng.state));
    // Door: every design the run is given is normalised (`normalizeDesign`), so what the rules
    // read as `classId` and as a player tank's speed is calculated from the build.
    this.localTanks = localTanks.map(normalizeDesign);
    this.avatarLibrary = this.avatarLibrary.map(normalizeDesign);
    // The pool is what the run's sources put there: a run with no source switched on has none.
    const pool = this.enemySources.sources.length ? this.localTanks : [];
    this.roster = new UnitRoster(this.rng, pool, this.enemySources.mix);
    if (history.length)
      this.progression = {
        level: Math.min(MAX_LEVEL, history.length - 1),
        history: history.slice(0, LEVEL_COUNT).map(normalizeDesign),
      };
    const level = this.progression.level;
    this.field = { col: 0, row: 0, scale: 1, enemies: [], cleared: true, boss: false, tutorial: 1 };
    this.fieldDisplays.create(this.field, true);
    this.fieldDisplays.attach(this.field, { x: 0, y: 0 });
    this.fieldDisplays.attachBottom(this.field);
    // A new or continued run starts with full health and an empty growth bar.
    this.player = createTank(
      this.nextId(),
      this.progression.history[level],
      'player',
      0,
      0,
      undefined,
      undefined,
      this,
    );
    this.fieldDisplays.updateAvatar(this.player, this.field, undefined, this.stats.frames);
    this.fields.set('0,0', this.field);
    this.effectEngine.createFieldLayers(this.field);
    this.worldDisplays.construct(this.field, this.field, true);
    this.effectEngine.register(this.effectEngine.layer(this.field, 'top')!);
    this.effectEngine.register(this.effectEngine.layer(this.field, 'bottom')!);
    this.effectEngine.register(this.effectEngine.screen);
    this.actorParents.sync(this);
    // The arena is no run: its start is no save moment either.
    if (arena) this.saveDue = false;
  }
  nextId() {
    return this.uid++;
  }
  emit(type: WorldEvent['type'], value?: string) {
    this.events.push({ type, value });
  }
  drainEvents() {
    return this.events.splice(0);
  }
  /** The factory is lazy and pure (reads only: no RNG, no mutation), so a disabled world pays nothing. */
  emitFx(make: () => FxRecord): void {
    if (!this.fxEnabled || this.fxThisStep >= FX_STEP_CAP) return;
    this.fxThisStep++;
    this.fx.push(make());
    if (this.fx.length > FX_BUFFER_CAP) this.fx.shift();
  }
  /** A record at a tank's own position, in the current field's coordinates. */
  fxAt(
    kind: FxKind,
    tank: Tank,
    at: Vec = tank,
    part: string | null = null,
    angle = 0,
    size = 0,
    frame?: number,
  ): void {
    this.emitFx(() => ({
      ...(frame === undefined ? {} : { frame }),
      kind,
      x: at.x,
      y: at.y,
      field: `${this.field.col},${this.field.row}`,
      tankId: tank.uid,
      part,
      angle,
      size,
    }));
  }
  drainFx(): FxRecord[] {
    return this.fx.splice(0);
  }
  allTanks() {
    return [this.player, ...this.field.enemies, ...this.allies].filter((t) => !t.dead);
  }
  pause() {
    if (this.flow.pause()) {
      if (!this.arena) this.saveDue = true;
      this.backgroundState(false);
      this.revision++;
    }
  }
  cycleMap() {
    this.mapMode = nextMapMode(this.mapMode);
    this.editSlider.reflow(this.mapMode);
    this.revision++;
  }
  resume() {
    if (this.flow.resume()) {
      this.backgroundState(true);
      this.revision++;
    }
  }
  cycleLock() {
    this.targetLocks.cycle();
    this.revision++;
  }
  /** In the arena: whether the player takes no damage. */
  invulnerable = false;
  /** In the arena: whether enemies shoot. Off, no shot of an enemy is made. */
  enemyFire = true;
  /**
   * Whether the developer cheats (`dev-*` commands) are allowed. Set once by the shell, only in
   * preview and development builds; a world refuses every cheat while it is false.
   */
  devTools = false;
  /** The `dev-*` command types accepted in this world so far. Reports carry it. */
  readonly cheatsUsed = new Set<string>();
  /** Cheat: enemies and enemy weapons do not see or target the player. */
  devInvisible = false;
  /** Cheat: every tank and part counts as unlocked for the player's level (`unlockLevel`). */
  devUnlockAll = false;
  /** In the arena: the damage target and what it has taken, or null. */
  practiceTarget: PracticeTarget | null = null;
  private placeTarget(at: Vec | null) {
    const old = this.practiceTarget?.tank;
    if (old) {
      // Taken away, not killed: no bubbles, no pop and no kill counted.
      deactivateTankData(old);
      old.dead = true;
      this.currentField.enemies.splice(this.currentField.enemies.indexOf(old), 1);
      this.actorParents.detach(old);
      this.actorArtwork.release(old);
      this.practiceTarget = null;
    }
    if (!at) return;
    const tank = this.spawnEnemy(DAMAGE_TARGET, at);
    // The rules' stationary enemy: it neither drives nor turns, and no aim leads it.
    tank.movement.stationary = true;
    this.practiceTarget = { tank, hits: 0, last: 0, total: 0, recent: [] };
  }
  /** In the arena, in place of game over: at rest in the middle of the field, at full health. */
  respawnInArena() {
    const p = this.player;
    p.life = p.maxLife;
    p.velocity = { x: 0, y: 0 };
    p.push = { x: 0, y: 0 };
    this.shiftFieldObjects({ x: -p.x, y: -p.y });
  }
  /** Commands applied since the latest step began. The next step takes them as its own. */
  private pendingCommands: WorldCommand[] = [];
  /** The latest step's commands, in the order applied; they belong beside its input. */
  lastStepCommands: readonly WorldCommand[] = [];
  /** What the latest frame was: a full `step` or an `artwork`-only frame. */
  lastFrameKind: 'step' | 'artwork' = 'step';
  /** True while a step runs; a command issued then waits for the step to end. */
  private stepping = false;
  private deferredCommands: WorldCommand[] = [];
  /**
   * Applies a choice at once, between steps, and files it under the next step. A step is never
   * changed from the inside: a command issued while one runs (from a rule callback, say) is
   * applied when that step ends, which is also where a replay applies it (first thing in the
   * next step). False means a `place-upgrade` or `edit-player` was refused (a state that refuses an
   * edit, wrong mode, or a class above the level's limit); a deferred one reports true.
   */
  command(issued: WorldCommand): boolean {
    // The record and the World each keep their own copy: later changes to the caller's design
    // (its parts included) must not rewrite what was recorded or what the World holds.
    const command = structuredClone(issued);
    if (this.stepping) {
      this.deferredCommands.push(command);
      return true;
    }
    this.pendingCommands.push(command);
    return this.applyCommand(structuredClone(command));
  }
  private applyCommand(command: WorldCommand): boolean {
    switch (command.type) {
      case 'pause':
        this.pause();
        break;
      case 'resume':
        // Play goes on: what an open edit menu drew stays, so a later Back cannot rewind the run.
        this.editMenu = null;
        this.resume();
        break;
      case 'cycle-map':
        this.cycleMap();
        break;
      case 'cycle-lock':
        this.cycleLock();
        break;
      case 'release-fire':
        this.stopPrimaryFire();
        break;
      case 'open-edit-offers':
        // The browser pauses first, after checking `canEdit`; the same rule decides here.
        if (this.mode !== 'paused' || !this.acceptsEdit()) return false;
        // Drawing the offers unlocks parts and uses the random generator. Back gives both back.
        this.editMenu ??= { rng: this.rng.state, unlocks: this.partUnlocks.parts };
        this.offers = this.getOffers();
        break;
      case 'cancel-edit':
        if (this.editMenu) {
          this.rng.state = this.editMenu.rng;
          this.partUnlocks.restore(this.editMenu.unlocks);
          this.editMenu = null;
        }
        this.offers = [];
        this.resume();
        break;
      // Doors: a design a command carries is normalised here, so a recorded run and a live run
      // (which issues the same command) see the same design.
      // `placeUpgrade` and `editPlayer` normalise their design themselves (a direct call is a door
      // too), and refuse one whose calculated class the level does not allow.
      case 'place-upgrade':
        return this.placeUpgrade(command.design);
      case 'edit-player':
        if (!this.acceptsEdit(command.design)) return false;
        // The edit is chosen: what opening the menu did stays, as the old YES kept it.
        this.editMenu = null;
        return this.editPlayer(command.design);
      case 'finish-upgrade':
        this.finishUpgrade();
        break;
      case 'close-secondary-help':
        this.closeSecondaryHelp();
        break;
      case 'continue-after-win':
        this.continueAfterWin();
        break;
      case 'set-avatar-library':
        this.avatarLibrary = command.designs.map(normalizeDesign);
        break;
      case 'set-favorite-tanks':
        this.favoriteTanks = [...command.ids];
        break;
      case 'arena-spawn-enemy': {
        const design = this.arena ? arenaEnemy(command.id, this.localTanks) : undefined;
        if (!design || !fitsInField(design, command.at, this.currentField)) return false;
        this.spawnEnemy(design, command.at);
        this.revision++;
        break;
      }
      case 'arena-damage-target':
        if (!this.arena) return false;
        this.placeTarget(command.at);
        this.revision++;
        break;
      case 'arena-invulnerable':
        if (!this.arena) return false;
        this.invulnerable = command.on;
        this.revision++;
        break;
      case 'arena-enemy-fire':
        if (!this.arena) return false;
        this.enemyFire = command.on;
        this.revision++;
        break;
      default:
        return applyDevCommand(this, command);
    }
    return true;
  }
  /** `commands` are the step's recorded ones; live play has already issued its own. */
  step(input: InputFrame, commands: readonly WorldCommand[] = []) {
    this.beginFrame(commands, 'step');
    try {
      this.runStep(input);
    } finally {
      this.endFrame();
    }
  }
  /**
   * A frame that only advances artwork, for while the upgrade menu or edit flow is open. Poses
   * advance (hit tests read them), but it reads no input and runs no rules: no shake, no step
   * timers, no step tail. It takes and exposes commands like a step, and `lastFrameKind` says
   * which kind of frame it was, so a record holds every frame that moved the world.
   */
  artworkFrame(commands: readonly WorldCommand[] = []) {
    this.beginFrame(commands, 'artwork');
    try {
      this.advanceArtwork();
    } finally {
      this.endFrame();
    }
  }
  private beginFrame(commands: readonly WorldCommand[], kind: 'step' | 'artwork') {
    // Each frame's FX cap starts here, so its commands and artwork emits count against it alone.
    this.fxThisStep = 0;
    for (const command of commands) this.command(command);
    this.lastStepCommands = this.pendingCommands;
    this.lastFrameKind = kind;
    this.pendingCommands = [];
    this.stepping = true;
  }
  private endFrame() {
    this.stepping = false;
    const deferred = this.deferredCommands;
    this.deferredCommands = [];
    for (const command of deferred) this.command(command);
  }
  private runStep(input: InputFrame) {
    this.actorArtwork.enterFrame();
    this.effectEngine.enterFrame();
    this.pickupDisplays.enterFrame();
    // The shake moves, then the timers fire, before this step's rules run (the browser's old
    // order: the stage aged the shake before the world stepped). Both hold while a dialog
    // stops the world, so how long it stays open changes neither. Paused steps still advance
    // projectile poses, so pause length is not wholly free of effect.
    if (this.flow.state !== 'stopped') {
      this.shake.tick(() => this.rng.next());
      this.stepTimers.advance();
    }
    if (!this.mainEffects.hosted) this.mainEffects.tick();
    try {
      this.stepFrame(input);
      // The tail follows the mode switch, including state1 pause.
      // An uncaught listener error skips this tail; the finally artwork pass is separate.
      if (this.hitSoundTimer >= 0) this.hitSoundTimer--;
    } catch (error) {
      // An uncaught target read ends this Run listener; the next frame runs.
      if (
        !(error instanceof HealerTargetReadError) &&
        !(error instanceof TurretTargetReadError) &&
        !(error instanceof SpikeTargetReadError) &&
        !(error instanceof HomingTargetReadError) &&
        !(error instanceof CrossingTargetReadError) &&
        !(error instanceof DeactivatedActorRunError) &&
        !(error instanceof FieldChildRemovalError) &&
        !(error instanceof PickupChildRemovalError) &&
        !(error instanceof EffectLayerReadError) &&
        !(error instanceof EffectChildRemovalError) &&
        !(error instanceof EffectCompletionReadError)
      )
        throw error;
    } finally {
      this.advanceArtwork(false);
    }
  }
  /** Retained artwork continues when Main in mode4 skips the world run listener. */
  advanceArtwork(enterCarrierFrame = true) {
    if (enterCarrierFrame) {
      this.actorArtwork.enterFrame();
      this.effectEngine.enterFrame();
      this.pickupDisplays.enterFrame();
    }
    this.pickupDisplays.advanceArtwork();
    this.fieldDisplays.advanceArtwork();
    this.actorParents.sync(this);
    this.effectEngine.advanceArtwork();
    for (const { runtime } of this.attachedFields()) {
      for (const bullet of runtime.bullets)
        if (!bullet.dead) this.projectileTimelines.advance(bullet);
    }
    this.actorArtwork.advanceArtwork();
  }
  private stepFrame(input: InputFrame) {
    if (this.flow.state === 'collapse') {
      // Pausing player control selects state3: effects/ENTER_FRAME shrink continue, HUD Run stops.
      this.pollEffects();
      if (this.collapse) this.tickCollapse();
      return;
    }
    if (this.flow.state === 'transit') {
      this.stats.frames++;
      this.interfaceFrame(input);
      this.tickActiveFields(input);
      this.pollEffects();
      this.tickTransit();
      return;
    }
    if (this.flow.state !== 'playing') return;
    this.projectAvatar(this.currentField);
    this.stats.frames++;
    // State0 detects an exit before interface/field/avatar work. Its initiation frame
    // still reaches the avatar run; subsequent state2 frames skip it.
    if (!this.transit && length(this.player) > fieldRadius(this.field)) {
      if (this.insideWaveArena) this.holdInsideWall();
      else this.jump(nearestExit(this.player));
    }
    this.interfaceFrame(input);
    this.tickActiveFields(input);
    // The avatar run follows the field run; infection cannot promote/demote a tank until
    // the following interface frame. Passive weapons also observe the completed field step.
    this.tickAvatar(input);
    this.pollEffects();
    if (this.stats.frames % 5 === 0) this.revision++;
  }
  /** A closed edge: the avatar stops at the wall and loses the part of its motion that went out. */
  private holdInsideWall() {
    const player = this.player,
      radius = fieldRadius(this.field),
      reach = length(player);
    const normal = { x: player.x / reach, y: player.y / reach };
    // The avatar stays at the view's centre: the field moves back under it.
    this.shiftFieldObjects({ x: normal.x * radius - player.x, y: normal.y * radius - player.y });
    for (const motion of [player.velocity, player.push]) {
      const outward = motion.x * normal.x + motion.y * normal.y;
      if (outward > 0) {
        motion.x -= outward * normal.x;
        motion.y -= outward * normal.y;
      }
    }
  }
  private interfaceFrame(input: InputFrame) {
    const tank = this.player;
    tank.teleportReady = true;
    // Interface direction/input is independent of the avatar's stunned Run branch.
    controlPlayerDirection(tank, input);
    if (!this.transit) this.movePlayer(input);
    // A planned journey freezes the player's cooldowns like its other timers: it gives no free
    // charge or wear-off (docs/photoreal-test-spec.md, section 4.3, effect 4).
    const frozen = this.journey && this.transit !== null;
    if (frozen) {
      // Nothing counts down.
    } else if (this.secondaryCounter > 0) this.secondaryCounter--;
    else if (this.secondaryCounter === 0) this.secondaryCounter = -1;
    if (!this.transit?.stopShoot) {
      if (input.fire) {
        this.hud.revealFire();
        triggerPlayerPrimaries(this, tank, input);
      } else this.stopPrimaryFire();
      if (input.secondary && this.secondaryCounter < 0 && tank.status.jam === 0) {
        const guns = orderSecondaries(
          tank.guns.filter((gun) => Math.floor(gun.part.type / 1000) === 3),
        );
        if (guns.length) {
          this.hud.revealFire();
          for (const gun of guns) this.fireGun(tank, gun, input);
          this.secondaryCounter = Math.max(
            ...guns.map((gun) => WEAPONS[gun.part.type]?.rate ?? 40),
          );
        }
      }
    }
    this.hud.advance(
      {
        life: tank.life,
        maxLife: tank.maxLife,
        growth: this.growth,
        growthLength: this.growthLength,
      },
      firePanelHeight(tank),
    );
    this.hud.capture(tank, this.secondaryCounter, this.growth, this.growthLength);
    if (tank.status.sticky > 0 && !frozen) tank.status.sticky--;
    this.checkProgression();
    this.editSlider.advance();
  }
  private tickAvatar(input: InputFrame) {
    const tank = this.player;
    this.tickTank(tank, false);
    tank.stunned = tank.status.stun > 0;
    if (tank.stunned) {
      tank.status.stun--;
      tickStatusDecoration(tank);
      this.tickProtection(tank);
      return;
    }
    if (tank.status.jam > 0) tank.status.jam--;
    if (tank.status.jam === 0) tickGuns(this, tank, input, [2, 3, 5]);
    tickStatusDecoration(tank);
    this.tickProtection(tank);
    tickStatusTail(this, tank);
    this.tacticalHud.updatePassives(
      tank,
      this.field.enemies,
      this.hudViewNow(),
      this.flow.state === 'collapse',
    );
  }
  /** What the tactical HUD is drawn for: the visible area and zoom the browser set (drawing only). */
  private hudViewNow(): HudView {
    return { visible: this.viewArea, zoom: this.viewZoom };
  }
  stopPrimaryFire() {
    for (const gun of this.player.guns) if (isBeamCannon(gun.part.type)) stopDamageBeam(this, gun);
  }
  startRocketTimer(owner: Tank, gun: GunState) {
    this.stepTimers.repeat(owner.uid, 5, 10, (index) => {
      if (owner !== this.player || owner.dead) return;
      this.spawnVolley(
        owner,
        gun,
        { ...WEAPONS[3015], angles: [this.rng.int(-10, 10)] },
        index % 5,
      );
    });
  }
  private pollEffects() {
    this.effectEngine.poll();
  }
  private tickActiveFields(input: InputFrame) {
    this.actorParents.sync(this);
    this.tacticalHud.updateAllies(this.allies, this.player, this.hudViewNow());
    this.inField(this.currentField, () => this.tickField(input, this.fieldVisit));
    const transit = this.transit;
    // A planned journey wakes the next field's enemies only in its last steps, so arriving is as
    // safe as in an ordinary crossing (docs/photoreal-test-spec.md, 4.2 step 4, decision 248).
    const asleep =
      transit?.plannedSteps !== undefined &&
      transit.plannedSteps - transit.age > NEXT_FIELD_WAKE_STEPS;
    if (transit && !asleep) this.inField(transit.next, () => this.tickField(input, transit.visit));
  }
  private tickField(input: InputFrame, visit: FieldVisit) {
    this.flushEnemyRemovals();
    const runtime = this.runtime;
    for (const tank of runtime.allyRemovals) {
      const index = runtime.allies.indexOf(tank);
      if (index >= 0) {
        runtime.allies.splice(index, 1);
        this.actorParents.detach(tank);
        this.actorArtwork.release(tank);
      }
    }
    runtime.allyRemovals = [];
    // Separate live arrays: a spawner's newly appended enemies run now.
    for (const enemy of this.field.enemies) this.tickActor(enemy, input);
    for (const ally of this.allies) this.tickActor(ally, input);
    // The live array is looped: spawned fragments run in this same field frame.
    for (const bullet of this.bullets) {
      this.tickBullet(bullet, input);
    }
    for (let index = 0; index < this.bullets.length;) {
      const bullet = this.bullets[index];
      if (bullet.dead || bullet.removeAfterFrame)
        this.removeBullet(bullet, bullet.endCause ?? null);
      else index++;
    }
    tickPickups(this);
    // The wave arena runs once the player is in it (not while crossing), before the field's clear.
    const arena = this.waveArena;
    if (arena && arena.field === this.field && this.field === this.currentField && !this.transit)
      tickWaveArena(this, arena);
    this.completeField(this.field, visit);
    // Queued effects are flushed after the combat/pickup/completion work. The engine
    // still targets the outgoing layer while both wrappers run during a crossing.
    runtime.flushEffects((request) => this.registerEffectRequest(request));
    if (this.runtime.collectTimer >= 0) this.runtime.collectTimer--;
    if (this.runtime.shootTimer >= 0) this.runtime.shootTimer--;
  }
  private tickActor(tank: Tank, input: InputFrame) {
    if (tank.dead && tank.dataActive) return; // Host fixtures can mark death without teardown.
    this.tickTank(tank, false);
    tank.stunned = tank.status.stun > 0;
    if (tank.stunned) {
      // Reaching zero does not enter the active branch until the following Run.
      tank.status.stun--;
      tickStatusDecoration(tank);
      this.tickProtection(tank);
      return;
    }
    const boss = tank.boss;
    if (!boss && tank.status.sticky > 0) tank.status.sticky--;
    tank.teleportReady = true;
    if (!tank.dataActive) {
      // Normal deactivation leaves the state untouched. A retained stunned branch
      // above can finish; active movement then reads its cleared data/vectors.
      if (boss && tank.design.id.startsWith('B1')) tank.x = tank.y = 0;
      throw new DeactivatedActorRunError();
    }
    const target = tank === this.practiceTarget?.tank;
    // Nothing pushes the damage target away.
    if (target) tank.velocity = { x: 0, y: 0 };
    moveActor(tank, this.currentField, this.rng, this.player);
    if (tank.status.jam > 0) tank.status.jam--;
    if (boss) tickBossPhases(this, tank);
    if (tank.status.jam === 0) this.tickGuns(tank, input);
    tickStatusDecoration(tank);
    this.tickProtection(tank);
    tickStatusTail(this, tank);
    if (
      tank.dead ||
      boss ||
      target ||
      length(tank) + tank.radius / 2 <= fieldRadius(this.currentField)
    )
      return;
    if (tank.side === 'enemy') {
      // A bay minion is worth nothing (decision 186): it counts for no badge either.
      if (tank.bayOwner === undefined) this.stats.sumo++;
      this.damage(tank, tank.life);
    } else {
      // The base outside check deactivates allies directly, bypassing shield/forcefield damage.
      tank.life = 0;
      this.dropBubbles(tank, tank.reward);
      this.emit('pop');
      this.fxAt('pop', tank, tank, null, tank.rotation, tank.radius);
      this.deactivateNpc(tank);
    }
  }
  beginCollapse(angle: number) {
    if (this.collapse) return;
    this.runtime.apocalypse = false;
    // The arena's one field cannot be destroyed, nor can a wave arena while its edge is closed.
    if (this.arena || this.insideWaveArena) return;
    const effect = this.addCombatEffect(
      {
        x: -this.player.x * this.viewZoom + this.shake.position.x,
        y: -this.player.y * this.viewZoom + this.shake.position.y,
      },
      'collapse',
      {
        rotation: angle,
        scale: this.field.scale * this.viewZoom,
        randomRotation: false,
        blendMode: 'layer',
      },
      true,
      this.field,
      () => this.finishCollapse(),
    );
    this.collapse = {
      age: 0,
      angle,
      shakeTimer: 0,
      shakeCount: 0,
      flashTimer: 0,
      effect,
      field: this.field,
      shakeAtStart: { ...this.shake.position },
    };
    this.fieldDisplays.beginCollapse(this.field);
    this.flow.collapse();
    this.tacticalHud.updatePassives(this.player, this.field.enemies, this.hudViewNow(), true);
    this.revision++;
  }
  private tickCollapse() {
    const c = this.collapse!;
    c.age++;
    this.fieldDisplays.shrink(c.field, this.currentField);
    if (c.shakeTimer-- <= 0) {
      this.shake.shake(++c.shakeCount);
      c.shakeTimer = c.shakeCount;
    }
    if (c.flashTimer-- <= 0) {
      this.mainEffects.flash();
      c.flashTimer = this.visualRng.int(10, 40);
    }
  }
  private finishCollapse() {
    this.fieldDisplays.finishCollapse(this.collapse!.field, this.currentField);
    for (const ally of this.allies) this.damage(ally, ally.life);
    for (const enemy of this.field.enemies) {
      enemy.reward = Math.floor(enemy.reward / 3);
      this.damage(enemy, enemy.life);
    }
    // Destroy replaces the enemy list without flushing its deletion queue or medal checks.
    this.runtime.enemyRemovals = [];
    this.field.enemies = [];
    this.field.destroyed = true;
    this.field.cleared = true;
    this.bullets = [];
    clearPickups(this, this.field);
    this.allies = [];
    for (const carrier of this.runtime.pending) this.effectEngine.discard(carrier);
    this.projectAvatar(this.currentField);
    this.collapse = null;
    this.flow.restoreControl();
    // Destroy attaches the field directly; only ordinary boundary exits run the final part call.
    this.jump({ x: -1, y: 0 }, false, { finalizeParts: false });
    this.addCombatEffect({ x: 0, y: 0 }, 'collapseFlash', {}, true);
  }
  private tickTank(t: Tank, maintainProtection = true) {
    t.age++;
    if (t.hurtCounter > 0) t.hurtCounter--;
    else if (t.hurtCounter === 0) t.hurtCounter = -1;
    if (maintainProtection) this.tickProtection(t);
  }
  private tickProtection(t: Tank) {
    if (t.shield > 0 && !t.shieldManaged) {
      t.shield--;
      if (t.shield === 0) removeTankChild(t, 'shield-film');
    }
    if (
      t.forcefield < 40 &&
      t.design.parts.some((p) => p.type === 5005) &&
      ++t.forcefieldCounter === 20
    ) {
      t.forcefieldCounter = 0;
      t.forcefield = Math.min(40, t.forcefield + 1);
      if (!t.forcefieldReady && t.forcefield > 0) {
        t.forcefieldReady = true;
        t.forcefield = 40;
        t.forcefieldFrame = 36;
      }
    }
  }
  private movePlayer(input: InputFrame) {
    const p = this.player,
      handling = playerHandling(p.design);
    const max = handling.topSpeed * (p.status.sticky > 0 ? 0.3 : 1);
    // In place: the camera and the tank's readers hold this object.
    const next = playerVelocity(p.velocity, p.push, input, handling, max);
    Object.assign(p.velocity, next.velocity);
    p.push = next.push;
    this.shiftFieldObjects(p.velocity);
  }
  /** Shared camera operation, including teleport's destination-origin displacement. */
  shiftFieldObjects(delta: Vec) {
    this.fieldDisplays.moveCurrent(this.currentField, delta);
    this.projectAvatar(this.currentField);
    this.onCameraMove(delta.x, delta.y);
    this.worldDisplays.follow(this.currentField, this.transit?.next);
    this.fieldDisplays.updateMasks(this.currentField, this.transit?.next);
  }

  nearestEnemy(from: Vec): Tank | undefined {
    return this.field.enemies
      .filter((t) => !t.dead)
      .reduce<Tank | undefined>(
        (a, t) => (!a || distance(t, from) < distance(a, from) ? t : a),
        undefined,
      );
  }
  muzzle(t: Tank, gun: GunState, offset = 13, emitterIndex = 0): Vec {
    const points = (emitterData as Record<string, Vec[]>)[gun.part.type];
    const emitter =
      offset === 0
        ? { x: 0, y: 0 }
        : (points?.[emitterIndex] ?? points?.[0] ?? { x: offset, y: 0 });
    const mount = rotate(gun.part, t.rotation),
      tip = rotate(
        { x: emitter.x * gun.part.scale, y: emitter.y * gun.part.scale },
        t.rotation + gun.angle,
      );
    return { x: t.x + mount.x + tip.x, y: t.y + mount.y + tip.y };
  }
  private tickGuns(t: Tank, input: InputFrame) {
    tickGuns(this, t, input);
  }
  fireGun(t: Tank, gun: GunState, input: InputFrame) {
    fireGun(this, t, gun, input);
  }
  spawnVolley(t: Tank, gun: GunState, spec: WeaponSpec, emitterIndex?: number) {
    return spawnVolley(this, t, gun, spec, emitterIndex);
  }
  private tickBullet(b: Projectile, input: InputFrame) {
    tickBullet(this, b, input);
  }
  starSplit(b: Projectile) {
    starSplit(this, b);
  }
  releaseCarrier(t: Tank, gun: GunState) {
    releaseCarrier(this, t, gun);
  }
  explode(
    b: Projectile,
    radius: number,
    damage: number,
    directTarget?: Tank | Projectile,
    except?: Tank,
  ) {
    explode(this, b, radius, damage, directTarget, except);
  }
  scheduleShield(owner: Tank, gun: GunState) {
    owner.shieldManaged = true;
    // Every trigger queues a callback bound to that mount, without cancelling earlier ones.
    return this.queueEffectCallback({ kind: 'shield', owner, gun, frame: 1, total: 25 });
  }
  scheduleShot(owner: Tank, gun: GunState, frames: number) {
    return this.queueEffectCallback({ owner, gun, total: frames, frame: 1 });
  }
  private carrierRequest(carrier: PendingEffect): EffectRequest {
    this.effectEngine.constructCarrier(carrier);
    return {
      clip: carrier,
      x: 0,
      y: 0,
      name: carrier.kind === 'shield' ? 'top' : 'bottom',
      randomRotation: false,
      callback: () => {
        if (
          carrier.owner.dead ||
          (carrier.owner.side === 'player' && carrier.owner !== this.player)
        )
          return;
        if (carrier.kind === 'shield') killMountedShield(carrier.owner, carrier.gun);
        else {
          const type = carrier.gun.part.type;
          if (type === 3008) {
            this.shake.shake(20);
            this.mainEffects.flash();
          }
          this.spawnVolley(carrier.owner, carrier.gun, WEAPONS[type]);
        }
      },
    };
  }
  private queueEffectCallback(carrier: PendingEffect) {
    // Both weapons explicitly use the world's current wrapper, even while
    // a next-field actor is running after the outgoing field's tail.
    this.runtimeFor(this.currentField).queueEffect(this.carrierRequest(carrier));
    return carrier;
  }
  /** Immediate effect registration for host controls; gameplay uses the field queue. */
  registerEffectCallback(carrier: PendingEffect) {
    this.registerEffectRequest(this.carrierRequest(carrier));
    return carrier;
  }
  /** Counters record nominal contact damage before damage applies protection. */
  recordDamageDone(amount: number) {
    this.stats.damageDone += amount;
  }
  damage(t: Tank, amount: number, bullet?: Projectile) {
    damageTank(this, t, amount, bullet);
  }
  kill(t: Tank) {
    if (t.dead) return;
    // Both wrappers tick during a crossing: the release looks at the tank's own field, while the
    // burst lands where every drop lands (the current field).
    const owner = this.callbackFields.get(t) ?? this.field;
    const dropped = this.runtimeFor(this.currentField).pickups;
    const before = dropped.length;
    if (t.side === 'enemy') this.dropBubbles(t, t.reward, t.pinata === true);
    this.emit(t.side === 'ally' ? 'death' : 'pop');
    this.fxAt('pop', t, t, null, t.rotation, t.radius);
    if (t.side === 'enemy' && t.status.infect > 0)
      for (let i = 0; i < 2; i++)
        this.addBullet({
          uid: this.nextId(),
          owner: t.uid,
          enemy: false,
          x: t.x,
          y: t.y,
          angle: this.rng.int(0, 360),
          heading: 0,
          speed: 6,
          damage: 1,
          radius: 3,
          kind: 'infect',
          status: 'infect',
          age: 0,
          life: Infinity,
          explode: 0,
          hit: new Set(),
          targetId: null,
          dead: false,
          symbol: 15,
          orbit: 0,
        });
    this.deactivateNpc(t);
    if (t.pinata) this.releasePull(owner, dropped.slice(before));
  }
  /** Deactivation: primary finals precede data clearing, dead flag and field callback. */
  private deactivateNpc(t: Tank) {
    // Decision 186: an enemy's bay minions go with it, with no reward (they have none).
    if (t.side === 'enemy' && t.guns.some((gun) => BAY_PARTS.includes(gun.part.type)))
      for (const minion of (this.callbackFields.get(t) ?? this.field).enemies)
        if (minion.bayOwner === t.uid && !minion.dead) this.kill(minion);
    for (const gun of t.guns)
      if (gun.part.type === 4022) {
        for (let i = 0; i < 6; i++) {
          this.addBullet({
            uid: this.nextId(),
            owner: t.uid,
            enemy: true,
            kind: 'seekerMine',
            x: t.x,
            y: t.y,
            angle: this.rng.int(0, 360),
            heading: 0,
            speed: 4,
            damage: 7,
            radius: 2,
            age: 0,
            life: Infinity,
            explode: 0,
            targetId: null,
            hit: new Set(),
            dead: false,
            symbol: mineArt.seeker.symbol,
            artScale: 1,
            orbit: 0,
            scatter: this.rng.int(4, 22),
          });
        }
      }
    for (const b of this.bullets)
      if (b.owner === t.uid && ['beam', 'whip'].includes(b.kind)) killShot(b, 'leave');
    deactivateTankData(t);
    t.dead = true;
    if (t.side === 'enemy') {
      if (t.bayOwner === undefined) this.stats.kills++;
      this.runtimeFor(this.callbackFields.get(t) ?? this.field).enemyRemovals.push(t);
    } else this.runtimeFor(this.callbackFields.get(t) ?? this.field).allyRemovals.push(t);
  }
  /** Enemy removal classifies the birth code only when the queued object detaches. */
  flushEnemyRemovals() {
    const runtime = this.runtime;
    for (const tank of runtime.enemyRemovals) {
      const index = this.field.enemies.indexOf(tank);
      if (index < 0) continue;
      if (tank.boss) this.fallenBossId = tank.design.id;
      const key = this.roster.lookupKey(tank.rosterIdentity);
      if (key.includes('DeadHead')) this.stats.deadheads++;
      if (key.includes('Fighter')) this.stats.fighters++;
      if (key === 'HeavyMiniBoss' && this.progression.level <= 3) this.award('David and Goliath');
      // Equality is intentional: two protected pushes can skip exactly50.
      if (this.stats.deadheads === 200) this.award('Headhunter');
      if (this.stats.fighters === 100) this.award('Dogfighter');
      if (this.stats.sumo === 50) this.award('Pro Sumo');
      if (this.actorParents.hasParent(tank) && !this.actorParents.inField(tank, this.field))
        throw new FieldChildRemovalError();
      this.actorParents.detach(tank);
      this.field.enemies.splice(index, 1);
      this.actorArtwork.release(tank);
    }
    runtime.enemyRemovals = [];
  }
  dropBubbles(pos: Vec, amount: number, burst = false) {
    spawnPickups(
      this,
      pos,
      amount,
      this.runtimeFor(this.currentField).pickups,
      false,
      this.currentField,
      burst,
    );
  }
  /**
   * The XP pull of a cleared field starts once no piñata is alive: the bubbles the field waited
   * with, and the piñata's own burst, are all pulled to the player together.
   */
  private releasePull(field: Field, burst: readonly Pickup[] = []) {
    if (field.cleared !== true || pinataAlive(field.enemies)) return;
    for (const b of [...this.runtimeFor(field).pickups, ...burst]) {
      b.forced = true;
      b.scattering = false;
    }
  }
  private completeField(field: Field, visit: FieldVisit) {
    if (!visit.canComplete(field) || this.waveArenaClosed(field)) return;
    // The field is marked completed before the reward, unlock, map and wipe writes.
    this.stats.completed++;
    this.revision++;
    // The completion check uses the current wrapper, even if the next one called it.
    // The first win over each boss of a run shows the win screen and gives its badge; a repeat
    // win over the same boss is a normal clear.
    const bossId = this.currentField.boss ? this.fallenBossId : null;
    if (this.currentField.boss) this.fallenBossId = null;
    if (
      this.currentField.boss &&
      (bossId === null ? !this.bossDefeated : !this.bossesBeaten.includes(bossId))
    ) {
      this.bossDefeated = true;
      if (bossId !== null) this.bossesBeaten.push(bossId);
      if (this.flow.state === 'playing') {
        this.flow.openWin();
        this.backgroundState(false);
        this.onWinScreenOpen();
        this.emit('win');
      }
      this.award(bossBadge(bossId));
      const cells = [...this.fields.values()];
      const col = this.transit?.next.col ?? this.currentField.col,
        row = this.transit?.next.row ?? this.currentField.row;
      const extremes = [
        Math.abs(Math.min(0, col, ...cells.map((f) => f.col))),
        Math.max(0, col, ...cells.map((f) => f.col)),
        Math.abs(Math.min(0, row, ...cells.map((f) => f.row))),
        Math.max(0, row, ...cells.map((f) => f.row)),
      ];
      if (bossId !== HIVE_MOTHER_ID && extremes.includes(this.stats.visited))
        this.award('Masochist');
    }
    const runtime = this.runtimeFor(field);
    this.editSlider.trigger(this.progression.level, this.mapMode);
    visit.completed = true;
    field.cleared = true;
    // A living piñata holds the pull back; its death releases it (`kill`).
    this.releasePull(field);
    this.saveDue = true;
    const dot = this.fields.get(`${this.mapPosition.col},${this.mapPosition.row}`);
    if (dot) dot.cleared = true;
    for (const b of runtime.bullets)
      if (b.enemy && (['mine', 'seekerMine'].includes(b.kind) || projectileFlags(b).seeker))
        b.wipe = true;
  }

  private checkProgression() {
    // No upgrades or downgrades in the arena; zero health is handled by the damage itself.
    if (this.arena) return;
    const p = this.player;
    if (p.life <= 0) {
      if (this.progression.level === 0) {
        this.escapeAtLevelZero();
      } else {
        // The earlier tank starts with full health and an empty growth bar.
        this.progression.level--;
        this.growth = 0;
        this.rebuildPlayer(this.progression.history[this.progression.level]);
        // A death in a wave arena throws the tank out as well; the arena starts over.
        if (this.insideWaveArena && !this.transit)
          this.jump(this.throwDirection() ?? nearestExit(this.avatarPosition()), true);
      }
      return;
    }
    // Level 6 is the boss level: the levels above it open once the first boss is beaten.
    const mayRise =
      this.progression.level < FIRST_BOSS_LEVEL ||
      (this.progression.level < PLAYER_MAX_LEVEL && this.firstBossBeaten);
    if (this.growth >= this.growthLength && mayRise) {
      this.progression.level++;
      // The new level's bar empties here, once, also while the upgrade menu is open. What is
      // collected after this moment stays, whether the tank is placed by the menu or re-earned.
      this.growth = 0;
      this.profileClass.recordUpgrade(this.progression.level, this.firstBossBeaten);
      this.emit('upgrade');
      const design = this.progression.history[this.progression.level];
      if (design) this.rebuildPlayer(design);
      else {
        this.offers = this.getOffers();
        this.suggested = this.suggestTanks();
        this.flow.openUpgrade();
        this.backgroundState(false);
        this.onUpgradeMenuOpen();
        this.revision++;
      }
    }
  }
  getOffers(): TankDesign[] {
    const current = this.player.design.classId,
      level = unlockLevel(this);
    // The run's own unlocks follow the real level only: the unlock-all cheat judges the offers by
    // `level` but never writes to the run (its unlocks are saved and outlast turning it off).
    this.partUnlocks.unlockThrough(this.progression.level);
    const offers: TankDesign[] = [];
    const library = [...AVATARS, ...this.avatarLibrary];
    const limit = classLimitForLevel(level, unlockBossBeaten(this));
    for (const classId of upgradeClasses(current, level > FIRST_BOSS_LEVEL ? limit : undefined)) {
      // A fresh profile still rolls its default-vs-search preference, because the draw
      // advances the random stream; both routes reach the default tank since online
      // search is unavailable.
      this.rng.int(1, 2);
      const tank = this.offerTank(library, classId, level);
      // The lookup matches by stored class, gun points and tier only; a tank above the level's
      // class limit (a saved tier 3 body at level 1) is not an offer.
      if (tank && this.withinClassLimit(tank)) offers.push(tank);
    }
    // An upgrade always has an offer. A continued history that holds only tanks above the level's
    // class limit (it starts with a tier 4 tank, say) would leave none: the level's default tank
    // is offered then, the lookup a fresh profile uses for the level's own class. It draws no
    // random numbers. Level 0 has no default tank (no upgrade happens there).
    if (!offers.length) {
      const fallback = this.offerTank(library, limit, level);
      if (fallback) offers.push(fallback);
    }
    return offers;
  }
  /**
   * The offer for one class: the default tank of the lookup, except for tier 7 and 8, where a
   * saved tank of the run's library with the exact budget still wins and otherwise a built-in tank
   * at or under the budget is picked with the rule rng (decision 64).
   */
  private offerTank(library: readonly TankDesign[], classId: number, level: number) {
    if (classId < 7) return defaultUpgradeTank(library, classId, level);
    return (
      defaultUpgradeTank(this.avatarLibrary, classId, level) ??
      builtinHighTierTank(AVATARS, classId, level, this.rng, this.player.design.id) ??
      defaultUpgradeTank(library, classId, level)
    );
  }
  /**
   * Every tank the player can use at the current level (plan, workstream H, "Usable"): the built-in
   * tanks and the run's avatar library, each judged by `usableTanks`. The new upgrade screen and
   * the in-run Edit menu list this. Pure: no random number is drawn, no part is unlocked and
   * nothing is changed, so it can be asked at any time. Built-in tanks come first, then the
   * library; a tank in both lists under one id is listed once, in its library form if that form is
   * usable (the newest form wins, as in the default-tank lookup), else in its built-in form. The
   * level decides the tier and the weapon points; the parts are those the run has unlocked, plus
   * what the level unlocks, so a run that was downgraded still lists the tanks its kept unlocks
   * allow (the same list the creator edits with).
   */
  usableOffers(level = unlockLevel(this)): UsableTank[] {
    const byId = new Map<string, UsableTank>();
    // A copy of the run's unlocks taken through this level: nothing of the run is changed.
    const unlocks = new RunPartUnlocks();
    unlocks.restore(this.partUnlocks.parts);
    unlocks.unlockThrough(level);
    // Usable first, then one entry per id: a library form that is not usable (a locked weapon)
    // must not hide the built-in tank of the same id.
    for (const found of usableTanks(
      [...AVATARS, ...this.avatarLibrary],
      level,
      unlocks.parts,
      unlockBossBeaten(this),
    ))
      byId.set(found.tank.id, found);
    // The same tank held twice is listed once (docs/decisions.md 179): two built-in tanks are never
    // merged, a library tank replaces a built-in one of its identity, and of two library tanks the
    // first (the player's own) stays.
    const builtIn = new Set(AVATARS.map((tank) => tank.id));
    const byIdentity = new Map<string, UsableTank>();
    const merged: UsableTank[] = [];
    for (const found of byId.values()) {
      const identity = tankIdentity(found.tank);
      if (identity === undefined) {
        merged.push(found);
        continue;
      }
      const earlier = byIdentity.get(identity);
      if (!earlier) {
        byIdentity.set(identity, found);
        merged.push(found);
      } else if (builtIn.has(earlier.tank.id) && !builtIn.has(found.tank.id)) {
        // A library form wins over the built-in one: it takes the built-in tank's place.
        merged[merged.indexOf(earlier)] = found;
        byIdentity.set(identity, found);
      } else if (builtIn.has(earlier.tank.id) && builtIn.has(found.tank.id)) merged.push(found);
    }
    return merged;
  }
  /**
   * What the upgrade screen suggests now (`pickSuggested`): the favorites first, then random
   * usable tanks, never the tank the player drives now. It draws only from `suggestRng`, never
   * from `rng`. An upgrade always has something to choose (plan, "How the items were read (step
   * 6)", an upgrade with no offer): when nothing can be suggested, the level's offers stand in, the
   * default tank of `getOffers` and its fallback. They are drawn before this runs, so nothing
   * random is drawn here.
   */
  private suggestTanks(
    usable = this.usableOffers(),
    rng = this.suggestRng,
    offers: readonly TankDesign[] = this.offers,
  ): TankDesign[] {
    // Favourites and "never the driven tank" go by tank identity (decision 179): a favourite on a
    // hidden copy counts for the kept copy, and the driven tank's twin is not suggested either.
    const drivenIdentity = tankIdentity(this.player.design);
    const sameBuild = (design: TankDesign, identity: string | undefined) =>
      identity !== undefined && tankIdentity(design) === identity;
    const favorites = shownFavorites(
      this.favoriteTanks,
      [...AVATARS, ...this.avatarLibrary],
      usable.map((found) => found.tank),
    );
    const driven = [
      this.player.design.id,
      ...usable.filter((found) => sameBuild(found.tank, drivenIdentity)).map((f) => f.tank.id),
    ];
    const picked = pickSuggested(usable, favorites, rng, driven);
    // The built-in tier 7 and 8 tanks offered at levels 7 and 8 (decision 58) are always among the
    // suggestions, not left to the draw: they take the last slots, after the favorites. The draw
    // itself is made as before.
    const required = offers.filter(
      (offer) =>
        offer.classId >= 7 &&
        offer.id !== this.player.design.id &&
        !sameBuild(offer, drivenIdentity) &&
        AVATARS.some((avatar) => avatar.id === offer.id),
    );
    if (required.length) {
      // A library copy of a required build is the same tank (decision 179): it is shown once.
      const rest = picked.filter(
        (tank) => !required.some((r) => r.id === tank.id || sameBuild(tank, tankIdentity(r))),
      );
      return [...rest.slice(0, Math.max(0, SUGGESTED_COUNT - required.length)), ...required];
    }
    return picked.length ? picked : [...offers];
  }
  /**
   * What the next upgrade will suggest, so that its pictures can be drawn ahead: null when no menu
   * opens at the next level. It reads only: the draws come from a copy of the suggestions' stream
   * and nothing is unlocked. The built-in tier 7 and 8 offers are drawn by the rules' stream and so
   * are not known before.
   */
  upcomingSuggested(): TankDesign[] | null {
    const level = this.progression.level;
    const mayRise = level < FIRST_BOSS_LEVEL || (level < PLAYER_MAX_LEVEL && this.firstBossBeaten);
    if (!mayRise || this.progression.history[level + 1]) return null;
    const next = Math.min(PLAYER_MAX_LEVEL, unlockLevel(this) + 1);
    return this.suggestTanks(this.usableOffers(next), new Random(this.suggestRng.state), []);
  }
  /** Whether the design's calculated class is one the current level allows (`classLimitForLevel`). */
  private withinClassLimit(design: TankDesign) {
    return design.classId <= classLimitForLevel(unlockLevel(this), unlockBossBeaten(this));
  }
  /**
   * Whether the first boss is beaten in this run. A level above 6 can only be reached after it, so
   * a run that starts at such a level counts as having beaten it.
   */
  get firstBossBeaten() {
    return this.bossDefeated || this.progression.level > FIRST_BOSS_LEVEL;
  }
  /** Headless choice adapter; the browser separates placement from presentation completion. */
  selectUpgrade(design: TankDesign) {
    if (!this.placeUpgrade(design)) return;
    this.finishUpgrade();
  }
  /**
   * Places the avatar before starting its retained presentation reversal. A door: the design is
   * normalised here, so a direct call and the command see the same one. False: not in the upgrade
   * mode, or the design's calculated class is above the level's limit.
   */
  placeUpgrade(design: TankDesign) {
    if (!this.acceptsUpgrade(design)) return false;
    return this.install(normalizeDesign(design));
  }
  /** Whether `placeUpgrade` would take this design now. Pure: it changes nothing. */
  acceptsUpgrade(design: TankDesign) {
    return this.mode === 'upgrade' && this.withinClassLimit(normalizeDesign(design));
  }
  /** Destroy restores the shared saved mode only after presentation completes. */
  finishUpgrade() {
    this.flow.closeUpgrade();
    this.backgroundState(true);
    this.offers = [];
    this.suggested = [];
    this.revision++;
  }
  continueAfterWin() {
    if (!this.flow.closeWin()) return;
    this.backgroundState(true);
    this.revision++;
  }
  /**
   * Same door and the same class limit as `placeUpgrade`; false when the design is refused.
   * An in-run edit changes the build and nothing else (maintainer, 2026-12-03): growth is kept, and
   * health keeps its number while its maximum becomes the new build's. Health never goes over its
   * maximum, so a smaller maximum caps it (an unconfirmed reading in the plan, section K).
   */
  editPlayer(design: TankDesign) {
    if (!this.acceptsEdit(design)) return false;
    return this.install(normalizeDesign(design), true);
  }
  /**
   * Installs a normalised design as the player's tank; the caller asked `accepts…` first. An edit
   * (`keepHealth`) keeps the health number, capped at the new maximum.
   */
  private install(design: TankDesign, keepHealth = false) {
    const kept = this.player.life;
    this.progression.history[this.progression.level] = design;
    this.rebuildPlayer(design);
    if (keepHealth) this.player.life = Math.min(kept, this.player.maxLife);
    this.onProgression([...this.progression.history]);
    this.revision++;
    return true;
  }
  /**
   * The one rule for an edit, read by the Edit control (`canEdit`), by `open-edit-offers` (without
   * a design), by `editPlayer` / `edit-player` and by the browser before it stores a saved tank
   * (with the design). Pure: it changes nothing. Accepted: playing, or paused by the edit flow (the
   * browser checks `canEdit`, then pauses before it offers the editor), and the secondary help that
   * a saved edit opened while the flow is paused (the creator's save dialog can still say "Return
   * to editing" behind it). Not during a crossing, not in the upgrade menu, the win screen or a
   * collapse, not in the help of an upgrade or a downgrade, and not while the tank is dying
   * (health at or below 0, its downgrade pending). An unconfirmed reading, plan section K. With a
   * design, its calculated class must also be one the level allows (`classLimitForLevel`).
   */
  acceptsEdit(design?: TankDesign) {
    return (
      !this.arena &&
      !this.transit &&
      this.player.life > 0 &&
      (this.mode === 'playing' || this.mode === 'paused' || this.flow.helpWhilePaused) &&
      (!design || this.withinClassLimit(normalizeDesign(design)))
    );
  }
  /** Whether the Edit control is on: an edit is accepted, while playing, once the slider is out. */
  get canEdit() {
    return (
      this.acceptsEdit() &&
      this.editSlider.enabled &&
      this.progression.level >= 1 &&
      this.mode === 'playing'
    );
  }
  /**
   * After an upgrade, a downgrade or an edit: the new tank starts with full health (its build's
   * player health); an edit sets health back to what it was, capped. The growth bar is not touched
   * here: a downgrade empties it first, an upgrade emptied it when it happened (so bubbles
   * collected since then stay), and an edit keeps it.
   */
  private rebuildPlayer(design: TankDesign) {
    this.targetLocks.clear(0);
    this.tacticalHud.clear();
    const old = this.player;
    this.stepTimers.cancel(old.uid);
    this.stopPrimaryFire();
    this.player = createTank(
      this.nextId(),
      design,
      'player',
      old.x,
      old.y,
      undefined,
      undefined,
      this,
    );
    this.actorParents.setAvatar(this.player);
    this.player.rotation = old.rotation;
    this.player.velocity = { ...old.velocity };
    this.player.push = { ...old.push };
    this.fieldDisplays.updateAvatar(
      this.player,
      this.currentField,
      this.transit?.next,
      this.stats.frames,
    );
    this.secondaryCounter = 0;
    this.revision++;
    // PlaceAvatar tests only replacement avatars, including edits and downgrades.
    if (
      !this.secondaryHelpSeen &&
      this.player.guns.some((g) => Math.floor(g.part.type / 1000) === 3)
    ) {
      this.secondaryHelpSeen = true;
      this.flow.openSecondaryHelp();
      this.onSecondaryHelp();
    }
  }
  closeSecondaryHelp() {
    if (this.flow.closeSecondaryHelp()) this.revision++;
  }
  /**
   * Health zero at level 0: the tank stays at level 0 with full health and a half-full growth bar,
   * and is thrown into the field it came from, or into the nearest neighbouring field when it has
   * not left the start field (or that field is gone). Damage handles it synchronously, before
   * pickups run.
   */
  escapeAtLevelZero() {
    this.player.life = this.player.maxLife;
    this.growth = Math.floor(this.growthLength / 2);
    this.jump(this.throwDirection() ?? nearestExit(this.avatarPosition()), true);
  }
  /** The jump direction that lands exactly in `cameFrom`, or null if no jump does. */
  private throwDirection(): Vec | null {
    const target = this.cameFrom;
    if (!target) return null;
    const dir = {
      x: Math.sign(target.col - this.mapPosition.col),
      y: Math.sign(target.row - this.mapPosition.row),
    };
    if ((dir.x === 0) === (dir.y === 0)) return null;
    // A jump passes over destroyed fields; see where this one would land.
    let col = this.mapPosition.col + dir.x,
      row = this.mapPosition.row + dir.y;
    while (this.cache.get(col, row)?.destroyed) {
      col += dir.x;
      row += dir.y;
    }
    return col === target.col && row === target.row ? dir : null;
  }
  jump(dir: Vec, deadhead = false, { finalizeParts = true }: { finalizeParts?: boolean } = {}) {
    // The arena is one field: driving past its edge crosses into nothing.
    if (this.arena) return;
    const stopShoot = this.transit?.stopShoot ?? false;
    const tutorial = tutorialForAttachment(this.stats.visited);
    this.previousMapPosition = { ...this.mapPosition };
    let col = this.mapPosition.col + dir.x,
      row = this.mapPosition.row + dir.y;
    let stored = this.cache.get(col, row);
    // Only Apocalypse's destroyed fields are holes; ordinary cleared fields remain destinations.
    while (stored?.destroyed) {
      col += dir.x;
      row += dir.y;
      stored = this.cache.get(col, row);
    }
    // Attaching a new field constructs1551 and its actor-layer tutorial before
    // either population or cached reparenting, and before all setters.
    const next: Field = {
      col,
      row,
      scale: 1,
      boss: false,
      cleared: false,
      tutorial,
      enemies: [],
    };
    this.fieldDisplays.create(next);
    // A jump back into the field that is still live (a level-zero throw during a crossing, before
    // it unloads) meets that field as it is now: its enemies and XP go to the arriving field, and
    // the older cache entry (if any) is not used (decision 233).
    const live = this.currentField;
    if (live.col === col && live.row === row && !live.destroyed && this.waveArena?.field !== live) {
      const lying = this.runtimeFor(live);
      const kept: Pickup[] = [];
      for (const pickup of lying.pickups) {
        this.pickupDisplays.remove(pickup, live);
        if (!pickup.dead) kept.push(pickup);
      }
      lying.pickups = [];
      this.cache.store(live, col, row, kept);
      stored = this.cache.get(col, row);
    }
    if (!stored) {
      const distance = deadhead ? -1 : exactMath.hypot(col, row);
      const firstBoss =
        !deadhead &&
        !this.bossTriggered &&
        this.progression.level === FIRST_BOSS_LEVEL &&
        this.growth >= BOSS_TRIGGER_GROWTH;
      // After the first boss, a player with a tier 7 or 8 tank meets bosses and mini bosses by
      // chance. Both rolls use the world rng, only then, so earlier rolls are unchanged. The
      // wave's own rolls and the field's size follow in `rollWave`.
      const tier = this.player.design.classId;
      const later = !deadhead && !firstBoss && this.firstBossBeaten && tier >= 7;
      const laterBoss = later && this.rng.next() < bossChance(distance, tier);
      // A wave arena is met after the first boss, far out, in the same roll: never in a boss
      // field. A site that was left unfinished starts over, with no new draw.
      const key = `${col},${row}`;
      const arenaField =
        !deadhead &&
        (this.arenaSites.has(key) ||
          (!firstBoss && !laterBoss && this.firstBossBeaten && rollWaveArena(distance, this.rng)));
      const miniBoss =
        later && !laterBoss && !arenaField && this.rng.next() < miniBossChance(distance, tier);
      // An arena field is never a boss field, even when its boss roll came up.
      const boss = (firstBoss || laterBoss) && !arenaField;
      const wave = arenaField
        ? { scale: ARENA_SCALE, designs: [] }
        : boss
          ? rollBossWave(this.rng, bossPool(distance, tier, firstBoss))
          : rollWave(
              distance,
              this.rng,
              this.roster.localTanks,
              this.roster,
              this.firstBossBeaten && !deadhead
                ? { miniBossTier: miniBoss ? (tier >= 8 ? 8 : 7) : undefined }
                : undefined,
            );
      if (firstBoss) this.bossTriggered = true;
      next.scale = wave.scale;
      next.boss = boss;
      // A jump made while another is still crossing leaves that field behind unvisited.
      if (this.transit && this.waveArena?.field === this.transit.next) this.waveArena = null;
      if (arenaField) this.waveArena = new WaveArena(next);
      for (const design of wave.designs) {
        // Only the boss encounter's designs (the built-in `BOSSES` table) make a boss tank.
        const t = createTank(
          this.nextId(),
          design,
          'enemy',
          0,
          0,
          undefined,
          undefined,
          this,
          boss,
        );
        // Setup finishes, then samples with the field background at scale 1.
        t.x = this.rng.int(-200, 200);
        t.y = this.rng.int(-200, 200);
        t.rotation = this.rng.int(-180, 180);
        this.attachActor(t, next);
        next.enemies.push(t);
      }
      // A normal wave (never the boss's) may bring one piñata. Everything it draws comes from its
      // own stream, and its uid from its own range, so the rules' sequences stay as they were.
      if (!boss && !arenaField && rollPinata(this.pinataRng) && wave.designs.length) {
        const bonus = createTank(
          PINATA_UID_BASE + this.pinataCount++,
          PINATA,
          'enemy',
          0,
          0,
          undefined,
          undefined,
          this,
          false,
          true,
        );
        bonus.reward = pinataReward(wave.designs);
        bonus.x = this.pinataRng.int(-200, 200);
        bonus.y = this.pinataRng.int(-200, 200);
        bonus.rotation = this.pinataRng.int(-180, 180);
        this.attachActor(bonus, next);
        next.enemies.push(bonus);
      }
      this.stats.visited++;
      if (this.stats.visited === 100) this.award('Explorer');
    } else {
      next.scale = stored.scale;
      next.cleared = this.fields.get(`${col},${row}`)?.cleared ?? false;
      // A boss field stays one when it is left and met again.
      next.boss = this.fields.get(`${col},${row}`)?.boss ?? false;
      this.reviveField(next, stored);
    }
    this.mapPosition = { col, row };
    this.fields.set(`${col},${row}`, next);
    this.connections.set(fieldConnectionKey(this.previousMapPosition, this.mapPosition), {
      from: { ...this.previousMapPosition },
      to: { ...this.mapPosition },
    });
    // Reattachment builds a new start display even when the stored field already exists.
    next.tutorial = tutorial;
    this.fieldDisplays.setupChildren(next, next.scale);
    const spacing =
      fieldGeometry.transitDiameter * next.scale +
      Math.trunc((fieldGeometry.transitDiameter * (this.currentField.scale - next.scale)) / 2) -
      4;
    this.roster.update(exactMath.hypot(col, row), this.firstBossBeaten);
    const offset = { x: dir.x * spacing, y: dir.y * spacing };
    const entry = 317 * next.scale; // BF_over_detail_mc markers: ±6340 twips.
    if (this.transit) {
      const player = this.avatarPosition();
      this.returnPickups(this.transit.next);
      this.fieldDisplays.orphan(this.transit.next);
      this.orphaned.push({
        field: this.transit.next,
        screen: {
          x: this.transit.offset.x - player.x,
          y: this.transit.offset.y - player.y,
        },
      });
    }
    this.transit = {
      next,
      visit: new FieldVisit(),
      offset,
      target: { x: offset.x - dir.x * entry, y: offset.y - dir.y * entry },
      direction: dir,
      age: 0,
      stopShoot,
    };
    if (this.journey) {
      // The field being left is the one the player was in: its distance sets the planned length.
      this.transit.plannedSteps = journeySteps(
        exactMath.hypot(this.previousMapPosition.col, this.previousMapPosition.row),
      );
      const start = this.avatarPosition();
      this.transit.start = start;
      // The tank keeps the speed it had along the way (`velocity` already holds the push), so the
      // journey is one movement with the push through the edge, not a stop and a restart.
      const wayX = this.transit.target.x - start.x,
        wayY = this.transit.target.y - start.y,
        wayLength = exactMath.hypot(wayX, wayY);
      const speed = wayLength
        ? (this.player.velocity.x * wayX + this.player.velocity.y * wayY) / wayLength
        : 0;
      this.transit.entrySlope = entrySlope(speed, this.transit.plannedSteps, wayLength);
    }
    const currentRoot = this.fieldDisplays.read(this.currentField).root.pose;
    this.fieldDisplays.attach(next, { x: currentRoot.x + offset.x, y: currentRoot.y + offset.y });
    this.fieldDisplays.attachBottom(next);
    this.effectEngine.createFieldLayers(next);
    this.worldDisplays.construct(next, this.currentField);
    if (holdsNoField(next.enemies) && !this.waveArenaClosed(next))
      this.editSlider.trigger(this.progression.level, this.mapMode);
    else if (this.editSlider.atRest) this.editSlider.hide();
    this.flow.cross();
    // The caller-owned writes and finals run only after the field is attached
    // and the birth gate enabled. Death and Destroy attach the field directly.
    if (!deadhead && finalizeParts) {
      this.transit.stopShoot = true;
      this.stepTimers.cancel(this.player.uid);
      this.stopPrimaryFire();
      this.tacticalHud.clearPassives();
      detachForcefield(this.player);
    }
    this.emit('jump');
    this.revision++;
  }
  /** Puts a cached field's enemies and XP into the field `next` that is met again. */
  private reviveField(next: Field, stored: StoredField) {
    next.enemies = this.cache.restore(stored);
    for (const tank of next.enemies) this.attachActor(tank, next);
    // The XP that lay here comes back at the same places; the cache gives it up (decision 233).
    this.runtimeFor(next).pickups = stored.pickups;
    for (const pickup of stored.pickups) {
      this.pickupDisplays.attach(pickup, next);
      this.pickupDisplays.setup(pickup, pickup.value, next, this.player);
    }
    stored.pickups = [];
    // Cached attachment resets only the offensive primary target.
    for (const enemy of next.enemies)
      if (enemy.dataActive)
        for (const gun of enemy.guns)
          if (Math.floor(gun.part.type / 1000) !== 3 && gun.targeting) {
            gun.targeting.target = this.devInvisible ? null : this.player;
            if (gun.part.type === 4032) gun.turretTarget = this.devInvisible ? null : this.player;
          }
  }
  /**
   * A crossing that is interrupted leaves its destination unvisited: the XP it took out of the
   * cache goes back to that field's entry (decision 233); an unvisited new field has none.
   */
  private returnPickups(field: Field) {
    const runtime = this.runtimeFor(field);
    const stored = this.cache.get(field.col, field.row);
    for (const pickup of runtime.pickups) {
      this.pickupDisplays.remove(pickup, field);
      if (stored && !pickup.dead) stored.pickups.push(pickup);
    }
    runtime.pickups = [];
  }
  private tickTransit() {
    const tr = this.transit;
    if (!tr) throw new CrossingTargetReadError();
    tr.age++;
    // The marker belongs to next.BF_over_detail_mc; the avatar belongs to World.
    // Both Point calls truncate separately, including fractional Main motion.
    const stage = displayMatrixPoint(
      this.worldDisplays.fieldMatrix(tr.next, this.shake.position, 'detail'),
      { x: displayTwips(-317 * tr.direction.x), y: displayTwips(-317 * tr.direction.y) },
    );
    const inverse = inverseDisplayMatrix(this.worldDisplays.worldMatrix(this.shake.position))!;
    const target = displayMatrixPoint(inverse, stage);
    const avatar = this.fieldDisplays.readAvatar().pose;
    const dx = target.x / 20 - avatar.x,
      dy = target.y / 20 - avatar.y;
    // A planned journey (`journey` option): each step covers the share of the remaining way that
    // the path curve asks for, in a straight line to the marker, so it ends on the marker at
    // exactly `plannedSteps`. An ordinary crossing ends when the marker is near.
    const planned = tr.plannedSteps;
    if (planned !== undefined) {
      const slope = tr.entrySlope ?? 0;
      const done = tr.age >= planned;
      const before = journeyProgress((tr.age - 1) / planned, slope);
      const share = done ? 1 : (journeyProgress(tr.age / planned, slope) - before) / (1 - before);
      this.moveTransit(tr, dx * share, dy * share);
    }
    if (planned !== undefined ? tr.age >= planned : dx * dx + dy * dy < 25) {
      const outgoingField = this.currentField;
      this.actorParents.sync(this);
      // The engine is cleared before deactivation/cache writes and layer promotion.
      this.effectEngine.clear();
      this.effectEngine.unregister('top');
      this.effectEngine.unregister('bottom');
      this.player.velocity = { x: 0, y: 0 };
      this.player.push = { x: 0, y: 0 };
      // Deactivation clears only a completed wrapper. An uncleared detached
      // wrapper retains its collections; neither wrapper itself enters the cache.
      // A wave arena left before its last wave fell starts over when met again: its tanks go.
      const leftArena = this.waveArena?.field === outgoingField ? this.waveArena : null;
      const resetArena = leftArena !== null && !leftArena.finished;
      if (resetArena)
        for (const enemy of this.currentField.enemies) {
          this.actorParents.detach(enemy);
          this.actorArtwork.release(enemy);
        }
      // Decision 233: the XP bubbles lying in a field stay there, also in a completed one. Only a
      // wave arena that starts over loses them.
      const keptPickups: Pickup[] = [];
      if (!resetArena) {
        const lying = this.runtimeFor(this.currentField);
        for (const pickup of lying.pickups) {
          this.pickupDisplays.remove(pickup, this.currentField);
          if (!pickup.dead) keptPickups.push(pickup);
        }
        lying.pickups = [];
      }
      if (this.fieldVisit.completed || resetArena) {
        const outgoing = this.runtimeFor(this.currentField);
        for (const bullet of outgoing.bullets) killShot(bullet, 'leave');
        this.replaceBullets(outgoing, []);
        if (resetArena) clearPickups(this, this.currentField);
        outgoing.enemyRemovals = [];
        outgoing.allyRemovals = [];
        // Deactivation clears the effect queue only for a completed wrapper. Engine
        // clearing above is separate and must not erase an uncleared queue.
        outgoing.clearEffectQueue();
        this.currentField.enemies = [];
      }
      for (const kind of ['top', 'bottom'] as const)
        this.effectEngine.detachLayer(this.effectEngine.layer(this.currentField, kind)!);
      this.worldDisplays.detachLayers(this.currentField);
      this.fieldDisplays.detach(this.currentField);
      if (resetArena) {
        this.cache.forget(outgoingField.col, outgoingField.row);
        this.arenaSites.add(`${outgoingField.col},${outgoingField.row}`);
      } else
        // The field's own place, not the last jump's start: a second jump made before this field
        // unloads moves `previousMapPosition` on, but the XP and enemies belong to this field.
        this.cache.store(this.currentField, outgoingField.col, outgoingField.row, keptPickups);
      if (leftArena) this.waveArena = null;
      this.cameFrom = { col: outgoingField.col, row: outgoingField.row };
      this.field = tr.next;
      this.effectEngine.register(this.effectEngine.layer(this.field, 'top')!);
      this.effectEngine.register(this.effectEngine.layer(this.field, 'bottom')!);
      this.worldDisplays.promote(outgoingField);
      this.targetLocks.clear();
      this.fieldVisit = tr.visit;
      this.player.shield = 0;
      this.player.shieldManaged = false;
      // Shield cleanup clears immunity only; clearing the effects engine skips
      // killing the shield, so the old film remains attached until another trigger.
      for (const g of this.player.guns) g.counter = 0;
      this.transit = null;
      this.fieldDisplays.arrive(this.currentField);
      this.projectAvatar(this.currentField);
      this.flow.arrive();
      this.saveDue = true;
      this.stopUnloadedArtwork(outgoingField);
      this.revision++;
    } else if (planned === undefined) {
      const angle = (360 * exactMath.atan2(dy, dx)) / (2 * Math.PI),
        speed = (Math.sqrt(dx * dx + dy * dy) / 10) * 0.9,
        moveX = exactMath.cos((Math.PI * angle) / 180) * speed,
        moveY = exactMath.sin((Math.PI * angle) / 180) * speed;
      this.moveTransit(tr, moveX, moveY);
    }
  }
  /** One step of the avatar towards the next field: the field moves under it by (moveX, moveY). */
  private moveTransit(tr: Transit, moveX: number, moveY: number) {
    this.fieldDisplays.moveCurrent(this.currentField, { x: moveX, y: moveY });
    this.projectAvatar(this.currentField);
    this.onCameraMove(moveX, moveY);
    this.fieldDisplays.moveNext(this.currentField, tr.next, tr.offset, this.stats.frames);
    this.worldDisplays.follow(this.currentField, tr.next);
    this.fieldDisplays.updateMasks(this.currentField, tr.next);
  }
  /** Field unload, on arrival. The outgoing wrapper is gone and superseded wrappers stay
   * painted but never run: playback that nothing can advance into view again stops here.
   */
  private stopUnloadedArtwork(outgoing: Field) {
    const attached = [this.currentField, ...this.orphaned.map(({ field }) => field)];
    for (const field of [outgoing, ...this.orphaned.map(({ field }) => field)])
      this.runtimeFor(field).releaseQueuedEffects();
    this.pickupDisplays.unload(outgoing);
    const kept = new Set<Tank>([this.player, ...this.cache.tanks()]);
    for (const field of attached) {
      for (const tank of this.actorParents.owned(field)) kept.add(tank);
      for (const tank of field.enemies) kept.add(tank);
      for (const tank of this.runtimeFor(field).allies) kept.add(tank);
    }
    this.actorArtwork.releaseAllBut(kept);
  }
  addEffect(pos: Vec, kind: Effect['kind'], radius: number, color: number, duration: number) {
    this.effectEngine.create(
      {
        uid: this.nextId(),
        x: pos.x,
        y: pos.y,
        kind,
        radius,
        color,
        duration,
        age: 0,
      },
      'top',
      this.currentField,
    );
  }
  addCombatEffect(
    pos: Vec,
    kind: CombatEffect,
    options: EffectOptions = {},
    immediate = false,
    queueField = this.field,
    callback?: () => void,
  ) {
    const effect = combatEffect(this.nextId(), kind, options, this.effectEngine.artwork);
    const request = this.effectRequest(effect, pos, callback);
    if (immediate) this.registerEffectRequest(request);
    else this.runtimeFor(queueField).queueEffect(request);
    return effect;
  }
  private effectRequest(
    effect: Effect,
    position: Vec = effect,
    callback?: () => void,
  ): EffectRequest {
    return {
      clip: effect,
      x: position.x,
      y: position.y,
      name: effect.layer ?? 'top',
      randomRotation: effect.randomRotation ?? false,
      callback,
    };
  }
  queueEffect(effect: Effect, field = this.field) {
    this.runtimeFor(field).queueEffect(this.effectRequest(effect));
  }
  private registerEffectRequest(request: EffectRequest) {
    this.effectEngine.createRequest(request, this.currentField, () => this.visualRng.next());
  }
  award(name: string) {
    if (this.arena || this.achievements.has(name)) return;
    this.achievements.add(name);
    this.emit('achievement', name);
    this.onAchievement(name);
  }
}
export function nearestExit(pos: Vec): Vec {
  // Starts with left, then replaces only on a strictly shorter right/top/bottom distance.
  if (Math.abs(pos.x) >= Math.abs(pos.y)) return { x: Math.sign(pos.x) || -1, y: 0 };
  return { x: 0, y: Math.sign(pos.y) || 1 };
}
