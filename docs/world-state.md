# World state

This lists everything a run holds in `World` (`src/game/simulation/world.ts`), and separates plain data from callbacks, timers and class instances. It is an inventory for workstream C (save and resume). It is not a save format, and nothing about saving is decided here. `tests/world-state.test.ts` fails when `World` gains or loses an own field without this list changing.

Checked against the code on 2026-12-02; `growth`, `cameFrom` and `editMenu` added on 2026-12-03 (workstream K). The plan's phase 4 item is "World state inventory"; saving and restoring is workstream C.

## Kinds

| Kind | Meaning |
| --- | --- |
| plain | Plain values a rule reads: numbers, strings, arrays, plain objects, `Map` and `Set` of those. No functions, no class instances. |
| graph | Plain data whose objects point at each other (a field holds tanks, a tank points at tanks and shots). Not a tree. |
| transient | Lives for a frame or for the command channel. Empty or reset between frames. |
| index | A `WeakMap` keyed by object identity. Some hold real rule state. |
| hook | A function the browser or a test can replace, or an object of functions. |
| timer | Holds closures that fire later, counted in steps. |
| instance | A class instance with methods that holds rule state. |
| drawing | Presentation, or owned from outside the run. No rule reads it. |

## World's own fields

`Object.keys(new World(...))` gives 79 fields. None is `#private`. "In the fingerprint?" is checked against `tools/recorded-runs/fingerprint.ts`: yes (read in full), partly (some of it), no.

