import { showLowerEffectPaint } from './lower-effect-paint';
import { showUnderAvatarPaint } from './under-avatar-paint';
import { showEffectOwnershipProof } from './effect-ownership';
import { setFieldFixtureLayout } from './field-layout';
import { showActorRenderOwnership } from './actor-render-ownership';
import { showActorArtwork } from './actor-artwork';
import { importActorFixtures } from './actor-attachments';
import { showNpcDeactivation } from './npc-deactivation';
import { showAudioWindows } from './audio-windows';
import { showHomingProjectiles } from './homing-projectiles';
import { showOrbitalWidth } from './orbital-width';
import { showAimContracts } from './aim-contracts';
import { showWeaponTargets } from './weapon-targets';
import { showHealerTargets } from './healer-targets';
import { showHealerLifecycle } from './healer-lifecycle';
import { showBeamContracts } from './beam-contracts';
import { showActorBehaviors } from './actor-behaviors';
import { showPhasing } from './phasing';
import { showUnlockRetention } from './unlock-retention';
import { showViewerFlow } from './viewer-flow';
import { showViewerSortStatistics } from './viewer-sort-statistics';
import { showViewerArtComponents } from './viewer-art-components';
import { showViewerTankArtwork } from './viewer-tank-artwork';
import { showSvgMasks } from './svg-masks';
import { showCreatorStatistics } from './creator-stats';
import { showCreatorPaletteRows } from './creator-palette';
import { showCreatorText } from './creator-text';
import { showCreatorSaveDialog } from './creator-save-dialog';
import { showCreatorDetailsArt } from './creator-details-art';
import { showCreatorSelectionInfo } from './creator-selection-info';
import { showCreatorControls } from './creator-controls';
import { showMainMenuFlow } from './main-menu';
import { showHotkeyInput } from './hotkey-input';
import { FieldVisit } from '../../src/game/core/field-visit';
import { AssetPack } from '../../src/game/assets/asset-pack';
import { DEFAULT_SETTINGS } from '../../src/game/core/constants';
import { STARTER } from '../../src/game/data/catalog';
import type { TankDesign } from '../../src/game/core/types';
import { World, emptyInput } from '../../src/game/simulation/world';
import { createTank } from '../../src/game/simulation/tank';
import { GameRenderer } from '../../src/game/render/pixi-renderer';
import { showTacticalHudProof } from './tactical-hud';
import { runPlaythrough } from '../playthrough/browser';
import { replayStoredRun } from './recorded-run';
import { statReport } from './server-stats';
import { showPauseFlow } from './pause-flow';
import { showHudLayoutFixture } from './hud-layout';
import { showWinScreen } from './screens';
import { showDegradationProof } from './degradation';
import { showCrossingProof, showNestedCrossingProof } from './crossing';
import { showPickupProof } from './pickups';
import { showPickupOwnership } from './pickup-ownership';
import { showPlayerClocks } from './player-clocks';
import { showCombatEffectsProof } from './combat-effects';
import { showProjectileOrderProof } from './projectile-order';
import { showSeekerMineProof } from './seeker-mines';
import { showSpecialProjectilesProof } from './special-projectiles';
import { showProjectileClocksProof } from './projectile-clocks';
import { showArtworkProof } from './artwork';
import { showBubbleBusterProof } from './bubble-buster';
import { showTankArtProof } from './tank-art';
import { showScreenEffectsProof } from './screen-effects';
import { showMainEffects } from './main-effects';
import { showCollapseProof } from './collapse';
import { showGlowProof } from './glows';
import { showFieldDiscProof } from './field-disc';
import { showPartsProof } from './parts';
import { showMountedArt } from './mounted-art';
import { showTurretProtection } from './turret-protection';
import { showShieldOwnership } from './shield-ownership';
import { showForcefieldOrder } from './forcefield-order';
import { showShapeContact } from './shape-contact';
import { showForcefieldLifecycle } from './forcefield-lifecycle';
import { showPartMotion } from './part-motion';

const fixture = document.querySelector<HTMLSelectElement>('#fixture')!;
const stage = document.querySelector<HTMLDivElement>('#stage')!;
const status = document.querySelector<HTMLOutputElement>('#status')!;
let pack: AssetPack | undefined, renderer: GameRenderer | undefined, world: World | undefined;
let unmountScreen: (() => void) | undefined;

