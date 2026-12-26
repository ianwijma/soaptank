import type { RetainedEffectPlayback } from '../simulation/effect-playback';
import type { ArtClip } from './art/art-clip';
import type { EnemySources } from './enemy-sources';
import type { PublishedLink } from './published';
import type { Subscription } from './subscriptions';

export interface Vec {
  x: number;
  y: number;
}
/** Direct tank children; attached status marks form one contiguous group. */
export type TankChild =
  | `part:${string}`
  | `shield-hit:${string}`
  | `shield-film:${string}`
  | 'forcefield'
  | 'shield-hit'
  | 'shield-film'
  | 'infection'
  | 'status';
export interface ShieldClip {
  key: `shield-hit:${string}` | `shield-film:${string}`;
  kind: 'hit' | 'film';
  style: 'mounted' | 'turret';
  diameter: number;
  age: number;
  angle: number;
}
export interface Rect extends Vec {
  width: number;
  height: number;
  /** An authored display list with no geometry cannot contact another clip. */
  empty?: boolean;
}
export type MineReference = Projectile | null | { mc: Projectile | null; x: number; y: number };
export interface TankPart extends Vec {
  key: string;
  type: number;
  twin: string;
  rotation: number;
  scale: number;
  /**
   * The part's hit circle at scale 1: what collision, the body's extent and the editor's limits
   * read. It is the art's radius, or the art's radius times `hit`.
   */
  radius: number;
  /**
   * The hit size as a ratio of the art's radius, more than 1 and at most 5 (100 to 500 %). Absent
   * means 100 %: the hit circle is the art's. It is what the tank code holds; `radius` follows it
   * (`hitRadius`), and a radius without a hit size is not stored in the code.
   */
  hit?: number;
}
/**
 * The mark of an own tank kept from a removed workshop tank (decisions 199, 208 and 210): the
 * maker's name, shown as plain text where the tank's author is shown, and the identity of the build
 * it was kept with (`partsIdentity`), which Publish waits to see changed.
 */
export interface KeptMark {
  maker: string;
  build: string;
}

/**
 * The mark of a remix (decisions 69 to 85): the direct parent a tank was remixed from. A built-in
 * is named by its id alone (its name comes from the catalog); a Workshop tank by its id, the exact
 * version remixed and its name at that time (names never change, decision 109). Same shape as the
 * server's `RemixMark` (`server/src/library.ts`).
 */
export type RemixMark =
  { kind: 'builtin'; id: string } | { kind: 'workshop'; id: string; version: number; name: string };