| Field | Kind | Holds | In the fingerprint? |
| --- | --- | --- | --- |
| `hitSoundTimer` | plain | Frame countdown for the hit sound | no |
| `mapPosition` | plain | Map column and row | no |
| `previousMapPosition` | plain | Map column and row before the last move | no |
| `mapMode` | plain | Minimap mode | yes |
| `progression` | plain | Tank level and the history of designs | partly (level, design ids) |
| `growth` | plain | The player's growth bar, 0 to the level's length (`growthLength`) | yes |
| `cameFrom` | plain | Map column and row of the field the player was in before the current one, or null | yes |
| `offers` | plain | Designs offered by the edit flow | no |
| `suggested` | plain | The four tanks the upgrade screen suggests (`pickSuggested`), drawn when it opens, empty otherwise | no |
| `favoriteTanks` | plain | The profile's favorite tank ids, set by the shell; only the Suggested draw reads them | no |
| `editMenu` | plain | While the edit menu is open and nothing is chosen: the random generator's state and the unlocked parts from before it drew its offers, or null. Back (`cancel-edit`) puts both back; choosing an edit clears it | no |
| `stats` | plain | The run's counters | yes |
| `achievements` | plain | `Set` of earned achievement names | no |
| `bossTriggered` | plain | Boss wave has started | yes |
| `bossDefeated` | plain | First boss is dead | yes |
| `bossesBeaten` | plain | Ids of the bosses beaten in this run | yes |
| `fallenBossId` | plain | Id of the boss removed in the field being completed; `completeField` reads it once and clears it. Saved, so a save between the boss and the field's last enemy keeps the win | yes |
| `secondaryCounter` | plain | Secondary weapon use counter | yes |
| `uid` | plain | Next id for tanks, shots and effects | no (ids are, the counter is not) |
| `pinataCount` | plain | How many piñatas were spawned; their ids start at `PINATA_UID_BASE`, apart from `uid` | no (the counter is not) |
| `backgroundActive` | plain | Last background command | no |
| `localTanks` | plain | Start configuration: the player's saved designs | no |
| `enemySources` | plain | Start configuration: the run's mix (built-in only, mixed, community only) and its community sources, fixed for the run and kept in its save | no |
| `avatarLibrary` | plain | Start configuration: avatar designs; a command can replace it | no |
| `secondaryHelpSeen` | plain | Start configuration: help already seen | yes |
| `arena` | plain | Start configuration: this world is the test arena | no |
| `journey` | plain | Start configuration: the photoreal test's planned transit (docs/photoreal-test-spec.md, section 4); set only by the hidden switch, false in every other world | no |
| `testRun` | plain | Start configuration: a run of the photoreal test; nothing of it is saved (a capture is refused) | no |
| `arenaSites` | plain | `Set` of map keys of wave arenas left unfinished; met again, they start over | no |
| `invulnerable` | plain | Arena only: the player takes no damage | no |
| `enemyFire` | plain | Arena only: whether enemy shots are made; true in every other world | no |
| `devTools` | plain | Preview and development builds only: whether the `dev-*` cheat commands are accepted; set by the shell | no |
| `cheatsUsed` | plain | `Set` of the `dev-*` command types accepted so far, for reports | no |
| `devInvisible` | plain | Cheat: enemies do not target the player | no |
| `devUnlockAll` | plain | Cheat: every tank and part counts as unlocked | no |
| `player` | graph | The player's `Tank` | partly |
| `practiceTarget` | graph | Arena only: the damage target's `Tank` and what it has taken, or null | no |
| `currentField` | graph | The field the player is in | partly |
| `orphaned` | graph | Superseded next fields with their screen offset | no |
| `fields` | graph | `Map` of every visited `Field`, with its enemies | partly |
| `connections` | graph | `Map` of paths between fields | no |
| `transit` | graph | A field crossing in progress, or null | partly (only whether it exists) |
| `collapse` | graph | A collapse in progress, or null | no |
| `saveDue` | drawing | A save moment passed and no save was taken yet; the browser's saving clears it | no |
| `fieldContext` | transient | Field set only while `inField` runs a callback | no |
| `events` | transient | Events for the browser, drained each frame | no |
| `pendingCommands` | transient | Commands applied since the step began | no |
| `lastStepCommands` | transient | The latest frame's commands | no |
| `lastFrameKind` | transient | `step` or `artwork` | no |
| `stepping` | transient | True while a step runs | no |
| `deferredCommands` | transient | Commands issued during a step | no |
| `runtimes` | index | `WeakMap` Field to `FieldRuntime` (shots, pickups, allies, queues) | partly (current field's shots, pickups, allies) |
| `callbackFields` | index | `WeakMap` Tank to the field its removal goes to | no |
| `projectileParents` | index | `WeakMap` Projectile to its `FieldRuntime` | no |
| `onProgression` | hook | Tells the browser the history changed | no |
| `onAchievement` | hook | Tells the browser an achievement was earned | no |
| `onCameraMove` | hook | Tells the browser the camera moved | no |
| `onSecondaryHelp` | hook | Tells the browser to latch the help | no |
| `onUpgradeMenuOpen` | hook | Opens the upgrade menu | no |
| `onWinScreenOpen` | hook | Opens the win screen | no |
| `onBackgroundChange` | hook | Tells the browser the background state | no |
| `hitTest` | hook | Tank hit test (default reads `poses`) | no |
| `displayWidth` | hook | Tank width (default reads `poses`) | no |
| `protectionRadius` | hook | Shield radius (default reads `poses`) | no |
| `projectileWidth` | hook | Shot width from `projectileBounds` | no |
| `hitPart` | hook | Part hit test (default reads `poses`) | no |
| `targetLocks` | hook | Object with `cycle` and `clear` (default does nothing) | no |
| `stepTimers` | timer | Repeating step timers with `tick` closures | no |
| `flow` | instance | `WorldFlow`: the mode state machine | partly (the mode) |
| `shake` | instance | `ScreenShake`: offset the hit tests read | partly (position, remaining) |
| `rng` | instance | The rules' seeded `Random` | yes (its state) |
| `pinataRng` | instance | The piñata spawn's own seeded `Random`, apart from `rng` so no rule sequence moves | yes (its state) |
| `suggestRng` | instance | The upgrade screen's Suggested draws, an own seeded `Random` apart from `rng` so no rule sequence moves | yes (its state) |
| `roster` | instance | `UnitRoster`: enemy tables, stage, traversed count | no |
| `partUnlocks` | instance | `RunPartUnlocks`: parts unlocked in this run | no |
| `cache` | instance | `FieldCache`: stored enemies per field | partly |
| `poseStore` | instance | `PoseStore`: animation poses of tanks | partly (each tank's phase) |
| `actorArtwork` | instance | `ActorArtwork`: tank artwork lifetimes | no |
| `effectEngine` | instance | `RegisteredEffects`: layers, clips, completion callbacks | no |
| `pickupDisplays` | instance | `PickupDisplays`: pickup artwork and clocks | no |
| `waveArena` | instance | `WaveArena`: the wave arena the player is in or on the way to, or null | no |
| `fieldDisplays` | instance | `FieldDisplays`: field and avatar display poses | no |
| `worldDisplays` | instance | `WorldDisplays`: world and layer matrices | no |
| `actorParents` | instance | `ActorParents`: which tank is on which field | no |
| `projectileTimelines` | instance | `ProjectileTimelines`: clips of mines, flak and others | no |
| `fieldVisit` | instance | `FieldVisit`: `starting` and `completed` flags | no |
| `hud` | drawing | `HudState` | no |
| `tacticalHud` | drawing | `TacticalHudState` | no |
| `editSlider` | drawing | `EditSliderState` (`canEdit` reads `enabled`) | no |
| `revision` | drawing | Counter React polls | no |
| `viewZoom` | drawing | Zoom, set by the browser | no |
| `viewArea` | drawing | The visible area in stage pixels (width and height), set by the browser each step; the tactical HUD draws in it | no |
| `mapHovered` | drawing | Pointer is over the map | no |
| `mainEffects` | drawing | `MainEffects`: screen flashes | no |
| `shotCharges` | drawing | `ShotCharges`: the Massive Cannon's charge as the drawing reads it; a save drops it | no |
| `profileClass` | drawing | `ProfileClassAllowance`, owned by `GameShell` | no |
| `visualRng` | drawing | Second seeded `Random` for collapse flash timing and effect rotation | no |
| `fxEnabled` | drawing | The browser turns it on so rules record FX records; off in tests and headless runs | no |
| `fx` | transient | FX records for the renderer, drained each frame | no |
| `fxThisStep` | transient | How many FX records this step recorded; reset each step | no |

Notes on the table:

- `viewZoom` is read by `World` and `whip.ts` to place effects and by the tactical HUD calls. `docs/architecture.md` says zoom is not an input to hit shapes; this inventory did not test that.
- `viewArea` is read only by the tactical HUD calls (`tactical-hud.ts`, the radar's off-screen test and the positions of rings and bars). No rule reads it: the recorded-run fingerprint leaves it out, and `tests/view-geometry.test.ts` pins that the HUD state is the one place under `src/game/simulation` that reaches the view geometry.
- `editSlider`: `canEdit` is a getter used by `src/components`. No file in `src/game/simulation` calls it.
- `profileClass`: `World` only writes it (`recordUpgrade`); `GameShell` creates it and reads it.
- `transit` holds a `FieldVisit` (`visit`), a class instance, so it is a graph with one instance in it. `collapse.effect` is an `Effect`; once playing, its `playback.pose` is an `ArtClip` (see below).

## Getters

Views on the fields above, not state of their own: `mode` (`flow.mode`, also has a setter), `poses` (`poseStore`), `currentWrapper` (always `currentField`), `field` (`fieldContext ?? currentField`; its setter writes `currentField`), `bullets`, `pickups`, `effects`, `allies` (the `FieldRuntime` of `field`; `bullets`, `pickups` and `allies` also have setters), `unlockedParts` (`partUnlocks.parts`), `keptDraws` (`rng.state` and `partUnlocks.parts`, or what `editMenu` holds while the edit menu is open), `mineTimelines` (`projectileTimelines`), `backgroundRunning` (`backgroundActive`), `canEdit`, `growthLength` (the growth bar length of `progression.level`). There is also a private getter `runtime`. Reading `bullets`, `pickups`, `effects` or `allies` makes that field's `FieldRuntime` if it does not exist yet.

While `inField` runs a callback, `field` and the runtime getters answer for `fieldContext`, and `currentWrapper` still answers for `currentField`. During a crossing these are two different fields. Between frames `fieldContext` is not set, so the fingerprint, which reads `world.field`, sees `currentField`.

## Objects the World owns

| Object | Plain data | Links to other objects | Closures or class instances |
| --- | --- | --- | --- |
| `Tank` (`core/types.ts`) | Numbers (incl. `maxLife`, `reward`), flags (incl. `boss`, set at creation), `push` (the part of the velocity that weapon pushes gave), `status`, `movement`, `degradation`, `shieldClips`, `displayChildren`, `design`, `Set` of `hiddenParts` and `removedParts` | Gun `targeting`, `behaviorTarget` and `spikeContacts` point at tanks; `turretTarget`, `beamRef`, `sapperRef`, `mineRefs`, `turretRefs` at shots | None found: a scan of the player, enemies, shots and pickups over 1500 frames found none in a tank, and the type has none. No world reference |
| `GunState` | Counters, angles, cycles, `spawnDesign` | See `Tank` | None |
| `Projectile` | Numbers, flags, `hit` (`Set` of ids), `motion`, `mineState` | `healingHome`, `healingTarget`, `turretHome`, `homing` point at tanks; `anchor` at a `GunState` | `artPose` is an `ArtClip` (class instance) |
| `Pickup` | All of it | None | None |
| `Effect` | Numbers, `layer`, `line`, `blendMode` | None | `playback.pose` and `playback.lineTarget` are `ArtClip` |
| `Field` | `col`, `row`, `scale`, `cleared`, `boss`, `tutorial`, `destroyed` | `enemies` holds tanks | None |
| `FieldRuntime` (in `runtimes`) | `collectTimer`, `shootTimer`, `apocalypse` | `bullets`, `pickups`, `allies`, `enemyRemovals`, `allyRemovals`; `field`; `effectsOwner` (the `RegisteredEffects`) | `effectRequests` hold `EffectRequest`s; each may carry a `callback` |
| `StepTimers` entry | `owner` (a tank uid), `wait`, `interval`, `count`, `index` | None | `tick` (closure) |
| `PoseStore` poses | Frame numbers | Keyed by tank | `ArtClip` instances. Each `ArtClip` holds a `random` function and a `ClipTimeline` |

`Transit` (`world.ts`) holds `next` (a `Field`), `visit` (a `FieldVisit`), `offset`, `target`, `direction`, `age`, `stopShoot`. `StoredField` (`field-cache.ts`) holds `scale`, `destroyed` and enemies as `{ tank, x, y, rotation }`.

Two links go from a helper back to the `World`: `ActorParents.sync` stores the `World` (`world`) and the player (`avatar`), and the step timer closure and the effect callbacks below close over `this`.

## Callbacks and timers attached to the data

| Where | What it is | Closes over | Created by |
| --- | --- | --- | --- |
| `World.on*` (seven fields) | Notifications to the browser; they also write the profile and open the menu and win screen | Whatever `GameShell` and `GameViewport` give them | The browser, after construction. Default is a no-op |
| `hitTest`, `displayWidth`, `protectionRadius`, `hitPart`, `projectileWidth` | Arrow function fields | The `World` (`this.poses`, `projectileBounds`) | `World` field initializers. Tests reassign them |
| `targetLocks` | `disabledTargetLocks` (frozen, `cycle` and `clear` do nothing) | Nothing | `core/target-lock.ts`; a future parts pack would replace it |
| `StepTimers` entry `tick` | Rocket volley | The `owner` `Tank`, the `GunState`, the `World` | `World.startRocketTimer`, called from `weapons.ts` |
| `EffectRequest.callback`, a shield end or volley | Ends a shield or fires the volley after the carrier plays | The `PendingEffect` (owner, gun) and the `World` | `World.carrierRequest`, from `scheduleShield` and `scheduleShot` |
| `EffectRequest.callback`, collapse | Calls `finishCollapse` when the collapse effect completes | The `World` | `World.beginCollapse`, through `addCombatEffect` |
| `RegisteredEffects` completions | Each queued request's callback waits here once the request is registered | As above | `RegisteredEffects.create` |
| `PendingEffect.frame` (accessor) | The carrier's clock: a getter and setter put on the carrier object. `RegisteredEffects.poll` reads it to decide when the callback above fires | The effect engine (its `cohort`) and two local counters | `RegisteredEffects.constructCarrier` |
| `Effect.frame` and `playback.currentFrame` (getters) | The artwork clock of a playing effect. `RegisteredEffects.poll` reads `currentFrame` to decide when a completion fires | The effect's clock record and its `ArtClip` | `EffectPlayback.construct` |
| `FieldDisplays` transform write function | Each display transform gets a function that counts a revision and calls `onWrite` | The `FieldDisplays` | `FieldDisplays`, when it builds a transform (`RetainedTransform`) |
| `FieldDisplays.onCollapseSiblingScale`, `onCollapseHighlightAlpha` | Forward collapse display changes to `WorldDisplays` | The `World`'s `worldDisplays` | The `World` constructor |
| `FieldDisplays` `underAvatarSizeResolver` | Function that gives the size under the avatar | Nothing in `World` | A constructor argument, default `resolveUnderAvatarSize` |
| `ActorParents.hasParent`, `onStage`, `inField` | Arrow function fields | The helper's own maps and its `world` | `ActorParents` |
| `ProjectileTimelines` `random` | `() => this.rng.next()` | The `World`'s `rng`, so its clips draw from the rules' generator | The `World` field initializer |
| `ArtClip` and `ClipTimeline` `random` | Function that gives random numbers | The generator it was given | `ProjectileTimelines` (the rules' `rng`), `PickupDisplays` (`Math.random`), `PoseStore` (a `Random` seeded per clip from the tank's identity), `EffectPlayback` (a function that throws: effect clips must draw no entropy) |
| `createRequest` random argument | `() => this.visualRng.next()` | `visualRng` | `World.registerEffectRequest`; used at once for a random rotation, not kept |

## For workstream C to decide

Open questions this inventory raises. None is answered here.

The plan already decides that a checkpoint does not hold shots in flight or running effects (`docs/v2-plan.md`, workstream C). The questions below are about what is left.

- A running step timer or a pending effect callback (shield end, volley, collapse) still owes the game a consequence. What happens to that consequence at a save?
- How are the links between tanks and guns written, given `graph` fields and the `uid`s that exist?
- `runtimes` also holds state that is neither a shot nor an effect: pickups, allies, removal queues, `collectTimer`, `shootTimer`, `apocalypse`. Which of it does a checkpoint need, and how is it rebuilt, given a `WeakMap` cannot be listed?
- Are display transforms (`fieldDisplays`, `worldDisplays`, `actorParents`) and animation poses (`poseStore`, `ArtClip`) saved, or rebuilt from rule state? Rules read some of them (the transit target, `bulletGlobal`, `ActorParents.onStage`, the field root pose).
- Which fields belong to the profile and not to the run (`achievements`, `secondaryHelpSeen`, `localTanks`, `avatarLibrary`, `profileClass`)?
- Which run state is outside the fingerprint, and does a restored run then need a wider fingerprint to prove it matches (the `no` and `partly` rows above)?
- The step timer closure holds the `World` and a `GunState`, and the callbacks close over `this`. Is a restored closure rebuilt from data (which data), or is the timer dropped?
- `ProjectileTimelines` and `ArtClip` hold `random` functions. Which generator does a restored clip draw from?

## Found, not changed

- **Five shape queries, not four.** `docs/architecture.md` and `tests/layer-imports.test.ts` name four (`hitTest`, `hitPart`, `protectionRadius`, `displayWidth`). `projectileWidth` is a fifth assignable function field. Rules call it (`projectile-contact.ts`, `bubble-buster.ts`, `spinner.ts`); only tests assign it (`tests/projectile-order.test.ts`, `projectile-boundary.test.ts`, `spinner.test.ts`). The layer-imports guard does not cover it.
- **Pickup artwork uses `Math.random`.** `World` builds `new PickupDisplays()` with no argument, and the constructor default is `Math.random` (`pickup-display.ts`). Its comment calls this host artwork entropy that never touches gameplay RNG. It is not seeded, so pickup clips are not repeatable from a seed. The only reader of a pickup pose found in `src/game/simulation` is `field-population.ts`; whether a rule depends on a pickup clip's frame was not traced.
- **Unseeded `World`.** `new World(localTanks, history)` without a seed gives `Random` a `Math.random` start (`core/math.ts`). `visualRng` is derived from `rng`, so both are then unrepeatable. Recorded runs always pass a seed.
- **`MainEffects` lives in `simulation/`** but is drawing only (its own header says so). `World` ticks it in `runStep` unless `hosted`, and rules call `flash()` (`weapons.ts`, the shield and volley callback).
- **`profileClass` is a `World` field the run does not own.** `World` writes it on upgrade; `GameShell` creates it and reads it.
- **The step timers' `tick` and the effect callbacks hold the `World`.** The state of a run therefore reaches the whole `World` through closures that sit inside rule state.
