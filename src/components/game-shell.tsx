'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { AssetPack } from '@/game/assets/asset-pack';
import type { Profile, Settings, TankDesign } from '@/game/core/types';
import { CREATOR_SAVE_UNAVAILABLE } from '@/game/core/creator-dialogs';
import { STARTER } from '@/game/data/catalog';
import { VISIBLE_AREA } from '@/game/core/constants';
import { EMPTY_ENEMY_FIELDS } from '@/game/simulation/design-stats';
import { World } from '@/game/simulation/world';
import { AudioManager } from '@/game/services/audio';
import { StageRuntime } from '@/game/services/stage-runtime';
import { usePathname } from 'next/navigation';
import { type FrameScreen } from '@/game/core/app-frame';
import {
  advance,
  createHistory,
  type FrameCommand,
  type FrameEvent,
  type FrameHistory,
  type FrameView,
} from '@/game/core/app-history';
import { currentAddress, listenToAddress, pushAddress } from '@/game/services/app-address';
import { UpgradeMenu } from '@/game/services/upgrade-menu';
import { WinScreen, winShade } from '@/game/services/win-screen';
import {
  loadProfile,
  loadProfileOfSlot,
  saveCreatedTankInRun,
  saveProfile,
} from '@/game/services/profile';
import { endSession, PROFILE_CHANGED, type PlayChoice } from '@/game/services/profile-slots';
import { recordLevelReached, recordProgression } from '@/game/core/profile-validation';
import { AssetGate } from './asset-gate';
import { GameViewport } from './game-viewport';
import { MainStage } from './main-stage';
import { MainMenu } from './main-menu';
import { MainMenuMotion } from '@/game/core/main-menu';
import { GameHud } from './game-hud';
import { SettingsPanel } from './settings-panel';
import { TankCreator } from './tank-creator';
import type { CreatorSaveResult } from './creator-save-dialog';
import { CREATOR_EDIT_ERRORS } from '@/game/simulation/editor-validation';
import { TankLibrary } from './tank-library';
import { TankViewer } from './tank-viewer';
import type { ViewerLimits } from '@/game/core/tank-viewer';
import { ProfileClassAllowance } from '@/game/core/profile-class';
import { classLimitForLevel } from '@/game/core/tiers';
import { appendViewerTank, removeViewerTank } from '@/game/core/viewer-storage';
import { UpgradePanel, EditConfirmPanel, SecondaryHelpPanel } from './game-panels';
import { PausePanel } from './pause-panel';
import { UpgradeBackdrop } from './upgrade-backdrop';
import { WinPanel } from './win-panel';
import { Dialog, Icon } from './ui';