export interface TankDesign {
  /** Encoded identity, retained for wave-roster lookups. */
  sourceCode?: string;
  /** Absent for a tank that is no remix. The player cannot remove it (decision 84). */
  remixOf?: RemixMark;
  /**
   * Set on an own tank that was a subscribed workshop tank until the workshop removed it. The
   * author of such a tank is its maker (decision 208), never the player; it follows the account.
   */
  keptFrom?: KeptMark;
  id: string;
  name: string;
  author: string;
  avatar: boolean;
  classId: number;
  life: number;
  reward: number;
  speed: number;
  difficulty: number;
  parts: TankPart[];
}
export interface PartDefinition {
  id: number;
  name: string;
  shortName: string;
  pluralName: string;
  symbol: number;
  gp: number;
  bp: number;
  classCost: number;
  lower: boolean;
  tier: number;
  damageText: string;
  summary: string;
  flavor: string;
}
export type Status = 'stun' | 'jam' | 'sticky' | 'ink' | 'weaken' | 'infect';
export type DecoratedStatus = 'stun' | 'jam' | 'sticky' | 'weaken';
export interface StatusDecoration {
  kind: DecoratedStatus;
  age: number;
  artAge: number;
  duration: number;
  marks: (Vec & { angle: number; frame: number })[];
}
/** How far a charging shot is, for the drawing only (`simulation/shot-charges.ts`). */
export interface ShotCharge {
  /** The pending shot's clock, 0 up to `total`, where it leaves. */
  frame: number;
  total: number;
  /** Steps the charge has run: the clock of its movement. */
  steps: number;
  /** Steps since the shot left; -1 before. */
  shot: number;
}
export interface GunState {
  charge?: ShotCharge;
  part: TankPart;
  counter: number;
  angle: number;
  aim?: { avatar: boolean; rotates: boolean };
  spikeContacts?: { target: Tank; remaining: number }[];
  burst: number;
  burstTimer: number;
  autoTargetId?: number | null;
  rotatingCycle?: { remaining: number; active: boolean };
  suppressionCycle?: { delay: number; spacing: number };
  /** The turret target can retain a turret, or the avatar assigned by cached attachment. */
  turretTarget?: Projectile | Tank | null;
  turretRefs?: Projectile[];
  spawnDesign?: TankDesign;
  patientId?: number;
  phasing?: { counter: number };
  behaviorTarget?: BehaviorTargetState;
  /** Each offensive mount owns the weapon target reference and sampled master. */
  targeting?: BehaviorTargetState;
  wallFlower?: WallFlowerState;
  beamId?: number;
  /** A healer behavior retains its beam_mc directly, independently of a wrapper's array. */
  beamRef?: Projectile;
  /** Every beam of a damage-beam mount (the Prism Beam keeps three; `beamRef` is the first). */
  beamRefs?: Projectile[];
  /** The sapper keeps its shot even when the parented projectile outlives a cached wrapper. */
  sapperRef?: Projectile;
  shieldDiameter?: number;
  shieldFilm?: ShieldClip;
  shieldGeneration?: number;
  mineRefs?: MineReference[];
  /** Latest non-overlapping mounted clip play episode, in stage-art ages. */
  mountedPlay?: { child: string; age: number; frames: number; artworkFrame?: number };
}
export interface BehaviorTargetState {
  master: Tank['side'] | null;
  target: Tank | null;
  allies: number;
}
export interface WallFlowerState {
  age: number;
  frequency: number;
  amplitude: number;
  point?: Vec;
  radius?: number;
  direction?: number;
}
export interface ActorMovementState {
  frames: number;
  rate: number;
  hold: number;
  safety: boolean;
  lastAngle: number;
  swarmPoint: Vec | null;
  wallFlower: boolean;
  skittish: boolean;
  stationary: boolean;
}
export interface Tank extends Vec {
  /** The tank code is cached at birth, independently of mutable live data. */
  rosterIdentity: string;
  uid: number;
  design: TankDesign;
  /** NPC deactivation clears the data before the retained display clip detaches. */
  dataActive: boolean;
  side: 'player' | 'enemy' | 'ally';
  rotation: number;
  life: number;
  maxLife: number;
  /**
   * Bubbles dropped when it is destroyed. An enemy's comes from its build (`playStats`); the
   * player's and an ally's from the design. A field collapse divides it by 3.
   */
  reward: number;
  /**
   * Set at creation, for the one tank the game's own boss encounter spawns (a design from the
   * built-in `BOSSES` table, via `rollBossWave`). It keeps its hand-set stored stats and the
   * boss movement and status rules. Never derived from a design's id, name or parts; the field
   * cache keeps the tank itself, so the flag survives a revisit.
   */
  boss: boolean;
  /**
   * Set at creation, for the piñata the wave spawn adds (the `PINATA` design). It has hand-set
   * stats, moves like other enemies, is not counted as a field enemy for clearing and drops a burst
   * of small bubbles. The renderer reads it for the shimmer.
   */
  pinata?: boolean;
  /**
   * Decision 186: set on an enemy spawned by another enemy's ally bay (3007, 3016, 3019) to that
   * enemy's uid. It is worth no reward and is removed when its owner dies.
   */
  bayOwner?: number;
  /** The Hive Mother only: how many escort rings it has called (at most two). */
  escortRings?: number;
  radius: number;
  velocity: Vec;
  /** The part of `velocity` that weapon pushes gave. Only the player's movement reads it. */
  push: Vec;
  guns: GunState[];
  status: Record<Status, number>;
  statusDecoration?: StatusDecoration;
  infectCounter: number;
  infectStartedAt: number;
  infectionAngle: number;
  stunned: boolean;
  shield: number;
  shieldAge: number;
  shieldDiameter?: number;
  shieldHitDiameter?: number;
  shieldManaged?: boolean;
  shieldHitAge: number;
  shieldHitAngle: number;
  /** Gun shield instances are independent; the shield-hit pointer points to the newest hit. */
  shieldClips: ShieldClip[];
  shieldHitClip?: ShieldClip;
  teleportReady: boolean;
  hurtCounter: number;
  forcefield: number;
  forcefieldReady: boolean;
  forcefieldCounter: number;
  forcefieldFrame: number;
  forcefieldAngle: number;
  /** Forcefield wrapper identity and its independent stage-clock origin. */
  forcefieldAttached: boolean;
  forcefieldGeneration: number;
  forcefieldStartedAt: number;
  /** Direct-child order; browser objects remain renderer-owned. */
  displayChildren: TankChild[];
  age: number;
  /** Retained artwork lifetime ticks, independent of parentage and gameplay Run. */
  artAge: number;
  movement: ActorMovementState;
  /** Existing procedural artwork offset, independent of simulation behavior clocks. */
  phase: number;
  alpha: number;
  hiddenParts: Set<string>;
  removedParts: Set<string>;
  degradation: { debt: number; total: number; minimum: number };
  dead: boolean;
}
export type ProjectileKind =
  | 'shell'
  | 'seeker'
  | 'pierce'
  | 'ricochet'
  | 'leech'
  | 'grow'
  | 'push'
  | 'rocket'
  | 'mine'
  | 'seekerMine'
  | 'spin'
  | 'infect'
  | 'star'
  | 'cluster'
  | 'singularity'
  | 'apocalypse'
  | 'beam'
  | 'healBeam'
  | 'whip'
  | 'buster'
  | 'flak'
  | 'sapper'
  | 'orbital'
  | 'turret'
  | 'builder';