const body = { ...STARTER.parts[0], type: 1003, scale: 1, radius: 22.5, x: 0, y: 0 };
function design(id: string, weapon?: number): TankDesign {
  return {
    ...STARTER,
    id,
    name: id,
    avatar: false,
    speed: 0,
    life: 100,
    parts: [body, ...(weapon ? [{ ...STARTER.parts[1], type: weapon, x: 0, y: 0, scale: 1 }] : [])],
  };
}
function simulate(count: number) {
  if (!world || !renderer) return;
  const input = emptyInput();
  for (let i = 0; i < count; i++) world.step(input);
  renderer.draw(world, DEFAULT_SETTINGS);
  const beams = world.bullets.filter((b) => b.kind === 'beam' || b.kind === 'healBeam');
  const turrets = world.bullets.filter((b) => b.kind === 'turret');
  status.textContent = `Ready · frame ${world.stats.frames} · ${beams.length} beam(s) · ${turrets.length} turret(s) · builds ${turrets.map((b) => b.build).join(',')} · patients ${world.field.enemies.map((t) => Math.floor(t.life)).join(',')}`;
}
let resetSerial = 0;
async function reset() {
  resetSerial++;
  if (!pack) return;
  renderer?.destroy();
  unmountScreen?.();
  unmountScreen = undefined;
  renderer = undefined;
  world = undefined;
  stage.replaceChildren();
  stage.style.height = '';
  if (fixture.value === 'homing-projectiles') {
    status.dataset.homingProjectiles = JSON.stringify(await showHomingProjectiles(pack, stage));
    status.textContent = 'Ready · homing projectile states';
    return;
  }
  if (fixture.value === 'orbital-width') {
    status.dataset.orbitalWidth = JSON.stringify(await showOrbitalWidth(pack, stage));
    status.textContent = 'Ready · live orbital width and retained status pose';
    return;
  }
  if (fixture.value === 'aim-contracts') {
    status.dataset.aimContracts = JSON.stringify(await showAimContracts(pack, stage));
    status.textContent = 'Ready · aim flags and Spike contact';
    return;
  }
  if (fixture.value === 'weapon-targets') {
    status.dataset.weaponTargets = JSON.stringify(await showWeaponTargets(pack, stage));
    status.textContent = 'Ready · mounted target ownership and ordered aim';
    return;
  }
  if (fixture.value === 'audio-windows') {
    status.dataset.audioWindows = JSON.stringify(await showAudioWindows(stage));
    status.textContent = 'Ready · decoded sound windows';
    return;
  }
  if (fixture.value === 'lower-effect-paint') {
    status.dataset.lowerEffectPaint = JSON.stringify(await showLowerEffectPaint(pack, stage));
    status.textContent = 'Ready';
    return;
  }
  if (fixture.value === 'under-avatar-paint') {
    status.dataset.underAvatarPaint = JSON.stringify(await showUnderAvatarPaint(pack, stage));
    status.textContent = 'Ready · under-avatar paint controls';
    return;
  }
  if (fixture.value === 'actor-render-ownership') {
    status.dataset.actorRenderOwnership = JSON.stringify(
      await showActorRenderOwnership(pack, stage),
    );
    status.textContent = 'Ready · actual actor display ownership';
    return;
  }
  if (fixture.value === 'npc-deactivation') {
    status.dataset.npcDeactivation = JSON.stringify(await showNpcDeactivation(pack, stage));
    status.textContent = 'Ready · NPC final callbacks and boundary sounds';
    return;
  }
  if (fixture.value === 'healer-lifecycle') {
    status.dataset.healerLifecycle = JSON.stringify(await showHealerLifecycle(pack, stage));
    status.textContent = 'Ready · Healer data and beam lifetimes';
    return;
  }
  if (fixture.value === 'beam-contracts') {
    status.dataset.beamContracts = JSON.stringify(await showBeamContracts(pack, stage));
    status.textContent = 'Ready · Raw beam candidates and contact phases';
    return;
  }
  if (fixture.value === 'healer-targets') {
    status.dataset.healerTargets = JSON.stringify(await showHealerTargets(pack, stage));
    status.textContent = 'Ready · Healer targets and stage continuation';
    return;
  }
  if (fixture.value === 'actor-behaviors') {
    status.dataset.actorBehaviors = JSON.stringify(await showActorBehaviors(pack, stage));
    status.textContent = 'Ready · live movement, ordered behaviors and production paint';
    return;
  }
  if (fixture.value === 'phasing-clock') {
    status.dataset.phasing = JSON.stringify(await showPhasing(pack, stage));
    status.textContent = 'Ready · private Phasing clock and production paint';
    return;
  }
  if (fixture.value === 'hotkey-input') {
    unmountScreen = showHotkeyInput(stage);
    status.textContent = 'Ready · production keyboard input and profile validation';
    return;
  }
  if (fixture.value === 'creator-stats') {
    unmountScreen = showCreatorStatistics(stage);
    status.textContent = 'Ready · isolated creator statistics';
    return;
  }
  if (fixture.value === 'creator-palette-rows') {
    unmountScreen = showCreatorPaletteRows(stage);
    status.textContent = 'Ready · isolated locked creator palette';
    return;
  }
  if (fixture.value === 'creator-save-dialog') {
    unmountScreen = showCreatorSaveDialog(stage);
    status.textContent = 'Ready · isolated creator save dialog';
    return;
  }
  if (fixture.value === 'creator-selection-info') {
    unmountScreen = showCreatorSelectionInfo(stage);
    status.textContent = 'Ready · production selection-info popup lifecycle';
    return;
  }
  if (fixture.value === 'creator-details-art') {
    unmountScreen = await showCreatorDetailsArt(pack, stage);
    status.textContent = 'Ready · creator details caches and thumbnail lifecycle';
    return;
  }
  if (fixture.value === 'creator-text') {
    unmountScreen = showCreatorText(stage);
    status.textContent = 'Ready · isolated creator text fields';
    return;
  }
  if (fixture.value === 'creator-controls') {
    unmountScreen = showCreatorControls(stage);
    status.textContent = 'Ready · isolated creator control components';
    return;
  }
  if (
    [
      'viewer-flow',
      'viewer-actions',
      'viewer-guide',
      'viewer-flow-avatar',
      'viewer-flow-eligibility',
    ].includes(fixture.value)
  ) {
    unmountScreen = showViewerFlow(
      pack,
      stage,
      fixture.value === 'viewer-guide'
        ? 'guide'
        : fixture.value === 'viewer-actions'
          ? 'actions'
          : fixture.value === 'viewer-flow-avatar'
            ? 'avatar'
            : fixture.value === 'viewer-flow-eligibility'
              ? 'eligibility'
              : 'flow',
    );
    status.textContent = 'Ready · manually clocked local viewer';
    return;
  }
  if (fixture.value === 'unlock-retention') {
    unmountScreen = showUnlockRetention(pack, stage);
    status.textContent = 'Ready · retained run unlocks after two real downgrades';
    return;
  }
  if (fixture.value === 'viewer-sort-statistics') {
    unmountScreen = showViewerSortStatistics(stage);
    status.textContent = 'Ready · viewer sort and statistics widgets';
    return;
  }
  if (fixture.value === 'viewer-art-components') {
    unmountScreen = showViewerArtComponents(pack, stage);
    status.textContent = 'Ready · viewer artwork components';
    return;
  }
  if (fixture.value === 'viewer-tank-artwork') {
    unmountScreen = await showViewerTankArtwork(pack, stage);
    status.textContent = 'Ready · independent viewer tank artwork';
    return;
  }
  if (fixture.value === 'svg-masks') {
    status.dataset.svgMasks = JSON.stringify(await showSvgMasks(stage));
    status.textContent = 'Ready · grouped SVG mask pixels';
    return;
  }
  if (fixture.value === 'main-menu') {
    unmountScreen = showMainMenuFlow(stage);
    status.textContent = 'Ready · manually clocked production main-menu flow';
    return;
  }
  if (fixture.value === 'pause-flow') {
    unmountScreen = await showPauseFlow(pack, stage);
    status.textContent = 'Ready · manually clocked production pause/Info flow';
    return;
  }
  if (fixture.value === 'playthrough') {
    const run = await runPlaythrough(pack, stage, (text) => (status.textContent = text));
    renderer = run.renderer;
    unmountScreen = run.unmount;
    status.dataset.playthrough = JSON.stringify(run.proof);
    status.textContent = 'Ready · complete control-only run through boss and win';
    return;
  }
  if (fixture.value === 'server-stats') {
    // The backend's check and the editor's own path, both run in this browser's engine.
    status.dataset.serverStats = JSON.stringify(statReport());
    status.textContent = 'Ready · stats of the example tanks as this browser calculates them';
    return;
  }
  if (fixture.value === 'recorded-run' || fixture.value === 'recorded-run-tampered') {
    // Each reset has its own number; a replay that is no longer the latest stops and writes nothing.
    const mine = resetSerial;
    delete status.dataset.recordedRun;
    const report = await replayStoredRun(
      'bot-seed-17',
      fixture.value === 'recorded-run-tampered',
      (text) => (status.textContent = text),
      () => mine === resetSerial,
    );
    if (!report) return;
    status.dataset.recordedRun = JSON.stringify(report);
    status.textContent = `Ready · replay of ${report.name}: ${report.ok ? 'every fingerprint matched' : `differs at frame ${report.mismatch?.frame}`}`;
    return;
  }
  if (fixture.value === 'part-motion') {
    status.dataset.partMotion = JSON.stringify(await showPartMotion(pack, stage));
    status.textContent = 'Ready · all31 weapon and behavior previews with their motion';
    return;
  }
  if (fixture.value === 'body-motion') {
    status.dataset.bodyMotion = JSON.stringify(await showPartMotion(pack, stage, true));
    status.textContent = 'Ready · all20 procedural body parts with their motion';
    return;
  }
  if (fixture.value === 'turret-protection') {
    status.dataset.turretProtection = JSON.stringify(await showTurretProtection(pack, stage));
    status.textContent = 'Ready · turret protection lifecycle and retained hits';
    return;
  }
  if (fixture.value === 'shield-ownership') {
    status.dataset.shieldOwnership = JSON.stringify(await showShieldOwnership(pack, stage));
    status.textContent = 'Ready · independent shield mounts and callbacks';
    return;
  }
  if (fixture.value === 'forcefield-order') {
    status.dataset.forcefieldOrder = JSON.stringify(await showForcefieldOrder(pack, stage));
    status.textContent = 'Ready · child order and retained shield film';
    return;
  }
  if (fixture.value === 'shape-contact') {
    status.dataset.shapeContact = JSON.stringify(await showShapeContact(pack, stage));
    status.textContent = 'Ready · geometric contact and attached artwork';
    return;
  }
  if (fixture.value === 'forcefield-lifecycle') {
    status.dataset.forcefieldLifecycle = JSON.stringify(await showForcefieldLifecycle(pack, stage));
    status.textContent = 'Ready · forcefield cleanup and passive reconstruction';
    return;
  }
  if (fixture.value === 'mounted-art') {
    status.dataset.mountedArt = JSON.stringify(await showMountedArt(pack, stage));
    status.textContent = 'Ready · independent mounted charge playback and contact';
    return;
  }
  if (fixture.value === 'parts') {
    status.dataset.parts = JSON.stringify(await showPartsProof(pack, stage));
    status.textContent = 'Ready · all gun and behavior module silhouettes';
    return;
  }
  if (fixture.value === 'field-disc') {
    status.dataset.fieldDisc = JSON.stringify(await showFieldDiscProof(stage));
    status.textContent = 'Ready · the field disc against its picture';
    return;
  }
  if (fixture.value === 'glows') {
    const proof = await showGlowProof(pack, stage);
    status.dataset.glows = JSON.stringify(proof);
    status.textContent = 'Ready · authored glows, ordered filters and post-filter color';
    return;
  }
  if (fixture.value === 'collapse') {
    const proof = await showCollapseProof(pack, stage);
    status.dataset.collapse = JSON.stringify(proof);
    status.textContent = 'Ready · collapse pivot, frame hold and isolated erase';
    return;
  }
  if (fixture.value === 'main-effects') {
    unmountScreen = showMainEffects(pack, stage, (proof) => {
      status.dataset.mainEffects = JSON.stringify(proof);
      status.textContent = 'Ready · Main shake and independent flashes';
    });
    return;
  }
  if (fixture.value === 'screen-effects') {
    const proof = await showScreenEffectsProof(pack, stage);
    status.dataset.screenEffects = JSON.stringify(proof);
    status.textContent = 'Ready · independent screen effects, pause looping and arrival cleanup';
    return;
  }
  if (fixture.value === 'actor-artwork') {
    status.dataset.actorArtwork = JSON.stringify(await showActorArtwork(pack, stage));
    status.textContent = 'Ready · retained actor lifetime, paint and contact';
    return;
  }
  if (fixture.value === 'tank-art') {
    const proof = await showTankArtProof(pack, stage);
    status.dataset.tankArt = JSON.stringify(proof);
    status.textContent = 'Ready · tank stage clocks and protection sizing';
    return;
  }
  if (fixture.value === 'bubble-buster') {
    const proof = await showBubbleBusterProof(pack, stage);
    status.dataset.bubbleBuster = JSON.stringify(proof);
    status.textContent = 'Ready · Bubble Buster virtual walls and retained projectile state';
    return;
  }
  if (fixture.value === 'artwork') {
    const proof = await showArtworkProof(pack, stage);
    status.dataset.artwork = JSON.stringify(proof);
    status.textContent = 'Ready · weapon colors, authored sizes and shoot-down geometry';
    return;
  }
  if (fixture.value === 'projectile-clocks') {
    const proof = await showProjectileClocksProof(pack, stage);
    status.dataset.projectileClocks = JSON.stringify(proof);
    status.textContent = 'Ready · retained projectile clocks';
    return;
  }
  if (fixture.value === 'special-projectiles') {
    const proof = await showSpecialProjectilesProof(pack, stage);
    status.dataset.specialProjectiles = JSON.stringify(proof);
    status.textContent = 'Ready · special projectile phases and fresh instances';
    return;
  }
  if (fixture.value === 'seeker-mines') {
    const proof = await showSeekerMineProof(pack, stage);
    status.dataset.seekerMines = JSON.stringify(proof);
    status.textContent = 'Ready · seeker-mine bounds and independent clocks';
    return;
  }
  if (fixture.value === 'projectile-order') {
    const proof = await showProjectileOrderProof(pack, stage);
    status.dataset.projectileOrder = JSON.stringify(proof);
    status.textContent = 'Ready · projectile alpha contact order';
    return;
  }
  if (fixture.value === 'effect-ownership') {
    const proof = await showEffectOwnershipProof(pack, stage);
    status.dataset.effectOwnership = JSON.stringify(proof);
    status.textContent = 'Ready · physical effect ownership';
    return;
  }
  if (fixture.value === 'combat-effects') {
    const proof = await showCombatEffectsProof(stage);
    status.dataset.combatEffects = JSON.stringify(proof);
    status.textContent = 'Ready · combat effect timelines and layers';
    return;
  }
  if (fixture.value === 'player-clocks') {
    unmountScreen = showPlayerClocks(pack, stage, (proof) => {
      status.dataset.playerClocks = JSON.stringify(proof);
      status.textContent = 'Ready · production player clock loop';
    });
    return;
  }
  if (fixture.value === 'pickup-ownership') {
    status.textContent = 'Rendering pickup ownership…';
    status.dataset.pickupOwnership = JSON.stringify(await showPickupOwnership(pack, stage));
    status.textContent = 'Ready · retained pickup ownership';
    return;
  }
  if (fixture.value === 'pickups') {
    const proof = await showPickupProof(pack, stage);
    status.dataset.pickups = JSON.stringify(proof);
    status.textContent = 'Ready · pickup alpha contact';
    return;
  }
  if (fixture.value === 'crossing-nested') {
    const proof = await showNestedCrossingProof(pack, stage);
    status.dataset.crossing = JSON.stringify(proof);
    status.textContent = 'Ready';
    return;
  }
  if (fixture.value === 'crossing-combat') {
    const proof = await showCrossingProof(pack, stage);
    status.dataset.crossing = JSON.stringify(proof);
    status.textContent = 'Ready · active crossing fields';
    return;
  }
  if (fixture.value === 'degradation') {
    const proof = await showDegradationProof(pack, stage);
    status.dataset.degradation = JSON.stringify(proof);
    status.textContent = `Ready · body degradation ${JSON.stringify(proof)}`;
    return;
  }
  if (fixture.value === 'win-screen') {
    unmountScreen = showWinScreen(pack, stage, (action) => {
      status.dataset.winAction = action;
    });
    status.textContent = 'Ready · authored win screen';
    return;
  }
  if (fixture.value === 'hud-layout') {
    unmountScreen = showHudLayoutFixture(pack, stage);
    status.textContent = 'Ready · HUD layout, driven by window.hudLayoutFixture';
    return;
  }
  if (fixture.value === 'tactical-hud') {
    const proof = await showTacticalHudProof(stage);
    status.dataset.tacticalHud = JSON.stringify(proof);
    status.textContent = `Ready · tactical HUD ${JSON.stringify(proof)}`;
    return;
  }
  world = new World([], [], 50);
  world.player.guns = [];
  world.player.x = 0;
  world.player.y = 100;
  world.field.tutorial = 0;
  world.fieldDisplays.selectTutorial(world.field, 0);
  world.field.cleared = false;
  world.fieldVisit = new FieldVisit();
  world.field.enemies = [
    createTank(1000, design('healer', 6002), 'enemy', -170, 0),
    createTank(1001, design('patient'), 'enemy', 90, 0, 100, 50),
  ];
  importActorFixtures(world);
  setFieldFixtureLayout(world);
  renderer = new GameRenderer(pack);
  await renderer.init(stage, DEFAULT_SETTINGS);
  simulate(30);
}
document.querySelector('#start')!.addEventListener('click', async () => {
  renderer?.destroy();
  renderer = undefined;
  unmountScreen?.();
  unmountScreen = undefined;
  pack?.dispose();
  pack = await AssetPack.build();
  await reset();
});
fixture.addEventListener('change', () => {
  void reset().catch((error) => {
    status.textContent = String(error);
  });
});
