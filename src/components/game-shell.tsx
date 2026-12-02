'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { AssetPack } from '@/game/assets/asset-pack';
import type { Profile, Settings, TankDesign } from '@/game/core/types';
import { STARTER } from '@/game/data/catalog';
import { VISIBLE_AREA } from '@/game/core/constants';
import { NEW_ENEMY_STATS } from '@/game/core/creator-enemy-stats';
import { World } from '@/game/simulation/world';
import { AudioManager } from '@/game/services/audio';
import { StageRuntime } from '@/game/services/stage-runtime';
import { usePathname } from 'next/navigation';
import {
  addressOf,
  entryScreen,
  type FrameAddress,
  parseAddress,
  popAction,
  undoDelta,
  undoesTraversal,
  type FrameScreen,
} from '@/game/core/app-frame';
import {
  currentAddress,
  entryIndex,
  listenToAddress,
  pushAddress,
  travel,
} from '@/game/services/app-address';
import { UpgradeMenu } from '@/game/services/upgrade-menu';
import { WinScreen, winShade } from '@/game/services/win-screen';
import { loadProfile, saveProfile, submitCreatedTank } from '@/game/services/profile';
import { AssetGate } from './asset-gate';
import { GameViewport } from './game-viewport';
import { MainStage } from './main-stage';
import { MainMenu } from './main-menu';
import { MainMenuMotion } from '@/game/core/main-menu';
import { GameHud } from './game-hud';
import { SettingsPanel } from './settings-panel';
import { TankCreator } from './tank-creator';
import { TankLibrary } from './tank-library';
import { TankViewer } from './tank-viewer';
import type { ViewerLimits } from '@/game/core/tank-viewer';
import { ProfileClassAllowance } from '@/game/core/profile-class';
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
    ...NEW_ENEMY_STATS,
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
  const [profileClass] = useState(() => new ProfileClassAllowance());
  const [menuMotion, setMenuMotion] = useState(() => new MainMenuMotion());
  const menuOverlay = useRef<HTMLFieldSetElement>(null);
  const frame = useRef<HTMLDivElement>(null),
    space = useRef<HTMLDivElement>(null),
    startingWorld = useRef<World | null>(null);
  const refresh = useCallback(() => setRevision((r) => r + 1), []);
  useEffect(() => {
    const loaded = loadProfile();
    stage.background.efficient = loaded.settings.efficient;
    setProfile(loaded);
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
  function updateProfile(update: (p: Profile) => Profile, persist = true) {
    setProfile((previous) => {
      if (!previous) return previous;
      const next = update(previous);
      if (persist) setStorageError(!saveProfile(next));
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
    next.onProgression = (history) => updateProfile((p) => ({ ...p, progression: history }));
    next.onAchievement = (name) =>
      updateProfile((p) => ({ ...p, achievements: [...new Set([...p.achievements, name])] }));
    next.onUpgradeMenuOpen = () => openUpgradeMenu(next, true);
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
  function saveTank(design: TankDesign) {
    if (!profile || !editor) return;
    const saved = submitCreatedTank(profile, design),
      tank = saved.tank;
    updateProfile(() => saved.profile);
    if (!tank) return;
    if (editor.returnTo === 'game' && world) {
      world.command({ type: editor.upgrade ? 'place-upgrade' : 'edit-player', design: tank });
      world.command({ type: 'pause' });
    }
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
            ...NEW_ENEMY_STATS,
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
    if (overlay === 'settings' && screen === 'menu' && profile)
      setStorageError(!saveProfile(profile));
    setOverlay(null);
  }
  function goHome() {
    if (!pack) {
      // The start screen: the address is all there is to change.
      if (currentAddress() !== '/') pushAddress('/', (entryIndex() ?? 0) + 1);
      return;
    }
    if (screen === 'menu') {
      // Whatever panel or dialog is open closes, as the reload it replaces did.
      if (overlay !== null) {
        if (overlay === 'settings' && profile) setStorageError(!saveProfile(profile));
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
  // The address follows the screen: a new history entry when the area changes. Every entry has
  // the frame's own running index in `history.state`; `shownIndex` is the entry whose address the
  // frame shows now.
  const shownIndex = useRef(0);
  // The entry a traversal of our own (an undo) will land on; its popstate is not a request.
  const undoTarget = useRef<number | null>(null);
  // A screen change from a Back/Forward that React has not committed yet.
  const settling = useRef(false);
  // The latest Back/Forward that waits for `settling` or the moving menu to finish.
  const queuedPop = useRef<{ pathname: string; index: number } | null>(null);
  const drainPops = useRef<() => void>(() => {});
  // Set while the editor's dialog is open on a Back's behalf: the entry that Back reached.
  const backExit = useRef<{ address: FrameAddress | null; index: number } | null>(null);
  useEffect(() => {
    // Before the start screen is done a loaded address (such as /editor) waits for its area.
    if (!pack) return;
    settling.current = false;
    // An undo in flight puts the address right by itself.
    if (undoTarget.current === null && currentAddress() !== addressOf(screen)) {
      const back = backExit.current;
      if (back && back.address === addressOf(screen)) {
        // The editor was left by the browser's Back (after its dialog): finish that Back.
        travel(back.index - shownIndex.current);
      } else {
        shownIndex.current += 1;
        pushAddress(addressOf(screen), shownIndex.current);
      }
    }
    backExit.current = null;
    drainPops.current();
  }, [pack, screen]);
  // The editor's "Exit tank creator" button, asked for by Back or Forward: it opens the same
  // save/discard dialog.
  const [exitRequest, setExitRequest] = useState(0);
  // Put the browser back on the entry the frame shows, so that no entry changes its address.
  function undoTraversal(reached: number) {
    const delta = undoDelta(shownIndex.current, reached);
    if (delta === 0) return;
    undoTarget.current = shownIndex.current;
    travel(delta);
  }
  // Back and Forward move between areas without loading anything. The listener is set once and
  // calls the latest handler, which reads this render's state.
  drainPops.current = () => {
    const pop = queuedPop.current;
    if (!pop || !pack || settling.current) return;
    // A menu still moving keeps the menu's own buttons from acting: the move waits for it.
    if (screen === 'menu' && overlay === null && menuMotion.busy) return;
    queuedPop.current = null;
    const action = popAction(screen, editor?.returnTo ?? null, parseAddress(pop.pathname));
    if (action === 'none') {
      shownIndex.current = pop.index;
      return;
    }
    // A dialog on the menu keeps the menu's own buttons from acting; Back does the same.
    if (undoesTraversal(action) || (screen === 'menu' && overlay !== null)) {
      if (action === 'request-exit') {
        backExit.current = { address: parseAddress(pop.pathname), index: pop.index };
        setExitRequest((n) => n + 1);
      } else if (action === 'close-picker') loadEditorTank();
      undoTraversal(pop.index);
      return;
    }
    shownIndex.current = pop.index;
    settling.current = true;
    if (action === 'open-editor') edit(newEnemyTank(), false, true);
    else if (action === 'open-library') showScreen('library');
    else showScreen('menu');
  };
  useEffect(
    () =>
      listenToAddress((pathname, index) => {
        if (undoTarget.current !== null) {
          const target = undoTarget.current;
          undoTarget.current = null;
          if (index === target) return; // the landing of our own undo
        }
        // An entry the frame never wrote is only possible before its first push: nothing to do.
        if (index === null) return;
        queuedPop.current = { pathname, index };
        drainPops.current();
      }),
    [],
  );
  // The moving menu has no React state of its own, so the stage's steps look again.
  useEffect(() => stage.subscribe({ beforeStep: () => drainPops.current() }), [stage]);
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
            {!pack ? (
              <AssetGate
                onReady={(p) => {
                  setPack(p);
                  shownIndex.current = entryIndex() ?? 0;
                  setMenuMotion(new MainMenuMotion());
                  setMusicRequest({ mode: 'menu' });
                  // The start screen comes first whatever the address; then the area it names.
                  const entry = entryScreen(window.location.pathname);
                  if (entry === 'creator') edit(newEnemyTank());
                  else showScreen(entry);
                }}
              />
            ) : null}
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
                key={editor.initial.id}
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
                  editor.returnTo === 'game' ? Math.min(6, (world?.progression.level ?? 0) + 1) : 6
                }
                onSave={saveTank}
                onExit={exitEditor}
                exitRequest={exitRequest}
                onExitDeclined={() => {
                  backExit.current = null;
                }}
                onLoad={(limits) => {
                  upgradeRef.current?.menu.showChild('viewer');
                  setViewer(limits);
                  showScreen('viewer');
                }}
              />
            ) : null}
            {pack && profile && screen === 'viewer' && viewer && editor ? (
              <TankViewer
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
        <span>{storageError ? 'LOCAL SAVING UNAVAILABLE' : 'LOCAL SAVE'}</span>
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