export interface Projectile extends Vec {
  /** The healer beam retains its home tank even after its owner deactivates. */
  healingHome?: Tank;
  /** The healer beam retains its target independently of a mutable live roster. */
  healingTarget?: Tank;
  uid: number;
  owner: number;
  enemy: boolean;
  /** Render-only: why this shot ended. Never read by rules and not part of the fingerprint. */
  endCause?: FxEndCause;
  kind: ProjectileKind;
  angle: number;
  heading: number;
  speed: number;
  damage: number;
  radius: number;
  age: number;
  life: number;
  status?: Status;
  explode: number;
  targetId: number | null;
  hit: Set<number>;
  /** Wall-miss exemption, independent of remembered contact IDs. */
  missExempt?: boolean;
  /** The flak's air burst has gone off (timed or at a shield circle); it bursts once. */
  burstFired?: boolean;
  /** Where the shot stood at its last shield check: the real start of the frame's movement. */
  shieldFrom?: Vec;
  dead: boolean;
  anchor?: GunState;
  symbol: number;
  artScale?: number;
  partType?: number;
  artFrame?: number;
  /** Pure retained display-list pose, shared by stage playback, painting and contact. */
  artPose?: ArtClip;
  artAlpha?: number;
  wobbleFrequency?: number;
  wobbleAmplitude?: number;
  orbit: number;
  health?: number;
  build?: number;
  origin?: Vec;
  splashDamage?: number;
  bounces?: number;
  /** Wall bounces a non-ricochet shot may make (the Rail Driver slug); a ricochet shot has its own limit. */
  maxBounces?: number;
  returning?: boolean;
  scatter?: number;
  detonating?: number;
  beamLength?: number;
  contactFrames?: number;
  stopped?: boolean;
  motion?: Vec;
  /** An enemy turret retains its home tank independently of the current wrapper's arrays. */
  turretHome?: Tank;
  /** Retained target and avatar; target subclasses own their separate home/close rules. */
  homing?: { home?: Tank; target?: Tank; avatar: Tank; close: boolean };
  trailCounter?: number;
  trailPoint?: Vec;
  deflected?: Vec;
  removeAfterFrame?: boolean;
  /** The movement gate is independent of the queued-removal vector. */
  movementEnabled?: boolean;
  mineState?: { armed: boolean; movement: Vec };
  wipe?: boolean;
  readyForDelete?: boolean;
}
export interface Pickup extends Vec {
  uid: number;
  rotation: number;
  scattering: boolean;
  collected: boolean;
  value: number;
  vx: number;
  vy: number;
  forced: boolean;
  dead: boolean;
}
export interface Effect extends Vec {
  uid: number;
  kind: 'pop' | 'burst' | 'shield' | 'warp' | 'hit' | 'smoke' | 'clip';
  age: number;
  duration: number;
  radius: number;
  color: number;
  symbol?: number;
  layer?: 'top' | 'bottom' | 'screen';
  rotation?: number;
  scale?: number;
  randomRotation?: boolean;
  line?: Vec;
  /** Retained currentFrame for clip effects; an explicit override for procedural effects. */
  readonly frame?: number;
  readonly playback?: RetainedEffectPlayback;
  blendMode?: 'layer';
}
export interface Field {
  col: number;
  row: number;
  scale: number;
  enemies: Tank[];
  cleared: boolean;
  boss: boolean;
  tutorial: number;
  destroyed?: boolean;
}
export type WorldMode =
  'playing' | 'paused' | 'secondary-help' | 'upgrade' | 'transit' | 'won' | 'collapse' | 'stopped';