type Screen = FrameScreen;
type Overlay = 'settings' | 'sources' | 'edit-confirm' | 'edit-choice' | null;
interface EditorContext {
  initial: TankDesign;
  saveName: string;
  returnTo: Screen;
  upgrade: boolean;
  saved?: boolean;
}
interface UpgradeContext {
  menu: UpgradeMenu;
  world: World;
  automatic: boolean;
}
/** The empty design the menu's "Enemy tank creator" opens. */
function newEnemyTank(): TankDesign {
  return {
    ...STARTER,
    id: 'new',
    name: 'My Enemy Tank',
    avatar: false,
    ...EMPTY_ENEMY_FIELDS,
    parts: [],
  };
}
export default function GameShell() {
  const [pack, setPack] = useState<AssetPack | null>(null),
    [profile, setProfile] = useState<Profile | null>(null),
    [screen, setScreen] = useState<Screen>('menu'),
    [overlay, setOverlay] = useState<Overlay>(null),
    [world, setWorld] = useState<World | null>(null),
    [, setRevision] = useState(0),
    [localSources, setLocalSources] = useState(false),
    [continueRun, setContinueRun] = useState(false),
    [editor, setEditor] = useState<EditorContext | null>(null),
    [viewer, setViewer] = useState<(ViewerLimits & { avatar: boolean }) | null>(null),
    [storageError, setStorageError] = useState(false),
    [actualSize, setActualSize] = useState(false),
    [fullscreen, setFullscreen] = useState(false),
    [audio, setAudio] = useState<AudioManager | null>(null);
  const [musicRequest, setMusicRequest] = useState<{ mode: 'menu' | 'game' }>({ mode: 'menu' });
  const [upgrade, setUpgrade] = useState<UpgradeContext | null>(null);
  const upgradeRef = useRef<UpgradeContext | null>(null);
  const [win, setWin] = useState<WinScreen | null>(null);
  const winRef = useRef<WinScreen | null>(null);
  const [stage] = useState(() => new StageRuntime());
  // Session-only: a new profile starts with a new allowance.
  const [profileClass, setProfileClass] = useState(() => new ProfileClassAllowance());
  // The start screen's profile selector is showing again (the profile is dropped until Play).
  const [selecting, setSelecting] = useState(false);
  // Which Play the profile in state belongs to. Everything that changes the profile later (a tank
  // file read after a slow disk, a world's progression callback) remembers the session it started
  // in and is ignored once the player has switched: it must not reach the next profile.
  const [session, setSession] = useState(0);
  const liveSession = useRef(0);
  // Play started without being able to write the profile: changes may not be saved.
  const [startUnsaved, setStartUnsaved] = useState(false);
  const [menuMotion, setMenuMotion] = useState(() => new MainMenuMotion());
  const menuOverlay = useRef<HTMLFieldSetElement>(null);
  const frame = useRef<HTMLDivElement>(null),
    space = useRef<HTMLDivElement>(null),
    startingWorld = useRef<World | null>(null);
  const refresh = useCallback(() => setRevision((r) => r + 1), []);
  useEffect(() => {
    // The start screen draws with the efficiency setting of the profile that will be preselected.
    // The game loads its profile when Play is pressed (`startProfile`).
    stage.background.efficient = loadProfile().settings.efficient;
  }, [stage]);
  useEffect(() => {
    let wasFullscreen = document.fullscreenElement === frame.current;
    const changed = () => {
      const active = document.fullscreenElement === frame.current;
      setFullscreen(active);
      // Browsers can consume Escape before page key handlers when leaving fullscreen.
      if (wasFullscreen && !active) {
        world?.command({ type: 'pause' });
        refresh();
      }
      wasFullscreen = active;
    };
    document.addEventListener('fullscreenchange', changed);
    return () => document.removeEventListener('fullscreenchange', changed);
  }, [world, refresh]);
  useEffect(() => {
    const el = frame.current;
    if (!el) return;
    const observer = new ResizeObserver((entries) => {
      if (!space.current) return;
      const rect = entries[0].contentRect,
        full = document.fullscreenElement === el;
      const scale = full
        ? Math.min(rect.width / VISIBLE_AREA.width, rect.height / VISIBLE_AREA.height)
        : rect.width / VISIBLE_AREA.width;
      space.current.style.transform = `scale(${scale})`;
      space.current.style.left = full ? `${(rect.width - VISIBLE_AREA.width * scale) / 2}px` : '0';
      space.current.style.top = full ? `${(rect.height - VISIBLE_AREA.height * scale) / 2}px` : '0';
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (!pack) {
      setAudio(null);
      return;
    }
    const manager = new AudioManager(stage);
    setAudio(manager);
    return () => {
      manager.dispose();
    };
  }, [pack, stage]);
  useEffect(() => {
    if (profile) {
      audio?.setMusicEnabled(profile.settings.music);
      audio?.setSound(profile.settings.sound);
    }
  }, [profile, audio]);
  useEffect(() => {
    audio?.requestMusic(musicRequest.mode);
  }, [audio, musicRequest]);
  useEffect(() => () => pack?.dispose(), [pack]);
  useEffect(
    () => () => {
      upgradeRef.current?.menu.dispose();
      winRef.current?.dispose();
    },
    [],
  );
  useEffect(() => {
    // The profile library stays live while creator/viewer children are open.
    if (world && profile)
      world.command({
        type: 'set-avatar-library',
        designs: profile.tanks.filter((tank) => tank.avatar),
      });
  }, [world, profile?.tanks]);
  /** Saves the profile and shows whether the browser took it. */
  function persist(next: Profile) {
    const saved = saveProfile(next);
    setStorageError(!saved);
    if (saved) setStartUnsaved(false);
  }
  /**
   * Changes the profile of this session. A call that belongs to an earlier session (this function
   * was made while another profile was loaded) does nothing: it neither changes nor saves.
   */
  function updateProfile(update: (p: Profile) => Profile, save = true) {
    if (session !== liveSession.current) return;
    setProfile((previous) => {
      if (!previous) return previous;
      const next = update(previous);
      if (save) persist(next);
      return next;
    });
  }
  function showScreen(next: Screen) {
    if (next === 'menu' && screen !== 'menu' && profile) {
      setMenuMotion(new MainMenuMotion());
      setMusicRequest({ mode: 'menu' });
    }
    setScreen(next);
  }
  function settingsChange(settings: Settings, control?: 'shake' | 'efficiency') {
    if (control === 'efficiency') stage.background.efficient = settings.efficient;
    // Efficiency saves the game data. Normal settings stay live until the settings close
    // (or another save); requested camera zoom saves immediately.
    updateProfile(
      (p) => ({ ...p, settings }),
      control === 'efficiency' || settings.zoom !== profile?.settings.zoom,
    );
  }
  function startRun() {
    if (!profile) return;
    const next = new World(
      localSources ? profile.tanks.filter((t) => !t.avatar) : [],
      continueRun ? profile.progression : [],
      undefined,
      stage.effects,
      profileClass,
      profile.tanks.filter((tank) => tank.avatar),
      undefined,
      profile.secondaryHelpSeen,
    );
    startingWorld.current = next;
    next.onSecondaryHelp = () => updateProfile((p) => ({ ...p, secondaryHelpSeen: true }));
    // The highest level only goes up: a fresh run replaces the history and never lowers it.
    next.onProgression = (history) => updateProfile((p) => recordProgression(p, history));
    next.onAchievement = (name) =>
      updateProfile((p) => ({ ...p, achievements: [...new Set([...p.achievements, name])] }));
    next.onUpgradeMenuOpen = () => {
      // A level counts once it is reached, not once its tank is chosen: a reload while the choices
      // are open must still show it.
      updateProfile((p) => recordLevelReached(p, next.progression.level));
      openUpgradeMenu(next, true);
    };
    next.onWinScreenOpen = () => {
      if (!pack || winRef.current) return;
      const screen = new WinScreen(stage, winShade(), (action) => {
        if (winRef.current !== screen) return;
        winRef.current = null;
        setWin(null);
        if (action === 'continue') next.command({ type: 'continue-after-win' });
        else {
          // Deactivation removes the World listener and all owned browser services.
          next.onWinScreenOpen = () => {};
          next.onUpgradeMenuOpen = () => {};
          setWorld(null);
          setMenuMotion(new MainMenuMotion());
          setMusicRequest({ mode: 'menu' });
          setScreen('menu');
          setOverlay(null);
        }
        refresh();
      });
      winRef.current = screen;
      setWin(screen);
    };
    setWorld(next);
    setMusicRequest({ mode: 'game' });
    showScreen('game');
    setOverlay(null);
  }
  function openUpgradeMenu(target: World, automatic: boolean) {
    upgradeRef.current?.menu.dispose();
    const menu = new UpgradeMenu(
      stage,
      () => {
        if (upgradeRef.current?.menu !== menu) return;
        target.command({ type: automatic ? 'finish-upgrade' : 'cancel-edit' });
        upgradeRef.current = null;
        setUpgrade(null);
        setEditor(null);
        setViewer(null);
        setOverlay(null);
        setScreen('game');
        refresh();
      },
      target.player.design.classId,
    );
    if (automatic) menu.setupOffers(target.player.design.classId, target.offers);
    else menu.showConfirmation();
    const context = { menu, world: target, automatic };
    upgradeRef.current = context;
    setUpgrade(context);
  }
  function menu() {
    world?.command({ type: 'pause' });
    if (world) {
      // Like the win screen's quit: drop the World so its registries can be collected.
      world.onWinScreenOpen = () => {};
      world.onUpgradeMenuOpen = () => {};
    }
    setWorld(null);
    showScreen('menu');
    setOverlay(null);
  }
  function edit(initial: TankDesign, upgrade = false, blankName = screen === 'menu') {
    world?.command({ type: 'pause' });
    upgradeRef.current?.menu.showChild('creator');
    setEditor({
      initial,
      saveName: blankName ? '' : initial.name,
      returnTo: screen,
      upgrade,
    });
    showScreen('creator');
    setOverlay(null);
  }
  function saveTank(design: TankDesign): CreatorSaveResult {
    if (!profile || !editor) return;
    const inRun = editor.returnTo === 'game' && world;
    // A save either fully happens or not at all: the World is asked first (a calculated class
    // above the level's limit is refused), the library is stored second (a browser that refuses
    // the write installs nothing), the install is last. The editor stays open for the first two.
    const command = editor.upgrade ? 'place-upgrade' : 'edit-player';
    // Only what the save itself changes is written onto the current profile.
    const withLibrary = (p: Profile, next: Profile): Profile => ({
      ...p,
      tanks: next.tanks,
      nextTankId: next.nextTankId,
      achievements: next.achievements,
    });
    const saved = saveCreatedTankInRun(profile, design, {
      accepts: (tank) =>
        !inRun || (editor.upgrade ? inRun.acceptsUpgrade(tank) : inRun.acceptsEdit(tank)),
      store: (next) => {
        if (!inRun) return true;
        const stored = saveProfile(next);
        setStorageError(!stored);
        if (!stored) return false;
        setStartUnsaved(false);
        // Before the install, so the profile updates the install makes are written on top of it.
        updateProfile((p) => withLibrary(p, next), false);
        return true;
      },
      install: (tank) => {
        if (!inRun) return true;
        const installed = inRun.command({ type: command, design: tank });
        if (installed) inRun.command({ type: 'pause' });
        return installed;
      },
    });
    if (saved.status === 'refused' || saved.status === 'install-failed')
      return { refused: CREATOR_EDIT_ERRORS[1] };
    if (saved.status === 'unstored') return { refused: CREATOR_SAVE_UNAVAILABLE };
    const tank = saved.tank;
    // An in-run save was stored above; the others (no run, or nothing to install) are stored here.
    if (!(inRun && tank)) updateProfile((p) => withLibrary(p, saved.profile));
    if (!tank) return;
    setEditor({ ...editor, saved: true });
    refresh();
    return tank;
  }
  function exitEditor() {
    if (editor) {
      const context = upgradeRef.current;
      if (editor.returnTo === 'game' && context) {
        if (context.world.progression.history[context.world.progression.level]) {
          context.menu.complete();
        } else {
          // The same menu returns to its offers after an unsaved return.
          context.menu.returnToOffers(context.world.player.design.classId);
          showScreen('game');
          setEditor(null);
          setOverlay(context.automatic ? null : 'edit-choice');
          refresh();
        }
        return;
      }
      showScreen(editor.returnTo);
      setEditor(null);
      if (editor.returnTo === 'game' && (!editor.upgrade || editor.saved))
        world?.command({ type: 'resume' });
    }
  }
  function loadEditorTank(tank?: TankDesign) {
    if (!editor || !viewer) return;
    upgradeRef.current?.menu.showChild('creator');
    const initial =
      tank ??
      (viewer.avatar
        ? editor.returnTo === 'game' && world
          ? world.player.design
          : editor.initial
        : {
            ...STARTER,
            id: 'new',
            name: 'My Enemy Tank',
            avatar: false,
            ...EMPTY_ENEMY_FIELDS,
            parts: [],
          });
    setEditor({
      ...editor,
      initial: structuredClone(initial),
      saveName: editor.returnTo === 'game' ? initial.name : '',
    });
    setViewer(null);
    showScreen('creator');
  }
  function closeOverlay() {
    if (screen === 'menu' && !menuMotion.back()) return;
    if (overlay === 'settings' && screen === 'menu' && profile) persist(profile);
    setOverlay(null);
  }
  /**
   * Play was pressed on the start screen: exactly the slot the player chose then is loaded (not
   * whatever the shared selection says now: another tab may have changed it while the artwork was
   * built) and the menu shows. Answers with the reason when that slot can no longer be played.
   */
  function startProfile(ready: AssetPack, choice: PlayChoice): string | null {
    const loaded = loadProfileOfSlot(choice.slot, choice.expect);
    if (!loaded) {
      // Nothing was started: the selector shows again, read afresh, and builds the artwork again.
      if (!pack) ready.dispose();
      return PROFILE_CHANGED;
    }
    liveSession.current += 1;
    setSession(liveSession.current);
    stage.background.efficient = loaded.settings.efficient;
    setStorageError(false);
    setStartUnsaved(!choice.saved);
    setProfile(loaded);
    setPack(ready);
    setSelecting(false);
    setMenuMotion(new MainMenuMotion());
    setMusicRequest({ mode: 'menu' });
    // The start screen comes first whatever the address; then the area the address names at this
    // moment (Back, Forward and Home before Play only moved it). Later calls change nothing.
    feed({ type: 'start' });
    return null;
  }
  /** The menu's way back to the profile selector: nothing of this profile stays in the frame. */
  function openProfiles() {
    if (screen !== 'menu' || !profile) return;
    // Settings stay live until they close; the profile is saved before it goes.
    if (overlay === 'settings') persist(profile);
    // Whatever of this profile is still on its way (a file being read) now belongs to a past session.
    liveSession.current += 1;
    endSession();
    setStartUnsaved(false);
    setOverlay(null);
    setLocalSources(false);
    setContinueRun(false);
    setProfileClass(new ProfileClassAllowance());
    setMenuMotion(new MainMenuMotion());
    setProfile(null);
    setSelecting(true);
  }
  function goHome() {
    if (!pack) {
      // The start screen: the address is all there is to change.
      feed({ type: 'navigate', address: '/' });
      return;
    }
    if (screen === 'menu') {
      // Whatever panel or dialog is open closes, as the reload it replaces did.
      if (overlay !== null) {
        if (overlay === 'settings' && profile) persist(profile);
        setMenuMotion(new MainMenuMotion());
        setOverlay(null);
      }
      return;
    }
    // What a reload did before: whatever was open or running is gone, and the menu shows.
    upgradeRef.current?.menu.dispose();
    upgradeRef.current = null;
    setUpgrade(null);
    winRef.current?.dispose();
    winRef.current = null;
    setWin(null);
    setEditor(null);
    setViewer(null);
    if (world) menu();
    else {
      showScreen('menu');
      setOverlay(null);
    }
  }
  // The address follows the screen, and Back/Forward move between areas without loading anything.
  // One sequencer (`core/app-history.ts`) owns every history write and every traversal; this
  // component feeds it events and runs the one command each step may return.
  const sequence = useRef<FrameHistory | null>(null);
  // The editor's own exit request, the very function its "Exit tank creator" button calls.
  const exitGuard = useRef<(() => boolean) | null>(null);
  const feedLatest = useRef<(event: FrameEvent) => void>(() => {});
  function currentView(): FrameView {
    return {
      screen,
      returnTo: editor?.returnTo ?? null,
      // The selector has no address of its own: it counts like a dialog on the menu.
      dialogOpen: screen === 'menu' && (overlay !== null || selecting),
      busy: menuMotion.busy,
    };
  }
  function run(command: FrameCommand) {
    if (command.type === 'push') {
      pushAddress(command.address);
      feed({ type: 'settled' }); // a traversal that waited for the push may go on
    } else if (command.type === 'apply') {
      if (command.action === 'open-editor') edit(newEnemyTank(), false, true);
      else showScreen(command.action === 'open-library' ? 'library' : 'menu');
    } else if (command.type === 'ask-exit') {
      exitGuard.current?.(); // the editor opens its dialog, or stays inert: either way it stays
      feed({ type: 'answered' });
    } else {
      loadEditorTank(); // the picker's own back
      feed({ type: 'answered' });
    }
  }
  function feed(event: FrameEvent) {
    const current = sequence.current;
    if (!current) return;
    const result = advance(current, event, currentView());
    sequence.current = result.state;
    if (result.command) run(result.command);
  }
  feedLatest.current = feed;
  useEffect(() => {
    sequence.current = createHistory(currentAddress());
    const stop = listenToAddress((address) => feedLatest.current({ type: 'pop', address }));
    // The moving menu has no React state of its own, so the stage's steps look again.
    const unsubscribe = stage.subscribe({
      beforeStep: () => feedLatest.current({ type: 'settled' }),
    });
    return () => {
      stop();
      unsubscribe();
    };
  }, [stage]);
  useEffect(() => {
    // Before the start screen is done a loaded address (such as /editor) waits for its area.
    if (pack) feedLatest.current({ type: 'screen' });
  }, [pack, screen]);
  const settings = profile?.settings;
  // The path Next.js's router holds, for tests: it must follow the address the frame writes.
  const routerPath = usePathname();
  return (
    <main
      className="site-shell"
      data-router-path={routerPath}
      onPointerDownCapture={() => audio?.unlock()}
      onKeyDownCapture={() => audio?.unlock()}
    >
      <header className="site-header">
        <a
          className="project-name"
          href="/"
          aria-label="Soap Tank home"
          onClick={(event) => {
            // A plain click stays in the frame; the href still serves a new tab or window.
            if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey) return;
            if (event.altKey) return;
            event.preventDefault();
            goHome();
          }}
        >
          <span className="brand-bubbles" aria-hidden="true">
            <i />
            <i />
            <i />
          </span>
          SOAP TANK
        </a>
        <span className="header-caption">AN ARENA SHOOTER MADE OF BUBBLES</span>
        <div className="window-actions">
          <button
            aria-label={actualSize ? 'Enlarge game' : 'Actual size'}
            title="Toggle actual size"
            onClick={() => setActualSize(!actualSize)}
          >
            {actualSize ? 'FIT' : '1×'}
          </button>
          <button
            aria-label={fullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
            title="Fullscreen"
            onClick={() =>
              void (fullscreen ? document.exitFullscreen() : frame.current?.requestFullscreen())
            }
          >
            <Icon name="fullscreen" size={15} />
          </button>
        </div>
      </header>
      <div ref={frame} className={`stage-frame ${actualSize ? 'actual-size' : ''}`}>
        <div ref={space} className="stage-space">
          <MainStage runtime={stage}>
            {!pack || selecting ? <AssetGate pack={pack} onReady={startProfile} /> : null}
            {pack && profile && screen === 'menu' ? (
              <MainMenu
                stage={stage}
                motion={menuMotion}
                covered={overlay !== null}
                overlayRoot={menuOverlay}
                onAction={(name) => {
                  if (menuMotion.busy) return;
                  if (name === 'play_btn') {
                    if (!menuMotion.open()) return;
                    setContinueRun(false);
                    setOverlay('sources');
                  } else if (name === 'settings_btn') {
                    if (!menuMotion.open()) return;
                    setOverlay('settings');
                  } else if (name === 'enemyCreator_btn') {
                    edit(newEnemyTank());
                  } else if (name === 'partsPacks_btn') showScreen('library');
                  else if (name === 'profiles_btn') openProfiles();
                }}
              />
            ) : null}
            {pack &&
            profile &&
            (screen === 'game' ||
              ((screen === 'creator' || screen === 'viewer') && editor?.returnTo === 'game')) &&
            world ? (
              <>
                <GameViewport
                  key={session}
                  world={world}
                  pack={pack}
                  settings={profile.settings}
                  audio={audio}
                  stage={stage}
                  isUpgradeOpen={() => upgradeRef.current !== null}
                  onChange={refresh}
                  onReady={() => {
                    if (startingWorld.current !== world) return;
                    startingWorld.current = null;
                    stage.effects.flash();
                  }}
                />
                <GameHud
                  world={world}
                  onMap={() => {
                    world.command({ type: 'cycle-map' });
                    refresh();
                  }}
                  onPause={() => {
                    world.command({ type: 'pause' });
                    refresh();
                  }}
                  onEdit={() => {
                    if (!world.canEdit) return;
                    world.command({ type: 'pause' });
                    openUpgradeMenu(world, false);
                    setOverlay('edit-confirm');
                    refresh();
                  }}
                />
                {upgrade ? <UpgradeBackdrop menu={upgrade.menu} /> : null}
                {screen === 'game' &&
                world.mode === 'paused' &&
                (overlay === null || overlay === 'settings') ? (
                  <PausePanel
                    pack={pack}
                    poses={world.poses}
                    closeKey={profile.settings.h5}
                    onResume={() => {
                      world.command({ type: 'resume' });
                      refresh();
                    }}
                    onSettings={() => setOverlay('settings')}
                    tank={world.player}
                    stage={stage}
                    covered={overlay === 'settings'}
                    settings={profile.settings}
                    onSettingsChange={settingsChange}
                    onSettingsClose={closeOverlay}
                    onMenu={menu}
                  />
                ) : null}
                {upgrade ? (
                  <UpgradePanel
                    pack={pack}
                    stage={stage}
                    menu={upgrade.menu}
                    active={screen === 'game' && (upgrade.automatic || overlay === 'edit-choice')}
                    current={world.player.design}
                    onSelect={(tank) => {
                      const type = upgrade.automatic ? 'place-upgrade' : 'edit-player';
                      if (!world.command({ type, design: tank })) return;
                      upgrade.menu.beginClosing();
                      refresh();
                    }}
                    onEdit={(tank) => edit(tank, upgrade.automatic)}
                  />
                ) : null}
                {screen === 'game' && world.mode === 'secondary-help' ? (
                  <SecondaryHelpPanel
                    onClose={() => {
                      world.command({ type: 'close-secondary-help' });
                      refresh();
                    }}
                  />
                ) : null}
                {screen === 'game' && overlay === 'edit-confirm' ? (
                  <EditConfirmPanel
                    onYes={() => {
                      world.command({ type: 'open-edit-offers' });
                      upgradeRef.current?.menu.setupOffers(
                        world.player.design.classId,
                        world.offers,
                      );
                      setOverlay('edit-choice');
                    }}
                    onNo={() => {
                      upgradeRef.current?.menu.complete();
                    }}
                  />
                ) : null}
                {screen === 'game' && world.mode === 'won' && win ? (
                  <WinPanel screen={win} />
                ) : null}
              </>
            ) : null}
            {pack && profile && screen === 'creator' && editor ? (
              <TankCreator
                key={`${session}:${editor.initial.id}`}
                pack={pack}
                overGame={editor.returnTo === 'game'}
                initial={editor.initial}
                initialSaveName={editor.saveName}
                helpSeen={profile.creatorHelpSeen}
                onHelpStart={() => updateProfile((p) => ({ ...p, creatorHelpSeen: true }))}
                level={editor.returnTo === 'game' ? (world?.progression.level ?? 1) : 6}
                unlockedParts={editor.returnTo === 'game' ? world?.unlockedParts : undefined}
                profileMaxClass={profileClass.value}
                maxClass={
                  editor.returnTo === 'game' ? classLimitForLevel(world?.progression.level ?? 0) : 6
                }
                onSave={saveTank}
                onExit={exitEditor}
                exitGuard={exitGuard}
                onLoad={(limits) => {
                  upgradeRef.current?.menu.showChild('viewer');
                  setViewer(limits);
                  showScreen('viewer');
                }}
              />
            ) : null}
            {pack && profile && screen === 'viewer' && viewer && editor ? (
              <TankViewer
                key={session}
                pack={pack}
                stage={stage}
                tanks={profile.tanks}
                avatar={viewer.avatar}
                limits={viewer}
                helpSeen={profile.tankViewerHelpSeen}
                onHelpComplete={() => updateProfile((p) => ({ ...p, tankViewerHelpSeen: true }))}
                onBack={() => loadEditorTank()}
                onSelect={loadEditorTank}
                onSaveLocal={(tank) =>
                  updateProfile((p) => ({ ...p, tanks: appendViewerTank(p.tanks, tank) }))
                }
                onDelete={(tank) =>
                  updateProfile((p) => ({ ...p, tanks: removeViewerTank(p.tanks, tank) }))
                }
              />
            ) : null}
            {pack && profile && screen === 'library' ? (
              <TankLibrary
                key={session}
                pack={pack}
                tanks={profile.tanks}
                onBack={() => showScreen('menu')}
                onEdit={(t) => edit(t)}
                onImport={(tank) =>
                  updateProfile((p) => ({ ...p, tanks: appendViewerTank(p.tanks, tank) }))
                }
                onDelete={(tank) =>
                  updateProfile((p) => ({ ...p, tanks: removeViewerTank(p.tanks, tank) }))
                }
              />
            ) : null}
            <fieldset
              ref={menuOverlay}
              className="main-menu-overlay"
              disabled={screen === 'menu' && menuMotion.busy}
              data-menu-busy={screen === 'menu' ? String(menuMotion.busy) : undefined}
              onClickCapture={(event) => {
                if (screen === 'menu' && menuMotion.busy) {
                  event.preventDefault();
                  event.stopPropagation();
                }
              }}
            >
              {pack && settings && overlay === 'settings' && screen !== 'game' ? (
                <SettingsPanel
                  settings={settings}
                  onChange={settingsChange}
                  onClose={closeOverlay}
                />
              ) : null}
              {pack && profile && overlay === 'sources' ? (
                <Dialog title="Choose your tanks" onClose={closeOverlay}>
                  <p className="source-intro">
                    Explore an endless world of bubblefields with the built-in tank collection.
                  </p>
                  <label className="source-option">
                    <input type="checkbox" checked readOnly /> Built-in tanks{' '}
                    <span>43 built-in enemies</span>
                  </label>
                  <label className="source-option">
                    <input
                      type="checkbox"
                      checked={localSources}
                      disabled={!profile.tanks.some((t) => !t.avatar)}
                      onChange={(e) => setLocalSources(e.target.checked)}
                    />{' '}
                    My enemy tanks{' '}
                    <span>{profile.tanks.filter((t) => !t.avatar).length} saved</span>
                  </label>
                  <label className="source-option continue-option">
                    <input
                      type="checkbox"
                      checked={continueRun}
                      disabled={!profile.progression.length}
                      onChange={(e) => setContinueRun(e.target.checked)}
                    />{' '}
                    Use saved avatars from previous game
                  </label>
                  <div className="dialog-actions" style={{ justifyContent: 'flex-end' }}>
                    <button className="game-button primary" onClick={startRun}>
                      PLAY <span aria-hidden="true">→</span>
                    </button>
                  </div>
                </Dialog>
              ) : null}
            </fieldset>
          </MainStage>
        </div>
      </div>
      <footer className="site-footer">
        <span>SOAP TANK</span>
        <p>
          <kbd>W</kbd>
          <kbd>A</kbd>
          <kbd>S</kbd>
          <kbd>D</kbd> move <b>·</b> mouse aim & fire <b>·</b> <kbd>SPACE</kbd> secondary <b>·</b>{' '}
          <kbd>P</kbd> / <kbd>ESC</kbd> pause
        </p>
        <span aria-live="polite">
          {storageError
            ? 'LOCAL SAVING UNAVAILABLE'
            : startUnsaved
              ? 'CHANGES MAY NOT BE SAVED'
              : 'LOCAL SAVE'}
        </span>
      </footer>
      <details className="about-details">
        <summary>About Soap Tank</summary>
        <p>
          Soap Tank is a free, open-source arena shooter where every tank is built from bubbles. The
          artwork is a placeholder until the game&apos;s own artwork is ready.
        </p>
      </details>
    </main>
  );
}