/** Where the player steers in one step. */
export interface Movement {
  /** Length at most 1; x to the right, y down. The rules read only its way, not its length. */
  move: Vec;
  /**
   * Axes whose two opposite directions are held at once. They cancel in `move` (0 on that axis),
   * but the axis keeps its velocity instead of coasting down.
   */
  held: { x: boolean; y: boolean };
}
export interface InputFrame extends Movement {
  fire: boolean;
  secondary: boolean;
  aim: Vec;
  /**
   * Where a teleport goes, in the simulation box like `aim`, when that is not the aim point: how far
   * an aim stick is pushed sets the teleport's distance. Absent otherwise.
   */
  teleport?: Vec;
}
export interface Stats {
  damageDone: number;
  enemyShots: number;
  friendlyMissed: number;
  enemyMissed: number;
  kills: number;
  deadheads: number;
  fighters: number;
  sumo: number;
  collected: number;
  completed: number;
  visited: number;
  shots: number;
  frames: number;
}
export interface Progression {
  level: number;
  history: TankDesign[];
}
/** The two looks of the game, both kept (decision 147). The new look is the default (decision 153). */
export type Look = 'classic' | 'new';
export interface Settings {
  /** The chosen draw size (`core/draw-size.ts`), or null: not chosen, the device's default. */
  drawSize: number | null;
  /** Volume of the sound effects and of the music, 0 (off) to 1 (the sound as it is made). */
  soundVolume: number;
  musicVolume: number;
  shake: boolean;
  efficient: boolean;
  /** Render-only: the renderer reads it, the simulation never does. The default is the new look. */
  look: Look;
  /**
   * Reduced motion (decision 150): null follows the device (`prefers-reduced-motion`), true or false is
   * the player's own choice. Render-only, persisted like the look.
   */
  reducedMotion: boolean | null;
  /** The touch sticks swapped: the right half of the screen moves, the left one aims. */
  swapSticks: boolean;
  /** Aim assist for touch and gamepad aim. It never touches the mouse's. */
  aimAssist: boolean;
  /**
   * Bindings, each a `KeyboardEvent.code` or a mouse button (`Mouse0`...): up, down, left, right,
   * pause, target lock, primary fire, secondary fire and map.
   */
  h1: string;
  h2: string;
  h3: string;
  h4: string;
  h5: string;
  h6: string;
  h7: string;
  h8: string;
  h9: string;
  /**
   * The gamepad buttons of the same actions (`g1` is the pad's button for what `h1` is the key
   * for), each `Pad0`..`Pad16` or empty. The sticks move and aim whatever is bound here.
   */
  g1: string;
  g2: string;
  g3: string;
  g4: string;
  g5: string;
  g6: string;
  g7: string;
  g8: string;
  g9: string;
}
export interface Profile {
  version: number;
  /**
   * Identity of this profile, 1 to 64 characters; the empty string means "none yet". Pure code never
   * makes one: the profile service assigns a fresh id when it first loads or creates the record.
   */
  id: string;
  /** A label, 1 to 40 characters. Not unique. */
  name: string;
  /** Milliseconds since the epoch when the profile was last selected for play, or null. */
  lastPlayed: number | null;
  /**
   * The highest level the profile ever reached, an integer from 0 to `MAX_LEVEL`. It only goes up:
   * a fresh run replaces `progression`, but never lowers this.
   */
  highestLevel: number;
  secondaryHelpSeen: boolean;
  tankViewerHelpSeen: boolean;
  creatorHelpSeen: boolean;
  /**
   * The player dismissed the pointer to actions with no key. Holds only while an action has none,
   * and an imported file never brings it along.
   */
  unsetKeysNoticeDismissed: boolean;
  progression: TankDesign[];
  tanks: TankDesign[];
  /** The enemy sources of the last run started, which the next one begins with. */
  enemySources: EnemySources;
  settings: Settings;
  achievements: string[];
  /**
   * The ids of the tanks this profile marked as favorites (built-in and own tanks alike), in the
   * order they were marked. Kept per profile slot. The upgrade screen suggests them first. An id
   * whose tank is gone stays here and is simply not suggested.
   */
  favoriteTanks: string[];
  /**
   * The workshop tanks this profile subscribed to: read-only library entries, each at one fixed
   * version that never moves by itself (`core/subscriptions.ts`). Kept per profile slot.
   */
  subscriptions: Subscription[];
  /**
   * When each library entry was last changed or added (milliseconds), for the order of My tanks
   * (`core/library-order.ts`): the key of an own tank or of a subscription gives the time.
   */
  libraryChanged: Record<string, number>;
  /**
   * The own tanks the player published, with the newest version of each (`core/published.ts`). A
   * record from before the field has none: it needs no upgrade step, like a field that only ever
   * starts empty.
   */
  published: PublishedLink[];
  nextTankId: number;
}
export interface WorldEvent {
  type:
    | 'shoot'
    | 'hit'
    | 'hurt'
    | 'pop'
    | 'collect'
    | 'death'
    | 'upgrade'
    | 'jump'
    | 'win'
    | 'achievement';
  value?: string;
}
/** What an FX record says happened: render-only, never read by a rule (decision 149). */
export type FxKind = 'hit' | 'degrade' | 'remove' | 'pop' | 'burst' | 'beam' | 'shield-hit';
/** Why a heavy shot ended (decision 167): render-only, picks the burst that is drawn. */
export type FxEndCause = 'hit' | 'neutralised' | 'leave';
/**
 * One render-only hit record the sim pushes for the renderer to draw from. x and y are in field
 * coordinates; `field` is the field's `col,row` key; `part` is the stable part key or null; angle
 * and size are 0 when not meaningful.
 */
export interface FxRecord {
  kind: FxKind;
  x: number;
  y: number;
  field: string;
  tankId: number;
  part: string | null;
  angle: number;
  size: number;
  /** Set only on `burst` records: why the heavy shot ended. */
  cause?: FxEndCause;
  /** Set only on `shield-hit` records: the sim frame (`stats.frames`) the shot touched the shield. */
  frame?: number;
}
export type CollisionTest = (tank: Tank, x: number, y: number) => boolean;
