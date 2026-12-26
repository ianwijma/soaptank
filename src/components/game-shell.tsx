'use client';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
} from 'react';
import { DEFAULT_SETTINGS } from '@/game/core/constants';
import { firePanelHeight } from '@/game/core/hud';
import type { AssetPack } from '@/game/assets/asset-pack';
import type { Look, Profile, Settings, TankDesign } from '@/game/core/types';
import { AVATARS, ENEMIES, STARTER } from '@/game/data/catalog';
import { builtInRemixDraft } from '@/game/core/remix-mark';
import { newEnemyTank } from '@/game/simulation/new-tank';
import { World } from '@/game/simulation/world';
import {
  arenaEnemy,
  arenaEnemySources,
  arenaSpawnPoint,
  type ArenaEnemySources,
} from '@/game/simulation/arena';
import {
  ARENA_EDITOR_TEST_ID,
  ARENA_SPAWN_DISTANCE,
  arenaTank,
  drivableInArena,
} from '@/game/core/arena-setup';
import { communityTanks, enemySourcesOf, type EnemySources } from '@/game/core/enemy-sources';
import { withEditedTank, withoutEditedTank } from '@/game/core/editor-play';
import { EnemySourcesScreen } from './enemy-sources-screen';
import type { Pace } from '@/game/services/slow-motion';
import { ArenaPanel } from './arena-panel';
import { AudioManager, AudioOutput } from '@/game/services/audio';
import { StageRuntime } from '@/game/services/stage-runtime';
import {
  deviceReducedMotion,
  onDeviceReducedMotionChange,
  reducedMotionOn,
} from '@/game/render/reduced-motion';
import { RenderScaleSource } from '@/game/services/render-scale';
import { WindowViewSource } from '@/game/services/window-view';
import { HudEnvironmentSource, type HudEnvironment } from '@/game/services/hud-environment';
import type { HudLayout } from '@/game/core/hud-layout';
import type { WindowView } from '@/game/core/view-geometry';
import dynamic from 'next/dynamic';
import { usePathname } from 'next/navigation';
import { DEV_TOOLS_ENABLED } from './dev-tools/enabled';
import {
  arenaKey,
  builtinIdOfKey,
  builtinTankKey,
  splitArenaKey,
  workshopReferenceOfKey,
  workshopTankKey,
  type FrameScreen,
} from '@/game/core/app-frame';
import { subscriptionOf, subscriptionOfId } from '@/game/core/subscriptions';
import type { TankPageHandlers } from './workshop/tank-page';
import type { PackHandlers } from './workshop/pack-install';
import { installedText, installedWeek, leftText, packMembers } from '@/game/core/pack-install';
import {
  WORKSHOP_TANK_GONE,
  loadWorkshopTank,
  ownVersionDesign,
} from '@/game/services/workshop-open';
import { continuesOwnTank } from '@/game/core/workshop-open';
import type { Subscription } from '@/game/core/subscriptions';
import {
  copySubscription,
  installPackProfile,
  leavePackProfile,
  markSeenProfile,
  noteLatestProfile,
  pickVersionProfile,
  subscribeProfile,
  subscriptionDesign,
  subscribedDesigns,
  subscribedEnemyDesigns,
  subscriptionDraft,
  noteLatestVersions,
  notePublishers,
  unsubscribeProfile,
  type CopyResult,
} from '@/game/services/workshop-library';
import { withLibraryLock } from '@/game/services/library-lock';
import { checkSubscriptions, keepAndTell } from '@/game/services/workshop-removed';
import { onKeptNote } from '@/game/services/kept-notes';
import { keptNotice } from '@/game/core/kept-tank';
import { usesOfDesigns } from '@/game/core/use-reports';
import { usesReporter } from '@/game/services/use-reports';
import {
  advance,
  createHistory,
  type FrameCommand,
  type FrameEvent,
  type FrameHistory,
  type FrameView,
} from '@/game/core/app-history';
import {
  currentAddress,
  currentTank,
  listenToAddress,
  pushAddress,
  replaceAddress,
} from '@/game/services/app-address';
import { UpgradeMenu } from '@/game/services/upgrade-menu';
import { WinScreen } from '@/game/services/win-screen';
import {
  applySave,
  importTank,
  loadProfile,
  loadProfileOfSlot,
  saveCreatedTankInRun,
  saveProfile,
} from '@/game/services/profile';
import { changeStoredDraft, readEditorDrafts } from '@/game/services/editor-drafts';
import { decodeArenaOpponent, encodeArenaOpponent } from '@/game/core/arena-opponent';
import {
  clearArenaOpponent,
  readArenaOpponent,
  writeArenaOpponent,
} from '@/game/services/arena-opponent';
import {
  getSelectedSlot,
  PROFILE_CHANGED,
  readProfileTanks,
  slotExpectation,
  type PlayChoice,
} from '@/game/services/profile-slots';
import { importOffer, type ImportItem } from '@/game/core/account-login';
import { account as accountApi } from '@/game/services/account-client';
import { RunKeeper, runSaves, type RunSaves } from '@/game/services/run-saves';
import { crashStore, runSaving } from '@/game/services/crash';
import { installGameLog, logLine } from '@/game/services/game-log';
import { encodeTankCode } from '@/game/services/tank-code';
import { findSavedRun, savesForNewRun, type SavedRun } from '@/game/services/continue-run';
import { restoreCheckpoint } from '@/game/simulation/checkpoint-restore';
import {
  PHOTOREAL_DEPTH_EVENT,
  isPhotorealDepth,
  photorealWanted,
} from '@/game/core/photoreal-switch';
import { photorealSwitch } from '@/game/services/photoreal-store';
import {
  adoptInRunSave,
  gatedProfileUpdate,
  gatedUses,
  linkRunToProfile,
} from '@/game/services/test-run-gate';
import { placeAtDepth } from '@/game/simulation/test-run';
import {
  defaultProfile,
  setFavorite,
  typedProfileName,
  PROFILE_NAME_MAX,
} from '@/game/core/profile-validation';
import type { UsableTank } from '@/game/simulation/usable-tanks';
import { heardVolumes, unsetKeysNotice, type SettingControl } from '@/game/core/settings-screen';
import { startLook } from '@/game/render/look';
import { menuCamera, type MenuPlace } from '@/game/render/menu-camera';
import { placeMenuScreens } from './menu-reef';
import { AssetGate } from './asset-gate';
import { LoadingAnnouncer } from './loading-screen';
import { LOADING_WORDS } from '@/game/core/loading-state';
import { FeedbackDialog, FeedbackPill } from './feedback-dialog';
import { buildInfo } from './build-info';
import type { FeedbackDetailsInput } from '@/game/core/feedback-details';
import { feedbackSettings } from '@/game/core/feedback-form';
import {
  buildLoadingReport,
  LOADING_REPORT_CATEGORY,
  LOADING_REPORT_MESSAGE,
  type LoadingReportFacts,
} from '@/game/core/loading-report';
import { profileToFile } from '@/game/core/profile-file';
import { browserFeedbackDetails } from '@/game/services/feedback-client';
import { capturedErrors, installErrorCapture } from '@/game/services/error-capture';
import {
  captureStage,
  collectFeedbackFiles,
  readRunSave,
  type FeedbackFileSet,
} from '@/game/services/feedback-files';
import { GameViewport, shownHudLayout } from './game-viewport';
import { MainStage } from './main-stage';
import { HomeMenu } from './foam-menu';
import { MainMenuMotion } from '@/game/core/main-menu';
import { GameHud } from './game-hud';
import { SettingsScreen } from './settings-screen';
import { EditorScreen } from './editor/editor-screen';
import { WorkshopScreen } from './workshop/workshop-screen';
import { usePackList } from './workshop/use-packs';
import { asksForPacks, unseenWeek } from '@/game/core/pack-seen';
import { readPacksSeen, rememberPacksSeen } from '@/game/services/pack-seen';
import { NO_FILTERS, workshopTail, type WorkshopPlace } from '@/game/core/workshop-address';
import { arenaShare } from '@/game/core/arena-share';
import { keptLibraryKeys, ownKey } from '@/game/core/library-order';
import {
  shownFavorites,
  tankIdentity,
  uniqueTanks,
  withoutSameTank,
} from '@/game/core/tank-identity';
import {
  editedLink,
  ownPublished,
  partsIdentity,
  recordPublished,
  rolesOf,
} from '@/game/core/published';
import type { WorkshopReference } from '@/game/core/workshop-reference';
import type { Published } from '@/game/services/account-publish';
import {
  SAVE_FAILED_MESSAGE,
  editorMaxTier,
  type CreatorSaveResult,
} from '@/game/simulation/editor-save';
import { CREATOR_EDIT_ERRORS } from '@/game/simulation/editor-validation';
import { initialEditorSnapshots, type EditorSnapshots } from '@/game/simulation/editor-history';
import {
  dropEditorDraft,
  editorDraftKey,
  keepEditorDraft,
  newEditorDraft,
  openEditorDraft,
  type EditorDraft,
  type EditorDrafts,
  type EditorWork,
} from '@/game/core/editor-session';
import { TankLibrary } from './tank-library';
import { ProfileClassAllowance } from '@/game/core/profile-class';
import { classLimitForLevel, firstBossBeatenForLevel, PLAYER_MAX_LEVEL } from '@/game/core/tiers';
import { removeViewerTank, sameViewerTank } from '@/game/core/viewer-storage';
import { LINK_NOT_AN_ENEMY, builtinOpponent, wrongRoleFor } from '@/game/core/link-roles';
import { VersionPicker } from './version-picker';
import { AccountDialog, AccountPill, useAccountState } from './account-layer';
import { ImportDialog } from './account-import';
import { LibrarySyncSection } from './account-library-section';
import { useLibrarySync } from './use-library-sync';
import { browserSyncStore, holdBack, type SyncHost } from '@/game/services/library-sync';
import { accountSession } from '@/game/services/account-browser';
import { UpgradePanel, SecondaryHelpPanel } from './game-panels';
import { PausePanel, type PauseControls } from './pause-panel';
import { UpgradeBackdrop } from './upgrade-backdrop';
import { WinPanel } from './win-panel';
import { Pill } from './kit/kit';
import { Dialog } from './ui';
import { refreshAll } from './kit/skins';
import { UpdateNotice } from './update-notice';
import { KeysNotice } from './keys-notice';
import { AddressNotice } from './address-notice';
import {
  mayReloadForUpdate,
  showsUpdateDialog,
  showsUpdateNotice,
  takesUpdateAtStart,
} from '@/game/core/app-update';
import { readDismissedUpdate, rememberDismissedUpdate } from '@/game/services/update-dialog-memory';
import { AppUpdate } from '@/game/services/service-worker';

/**
 * The preview developer tools, loaded only where `DEV_TOOLS_ENABLED` holds: in a production build
 * the condition folds to false and no chunk of the tools is made.
 */
const DevTools =
  // The same test as `DEV_TOOLS_ENABLED`, written out here: webpack drops the `import()` of a
  // condition it can evaluate in this very module, but not one behind another module's constant.
  process.env.NEXT_PUBLIC_BUILD_PREVIEW_PR !== '' || process.env.NODE_ENV === 'development'
    ? dynamic(() => import('./dev-tools/dev-tools'), { ssr: false })
    : null;

/** How long the menu waits for the run save before it stops holding up Play and Continue. */
const SLOW_SAVE_MS = 1000;

/** What the workshop's tank page says when a subscription did not happen (decision 101). */
function subscribeRefusal(
  status: Exclude<ReturnType<typeof subscribeProfile>['status'], 'subscribed'>,
) {
  return status === 'already'
    ? 'You are already subscribed to this tank.'
    : status === 'full'
      ? 'Your library is full. Remove a tank to make room.'
      : 'This tank cannot be read by this version of the game.';
}
type Screen = FrameScreen;
type Overlay = 'settings' | 'sources' | 'edit-choice' | 'new-game' | null;
interface EditorContext {
  initial: TankDesign;
  /** The undo history the creator takes up again; absent for a tank just opened. */
  history?: EditorSnapshots;
  /** What undo took away from that history (the new editor's redo). */
  redo?: EditorSnapshots;
  /** The session already held a draft of this tank when the editor opened. */
  resumed?: boolean;
  /** The tank last put into the creator (`EditorDraft.base`). */
  base: TankDesign;
  /** The key of the draft in the frame's editor session; null for an edit in a run. */
  draftKey: string | null;
  /**
   * The tank the editor was opened on, whose place its draft keeps: what the address names, since
   * a reload opens that tank and takes the draft up. Null for an
   * edit in a run.
   */
  slotTank: TankDesign | null;
  saveName: string;
  returnTo: Screen;
  upgrade: boolean;
  saved?: boolean;
  /**
   * The workshop id of the tank the player published from this editor (or opened as the working
   * copy of): a save writes a new library tank each time, and the link follows it (`recordPublished`),
   * so the newest save is always the next version's working copy.
   */
  publishedId?: string;
  /**
   * The id of the player's own library tank the editor was opened on (My tanks, or the address of
   * a library tank): the only tank whose published link the editor follows by an id. Absent for a
   * tank from a code, a new tank and a workshop tank (`editedLink`).
   */
  ownTank?: string;
  /** The device refused the draft when the editor was left for the arena (the new editor says so). */
  unsaved?: boolean;
  /** The key of the workshop tank the editor was opened on by its address (`?tank=<id>`), if any. */
  workshopKey?: string;
  /**
   * A Save moved the editor's place to the tank it wrote (`slotTank`): the address of that move is
   * written over the entry, not pushed on top of it (`FrameView.moved`).
   */
  moved?: boolean;
  /**
   * The tank the last Save wrote (outside a run). The editor that comes back from the arena on that
   * very build is still saved (`EditorScreen`'s `savedBuild`), so a further Save writes no copy.
   */
  savedTank?: TankDesign;
  /**
   * Opened as an unsaved copy of a tank that is not the library's (`editAsDraft`: a pasted code, a
   * workshop tank): a save is then the address's tank.
   */
  draftCopy?: boolean;
}
interface UpgradeContext {
  menu: UpgradeMenu;
  world: World;
  automatic: boolean;
  /** Every tank the player can use when the menu opened, and the ones the run suggests. */
  tanks: UsableTank[];
  suggested: TankDesign[];
}
/** What a link to a tank says when the library does not have it (the notice offers the workshop). */
const TANK_NOT_FOUND =
  'This tank is not in your library, so the link opens a new tank. The workshop may have it.';
const TANK_NOT_DRIVABLE =
  'This tank is an enemy tank and cannot be driven. The arena opens with the tank you used last.';
export default function GameShell() {
  // The frame's editor session (`core/editor-session.ts`): unsaved drafts of the loaded profile,
  // kept on the device too (`services/editor-drafts.ts`). A ref: nothing is drawn from it before
  // the editor is opened again.
  const drafts = useRef<EditorDrafts>({});
  /** Drafts whose tank was saved or deleted, still on the device until the profile write lands. */
  const endedDrafts = useRef<string[]>([]);
  const [pack, setPack] = useState<AssetPack | null>(null),
    [profile, setProfile] = useState<Profile | null>(null),
    [screen, setScreen] = useState<Screen>('menu'),
    [overlay, setOverlay] = useState<Overlay>(null),
    [world, setWorld] = useState<World | null>(null),
    [, setRevision] = useState(0),
    [continueRun, setContinueRun] = useState(false),
    // The enemy sources the open "Enemy sources" screen shows; the profile keeps them at Play.
    [sourcesDraft, setSourcesDraft] = useState<EnemySources | null>(null),
    [editor, setEditor] = useState<EditorContext | null>(null),
    [storageError, setStorageError] = useState(false),
    [audio, setAudio] = useState<AudioManager | null>(null);
  const [musicRequest, setMusicRequest] = useState<{ mode: 'menu' | 'game' }>({ mode: 'menu' });
  // The test arena's slow motion; every visit starts at the normal pace.
  const [pace, setPace] = useState<Pace>(1);
  // While a touch stick is held the arena's panel folds out of the way.
  const [stickHeld, setStickHeld] = useState(false);
  // The tank a caller asked the arena to drive, for that one visit; null: the last-used one.
  const [arenaChoice, setArenaChoice] = useState<TankDesign | null>(null);
  // Where in the workshop the player is (the tail of `/workshop`, null: the list). The frame
  // carries it beside the area, so Back and Forward move between its places.
  const [workshopPlace, setWorkshopPlace] = useState<string | null>(null);
  // Where the workshop's own Back button leads: to the menu, or to My tanks when it was opened there.
  const [workshopFrom, setWorkshopFrom] = useState<'menu' | 'library'>('menu');
  // "Play now" on a workshop tank (plan row G13): the tank is subscribed to, then a run starts with
  // the enemy sources used last, once the profile holds the subscription (the run copies the
  // profile's tanks as they are, so the new tank must be in them before it begins). `replace`: the
  // run takes a saved run's place, which the player has said yes to.
  // `session`: the profile session it was asked in; another session never starts it.
  const [playNow, setPlayNow] = useState<{
    id: string;
    replace: boolean;
    session: number;
  } | null>(null);
  // The key of the workshop tank the arena was opened on by its address (`?tank=<id>`), for the
  // address to keep naming it; null for any other visit. `openToken` moves on every screen change,
  // so an answer of the workshop that comes in after the player went elsewhere is dropped.
  const [arenaTankKey, setArenaTankKey] = useState<string | null>(null);
  // The key of the workshop tank the arena stands in the field as the opponent, which the address
  // names (`enemy=<id>`, decision 3): a link to the arena, or "Fight it" on a tank's page. It is
  // let go of when the field is started over; null for any other visit.
  const [arenaEnemyKey, setArenaEnemyKey] = useState<string | null>(null);
  // Set when "Spawn enemy" changed the opponent the address names: that is no new place for Back
  // to come to, so the history entry is rewritten (read once by the effect that feeds the frame).
  const opponentSpawned = useRef(false);
  const openToken = useRef(0);
  // The token of the workshop tank an address is being opened on (0: none). The frame's history
  // gets no screen commit while it is set: a commit of the screen the player came from would be
  // taken for the area change the address asked for, and push that screen's address over the link.
  const loading = useRef(0);
  // The subscribed tank whose version picker is open over the library (null: none).
  const [pickingId, setPickingId] = useState<string | null>(null);
  // The account dialog (login, log out). The session asks the API who is logged in only for a
  // player who logged in on this device, so a game that never logs in makes no call.
  const [accountOpen, setAccountOpen] = useState(false);
  // The Feedback dialog, with the game details as they were when it opened and its files, still
  // being made (docs/feedback-plan.md).
  const [feedback, setFeedback] = useState<{
    details: FeedbackDetailsInput;
    files: Promise<FeedbackFileSet>;
    /** From the performance panel's Send (preview developer tools). */
    performance?: { message: string; file: Blob };
    /**
     * A report about loading, opened from the start screen (photoreal-only spec, section 3): it
     * needs no profile and no game, and opens pre-filled with everything shown ("Show everything").
     */
    loading?: boolean;
  } | null>(null);
  // The errors a report carries are caught from the start, once per page (plan, section 5).
  useEffect(() => {
    installErrorCapture();
    installGameLog();
  }, []);
  const account = useMemo(() => accountSession(), []);
  const accountView = useAccountState(account);
  // The tanks of this device offered to a brand-new account (decision 14), once, right after the
  // login that made it came back. Never for a returning login or a page load that was no return.
  const [importItems, setImportItems] = useState<ImportItem[] | null>(null);
  // Bumped by the library's "Sync now", for a pass of the library sync at once.
  const [syncNow, setSyncNow] = useState(0);
  useEffect(() => {
    let alive = true;
    // Looked at when the login is known: right after the first look, and again after a "Try
    // again" that comes back later (the API was down on the return).
    const offerFresh = () => {
      if (!alive) return;
      const fresh = account.takeFresh();
      if (!fresh?.created) return;
      const offer = importOffer(readProfileTanks(), fresh.name);
      if (offer.length > 0) setImportItems(offer);
    };
    const unsubscribe = account.subscribe(offerFresh);
    void account.start().then(offerFresh);
    return () => {
      alive = false;
      unsubscribe();
    };
  }, [account]);
  const startedProfile = useRef<Profile | null>(null);
  // The enemy tank a test from the editor fights, for that one visit (it is in the arena's
  // opponent list for good); `opponentToPlace` is whether it is still to be put in the field.
  const [arenaOpponent, setArenaOpponent] = useState<TankDesign | null>(null);
  const opponentToPlace = useRef(false);
  // The tank entered from a code that stands in the field as that opponent, as it was entered: the
  // device holds it as a draft, and the address names it by its id (`shownTank`).
  const [arenaPasted, setArenaPasted] = useState<TankDesign | null>(null);
  /** The arena's spawn list by source, as it was when its World began. */
  const [arenaEnemies, setArenaEnemies] = useState<ArenaEnemySources | undefined>();
  // The editor a test in the arena started from: leaving the arena returns to it, with its work.
  const arenaReturn = useRef<EditorContext | null>(null);
  // The editor a quick-play run started from (F7): leaving the run returns to it, with its work.
  // `runExtra` is the tank being edited, which that one run holds beside the library's tanks
  // without it being saved (null for any other run).
  const runReturn = useRef<EditorContext | null>(null);
  const runExtra = useRef<TankDesign | null>(null);
  // Whether the device refused the latest draft the editor handed on.
  const draftRefused = useRef(false);
  // The arena's two switches across a restart, read by the next World; null otherwise.
  const arenaSwitches = useRef<{ invulnerable: boolean; enemyFire: boolean } | null>(null);
  // A run and the test arena are both a world on the stage, at the draw size.
  const inPlay = screen === 'game' || screen === 'arena';
  // The reef behind the menus (decision 296), in the photoreal look. Still where something covers it:
  // a world on the stage (which needs the graphics context) and the editor's own sand.
  const menuReef =
    pack && profile?.settings.look === 'new' && startLook.backdrop
      ? inPlay || screen === 'creator'
        ? 'still'
        : 'live'
      : null;
  // Where the camera is in that reef: every menu screen has a spot of its own.
  const menuPlace: MenuPlace =
    screen === 'library'
      ? 'tanks'
      : screen === 'workshop'
        ? 'workshop'
        : screen !== 'menu' || overlay === null
          ? 'home'
          : overlay === 'settings'
            ? 'settings'
            : 'enemies';
  // In the commit that shows the screen, so that it is never seen where it will end up.
  useLayoutEffect(() => {
    menuCamera.go(menuPlace, performance.now());
    placeMenuScreens();
  }, [menuPlace]);
  // Home stays on until the camera has left it behind, with what it knew of the saved run: that is
  // forgotten in the step that leaves home, and its buttons would change on their way out.
  const [leavingHome, setLeavingHome] = useState<SavedRun['status'] | 'unknown' | null>(null);
  useEffect(() => {
    if (leavingHome === null) return;
    const gone = setTimeout(() => setLeavingHome(null), menuCamera.left(performance.now()));
    return () => clearTimeout(gone);
  }, [leavingHome]);
  /** Opens the Feedback dialog from the menu or the pause panel; a run stays paused under it. */
  const openFeedback = (performance?: { message: string; file: Blob }) => {
    if (!profile) return;
    const files = gameFiles();
    setFeedback({ details: gameDetails(), files, performance });
  };
  /**
   * The picture, the save and the run of a report. The picture first, in this very task
   * (docs/feedback-plan.md, section 7): the game's picture as it stands, behind pause the one held
   * at the moment of pausing, never the dialog over it. A lost graphics context leaves the game's
   * canvas blank: no picture rather than the background alone passed off as the game's (decision
   * 130: `failed`), unless the report may take the frozen copy that lies over it (a crash).
   */
  const gameFiles = (frozen = false) => {
    const presented =
      (frozen && !!stageSpace.current?.querySelector('.frozen-picture')) || stage.presentPicture();
    const picture = !presented
      ? ({ leftOut: 'failed' } as const)
      : stageSpace.current
        ? captureStage(stageSpace.current)
        : ({ leftOut: 'none' } as const);
    const slot = getSelectedSlot();
    // The save and the run checkpoint, zipped while the player writes (section 6). A file left
    // out keeps its reason for the game details (decision 130).
    return collectFeedbackFiles({
      picture,
      profile: profile ? { text: profileToFile(profile) } : { leftOut: 'none' },
      run: slot === null ? { leftOut: 'none' } : readRunSave(slot),
    });
  };
  /** The game details of a report, as they are now. */
  const gameDetails = (): FeedbackDetailsInput => {
    const slot = getSelectedSlot();
    const browser = browserFeedbackDetails();
    const running = inPlay ? world : null;
    return {
      build: buildInfo(),
      page: {
        address: browser.address,
        area: running ? (running.arena ? 'arena' : 'game') : pack ? 'menu' : 'start',
      },
      device: browser.device,
      screen: browser.screen,
      settings: profile ? feedbackSettings(profile.settings) : undefined,
      run: running
        ? {
            mode: running.mode,
            level: running.progression.level,
            growth: running.growth,
            health: running.player.life,
            mapPosition: { x: running.mapPosition.col, y: running.mapPosition.row },
            frames: running.stats.frames,
            kills: running.stats.kills,
            paused: running.mode === 'paused',
          }
        : undefined,
      profile: profile ? { slot: slot ?? undefined, formatVersion: profile.version } : undefined,
      // The last console errors and unhandled errors, as they are now (plan, section 5).
      errors: capturedErrors(),
    };
  };
  /**
   * Opens the report form from the start screen's "Report a problem" (decision 280). The game has
   * not started: there is no profile, picture or run, so the settings are read from the saved
   * profile without starting it, and the files are listed as not sent. Nothing is sent here.
   */
  const openLoadingReport = (facts: LoadingReportFacts) => {
    const browser = browserFeedbackDetails();
    const details = buildLoadingReport(facts, {
      build: buildInfo(),
      address: browser.address,
      device: browser.device,
      screen: browser.screen,
      settings: feedbackSettings(loadProfile().settings),
      errors: capturedErrors(),
    });
    const files = collectFeedbackFiles({
      picture: { leftOut: 'none' },
      profile: { leftOut: 'none' },
      run: { leftOut: 'none' },
    });
    setFeedback({ details, files, loading: true });
  };
  const [upgrade, setUpgrade] = useState<UpgradeContext | null>(null);
  const upgradeRef = useRef<UpgradeContext | null>(null);
  const pauseControls = useRef<PauseControls>(null);
  const [pauseInfo, setPauseInfo] = useState(false);
  const [pauseHint, setPauseHint] = useState(false);
  const [win, setWin] = useState<WinScreen | null>(null);
  const winRef = useRef<WinScreen | null>(null);
  const [stage] = useState(() => new StageRuntime());
  // A browser lets it sound from the first gesture on: the menu's music starts at the first press.
  const [audioOutput] = useState(() => new AudioOutput());
  useEffect(() => () => audioOutput.dispose(), [audioOutput]);
  const [renderScale] = useState(() => new RenderScaleSource());
  // The view of the window: everything that draws or aims reads it from here. The CSS scale the
  // stage is laid out at is the view's, and it reaches the render scale first (this listener is
  // the first to subscribe), so the canvases that redraw for a new view already know it.
  const [views] = useState(() => {
    const source = new WindowViewSource();
    source.subscribe((view) => renderScale.setCssScale(view.drawSize));
    return source;
  });
  const [hudEnvironment] = useState(() => new HudEnvironmentSource());
  // Session-only: the page starts with a new allowance.
  const [profileClass] = useState(() => new ProfileClassAllowance());
  // The photoreal switch, read once at boot (docs/photoreal-test-spec.md, section 12). Only the
  // developer's test mode (`?photoreal=1`) makes every run a test run: nothing of it is saved, and a
  // depth in the address places the first run there. In `auto` photoreal is just the New look.
  const [photoreal] = useState(photorealSwitch);
  const testMode = photoreal.mode === 'test';
  const pendingDepth = useRef(testMode ? photoreal.depth : null);
  // The world whose first frame is up: where photoreal is wanted its HUD shows from then on, not
  // before (the player sees the menu, then photoreal with its HUD; never the HUD over the old look).
  // The viewport reports the first picture in every case, so a fallback releases the HUD too.
  const [framedWorld, setFramedWorld] = useState<World | null>(null);
  // Which Play the profile in state belongs to. Everything that changes the profile later (a tank
  // file read after a slow disk, a world's progression callback) remembers the session it started
  // in and is ignored once that session is over: it must not reach another one.
  const [session, setSession] = useState(0);
  const liveSession = useRef(0);
  // The tanks of the loaded profile, for the address's `?tank=local:<id>`: set when Play loads the
  // profile, before the state that holds it is drawn.
  const library = useRef<TankDesign[]>([]);
  // What a link to a tank of the library found: the tank is not there (or not for this screen).
  // A tank that is gone or not on this device offers the workshop (plan, "Removed or missing tanks").
  // `place` is the screen it was raised for: the notice that offers the workshop goes when the
  // player leaves that screen, so the button never acts on a screen it knows nothing about.
  const [addressNotice, setAddressNoticeState] = useState<{
    text: string;
    workshop: boolean;
    place?: Screen;
  }>({ text: '', workshop: false });
  const setAddressNotice = (text: string, workshop = false, place?: Screen) =>
    setAddressNoticeState({ text, workshop, place });
  const noticeSeenOn = useRef<object | null>(null);
  useEffect(() => {
    if (!addressNotice.place) return;
    if (screen === addressNotice.place) noticeSeenOn.current = addressNotice;
    else if (noticeSeenOn.current === addressNotice) {
      noticeSeenOn.current = null;
      setAddressNoticeState({ text: '', workshop: false });
    }
  }, [screen, addressNotice]);
  // Play started without being able to write the profile: changes may not be saved.
  const [startUnsaved, setStartUnsaved] = useState(false);
  const [menuMotion, setMenuMotion] = useState(() => new MainMenuMotion());
  const menuOverlay = useRef<HTMLFieldSetElement>(null);
  const shell = useRef<HTMLElement>(null),
    fitProbe = useRef<HTMLDivElement>(null),
    stageSpace = useRef<HTMLDivElement>(null),
    startingWorld = useRef<World | null>(null);
  // The slot the profile in state is played from (null: an in-memory profile, whose runs are not
  // saved), and the saving of the current run.
  const slot = useRef<number | null>(null),
    keeper = useRef<RunKeeper | null>(null);
  useEffect(() => (world ? keeper.current?.watch(stage) : undefined), [world, stage]);
  // What the crash pop-up asks of the game's page part (`services/crash`), as it is by then.
  const crashReads = useRef({ gameFiles, gameDetails, world: inPlay ? world : null });
  useLayoutEffect(() => {
    crashReads.current = { gameFiles, gameDetails, world: inPlay ? world : null };
  });
  useLayoutEffect(
    () =>
      crashStore.shell({
        stepRunning: () => stage.inRule,
        ...runSaving(() => keeper.current),
        facts: () => {
          const { gameDetails, world } = crashReads.current;
          return {
            details: gameDetails(),
            randomState: world?.keptDraws.rng,
            tankCode: world ? encodeTankCode(world.player.design) : undefined,
          };
        },
        files: () => crashReads.current.gameFiles(true),
      }),
    [stage],
  );
  useEffect(() => logLine(`screen: ${screen}`), [screen]);
  // A run that has ended is not kept: the framed world would hold its whole arena cache.
  useEffect(() => {
    if (!world) setFramedWorld(null);
  }, [world]);
  // Whether the menu has a run to continue; `lookup` is the answer on its way.
  const [savedRun, setSavedRun] = useState<SavedRun['status'] | 'unknown'>('unknown');
  const lookup = useRef<Promise<SavedRun> | null>(null);
  // Continue is reading the save again: the menu takes no other press meanwhile.
  const resuming = useRef(false);
  // New game was confirmed: the run that starts replaces the save.
  const replaceSave = useRef(false);
  // The run in play writes no run save: the player is told for as long as it goes on.
  const [runUnsaved, setRunUnsaved] = useState(false);
  // A continued run draws its offers from the library in its save, until the player's changes.
  const savedLibrary = useRef<{
    world: World;
    tanks: TankDesign[];
    subscribed: TankDesign[];
  } | null>(null);
  const shownScreen = useRef<Screen>(screen);
  useLayoutEffect(() => {
    shownScreen.current = screen;
  }, [screen]);
  /** The run to continue in the profile's slot. */
  const findRun = (profileId: string) =>
    slot.current === null
      ? Promise.resolve<SavedRun>({ status: 'none' })
      : findSavedRun(slot.current, profileId);
  // Asked again each time the menu comes back: a run may have been saved since.
  const menuFor = pack && screen === 'menu' ? profile?.id : undefined;
  useEffect(() => {
    if (menuFor === undefined) return;
    let current = true;
    lookup.current = findRun(menuFor);
    void lookup.current.then((found) => {
      if (current) setSavedRun(found.status);
    });
    // A slow store shows no save, so Play is not held up; its writes still wait for the answer.
    const slow = setTimeout(
      () => setSavedRun((known) => (known === 'unknown' ? 'keep' : known)),
      SLOW_SAVE_MS,
    );
    return () => {
      current = false;
      clearTimeout(slow);
      lookup.current = null;
      setSavedRun('unknown');
    };
  }, [menuFor, session]);
  const refresh = useCallback(() => setRevision((r) => r + 1), []);
  // The developer cheats are refused unless the shell allows them, and only a preview or dev build does.
  useEffect(() => {
    if (world) world.devTools = DEV_TOOLS_ENABLED;
  }, [world]);
  // The offline worker, and whether a newer version of the game is ready.
  const [appUpdate] = useState(() => new AppUpdate());
  useEffect(() => appUpdate.start(), [appUpdate]);
  const subscribeUpdate = useCallback(
    (onChange: () => void) => appUpdate.subscribe(onChange),
    [appUpdate],
  );
  // '' while nothing is ready; otherwise '#' and the offered build, which is not known at first.
  const updateKey = useSyncExternalStore(
    subscribeUpdate,
    () => (appUpdate.ready ? `#${appUpdate.version}` : ''),
    () => '',
  );
  // The failed rounds of a loading screen that is stuck, 0 while it is not (`AssetGate`).
  const [startStuck, setStartStuck] = useState(0);
  // What the loading screen has a screen reader say.
  const [said, setSaid] = useState({ words: '', repeat: 0 });
  const sayLoading = useCallback((words: string, repeat: number) => setSaid({ words, repeat }), []);
  const updateReady = updateKey !== '';
  const updateVersion = updateKey.slice(1);
  // The version whose dialog was dismissed; read after mount, so that the server's page matches.
  const [dismissedUpdate, setDismissedUpdate] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    setDismissedUpdate(readDismissedUpdate());
    // A dismissal in another tab counts here too.
    const sync = () => setDismissedUpdate(readDismissedUpdate());
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, []);
  function dismissUpdate() {
    // Only a known version is remembered; without one only the corner notice is offered.
    if (!updateVersion) return;
    rememberDismissedUpdate(updateVersion);
    setDismissedUpdate(updateVersion);
  }
  useEffect(() => {
    // The start screen draws with the efficiency setting of the profile that will be preselected.
    // The game loads its profile when Play is pressed (`startProfile`).
    stage.background.efficient = loadProfile().settings.efficient;
  }, [stage]);
  // The look of the background (menu, editor and run alike): the start screen's profile first, the
  // played profile's once there is one.
  const stageLook = useRef<Look>(DEFAULT_SETTINGS.look);
  useEffect(() => {
    stageLook.current = loadProfile().settings.look;
    stage.look = () => stageLook.current;
    return () => {
      stage.look = () => DEFAULT_SETTINGS.look;
    };
  }, [stage]);
  const profileLook = profile?.settings.look;
  useEffect(() => {
    if (profileLook) stageLook.current = profileLook;
  }, [profileLook]);
  useEffect(() => {
    // Cancels every right-click the page gets to see. Firefox's Shift + right-click opens its
    // native menu without a `contextmenu` event, so the browser still owns that one.
    const block = (event: Event) => event.preventDefault();
    document.addEventListener('contextmenu', block);
    return () => document.removeEventListener('contextmenu', block);
  }, []);
  useLayoutEffect(() => {
    // The stylesheet already laid the stage out for the first paint (`.site-shell`, `--stage-fit`),
    // with the device's draw size from its media query. The view takes over from here: it reads
    // the draw size from the stylesheet and watches the window, and the probe (whose width follows
    // `--stage-fit`) tells it of every change of the scale: the draw size, the phone media query.
    const element = shell.current;
    if (!element) return;
    views.attach(element, fitProbe.current ?? undefined, stageSpace.current ?? undefined);
    return () => views.dispose();
  }, [views]);
  // The game is laid out at exactly the draw size, every other screen at min(draw size, fit). This
  // runs in the same commit as the screen change, before the next paint: no frame shows the old
  // scale, and the canvases are told the new view at once.
  useLayoutEffect(() => {
    views.setMode(inPlay ? 'game' : 'fixed');
  }, [views, inPlay]);
  // A draw size chosen in the settings is on the shell once this commit is in: the view reads it
  // at once, without waiting for the resize observer.
  const chosenDrawSize = profile?.settings.drawSize;
  useLayoutEffect(() => {
    views.refresh();
    refreshAll();
  }, [views, chosenDrawSize]);
  // The look is on the page, so the menu and HUD styles can follow it (`html[data-look='new']`).
  // Before Play loads the profile into state, the stored one decides, so the menu and its dialogs
  // already wear the look the player chose.
  const chosenLook = profile?.settings.look;
  useLayoutEffect(() => {
    document.documentElement.dataset.look = chosenLook ?? loadProfile().settings.look;
    return () => {
      delete document.documentElement.dataset.look;
    };
  }, [chosenLook]);
  // Reduced motion is on the page too: the player's choice, else the device's, live (decision 150).
  const chosenReducedMotion = profile?.settings.reducedMotion;
  useLayoutEffect(() => {
    if (chosenReducedMotion === undefined) return;
    const set = (device: boolean) => {
      document.documentElement.dataset.reducedMotion = reducedMotionOn(
        { reducedMotion: chosenReducedMotion },
        device,
      )
        ? 'on'
        : 'off';
    };
    set(deviceReducedMotion());
    const stop = onDeviceReducedMotionChange(set);
    return () => {
      stop();
      delete document.documentElement.dataset.reducedMotion;
    };
  }, [chosenReducedMotion]);
  const subscribeViews = useCallback((onChange: () => void) => views.subscribe(onChange), [views]);
  const subscribeDevice = useCallback(
    (onChange: () => void) => hudEnvironment.subscribe(onChange),
    [hudEnvironment],
  );
  useLayoutEffect(() => {
    const element = shell.current;
    if (!element) return;
    hudEnvironment.attach(element);
    return () => hudEnvironment.dispose();
  }, [hudEnvironment]);
  useEffect(() => {
    renderScale.start();
    return () => renderScale.dispose();
  }, [renderScale]);
  useEffect(() => {
    if (!pack) {
      setAudio(null);
      return;
    }
    const manager = new AudioManager(stage, audioOutput);
    setAudio(manager);
    return () => {
      manager.dispose();
    };
  }, [pack, stage, audioOutput]);
  useEffect(() => {
    if (profile) {
      const { sound, music } = heardVolumes(profile.settings);
      audio?.setVolumes(sound, music);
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
  // The subscribed tanks as designs, at the versions held: choices of the upgrade menu when their
  // role is the player's (G13), and enemies of a run when their source is on and their role is the
  // enemy's. A tank for both roles is both (decision 160).
  const subscribed = useMemo(
    () => subscribedDesigns(profile?.subscriptions ?? []),
    [profile?.subscriptions],
  );
  // The same tank held twice is shown, and played, once (decision 179): the copy the library shows.
  const keptKeys = useMemo(
    () =>
      keptLibraryKeys({
        tanks: profile?.tanks ?? [],
        subscriptions: profile?.subscriptions ?? [],
        libraryChanged: profile?.libraryChanged ?? {},
      }),
    [profile?.tanks, profile?.subscriptions, profile?.libraryChanged],
  );
  const keptTanks = useMemo(
    () => (profile?.tanks ?? []).filter((tank) => keptKeys.has(ownKey(tank.id))),
    [profile?.tanks, keptKeys],
  );
  // A subscribed design's id is its library key (`subscriptionTankId`, `subscribedKey`).
  const keptSubscribed = useMemo(
    () => subscribed.filter((design) => keptKeys.has(design.id)),
    [subscribed, keptKeys],
  );
  // Every tank the player holds, hidden copies too, so a favourite on one maps to the shown copy.
  const heldTanks = useMemo(
    () => [...AVATARS, ...(profile?.tanks ?? []), ...subscribed],
    [profile?.tanks, subscribed],
  );
  const favoriteTanks = profile?.favoriteTanks;
  // The favourites of the upgrade menu: the ones on the tanks it lists (decision 179).
  const upgradeTanks = upgrade?.tanks;
  const upgradeFavorites = useMemo(
    () =>
      favoriteTanks && upgradeTanks
        ? shownFavorites(
            favoriteTanks,
            heldTanks,
            upgradeTanks.map((usable) => usable.tank),
          )
        : [],
    [favoriteTanks, heldTanks, upgradeTanks],
  );
  // The upgrade screen's Suggested draw reads the favorites; no rule does.
  const shownFavoriteIds = useMemo(
    () =>
      favoriteTanks
        ? shownFavorites(favoriteTanks, heldTanks, [...AVATARS, ...keptTanks, ...keptSubscribed])
        : undefined,
    [favoriteTanks, heldTanks, keptTanks, keptSubscribed],
  );
  useEffect(() => {
    if (world && shownFavoriteIds)
      world.command({ type: 'set-favorite-tanks', ids: shownFavoriteIds });
  }, [world, shownFavoriteIds]);
  // The enemy tanks split in two sources (decision 173): the ones the player chose, and the ones
  // that still carry the weekly pack's mark. A kept or version-picked tank counts as chosen.
  const subscribedEnemies = useMemo(
    () => subscribedEnemyDesigns(profile?.subscriptions ?? [], 'chosen'),
    [profile?.subscriptions],
  );
  const weeklyEnemies = useMemo(
    () => subscribedEnemyDesigns(profile?.subscriptions ?? [], 'pack'),
    [profile?.subscriptions],
  );
  useEffect(() => {
    // The profile library stays live while the editor child is open.
    const kept = savedLibrary.current;
    if (
      world &&
      profile &&
      !(kept?.world === world && kept.tanks === keptTanks && kept.subscribed === keptSubscribed)
    )
      world.command({
        type: 'set-avatar-library',
        // The player's own tanks and the subscribed ones whose role is the player's (G13), the
        // copy the library shows of each (decision 179); the identity check is a safety net for
        // the edited tank.
        designs: uniqueTanks(
          [
            ...withEditedTank(keptTanks, runExtra.current),
            ...withoutEditedTank(keptSubscribed, runExtra.current),
          ],
          tankIdentity,
        ).filter((tank) => tank.avatar),
      });
  }, [world, keptTanks, keptSubscribed]);
  /**
   * The one gate of the photoreal test (docs/photoreal-test-spec.md): what a run itself would write
   * to the profile, the device or the workshop is dropped while the switch is on. Settings and
   * changes the player makes on purpose outside a run (tanks, account, subscriptions) are not runs.
   */
  const runProfileUpdate = gatedProfileUpdate(testMode, (update) => updateProfile(update));
  /** Workshop use counts of a run (G9): sent normally, nothing while the switch is on. */
  const runUses = gatedUses(testMode, usesReporter);
  /** Saves the profile and shows whether the browser took it. */
  function persist(next: Profile): boolean {
    const saved = saveProfile(next);
    setStorageError(!saved);
    if (saved) setStartUnsaved(false);
    // The tanks this write holds no longer need their drafts on the device.
    if (saved) {
      const ended = endedDrafts.current.splice(0);
      for (const key of ended) changeDeviceDraft(key, null);
    }
    return saved;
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
  /**
   * "Your name" in the account window (decision 171): the profile's name, which is the author of
   * the tanks built from now on (decision 157). It is not the public handle (decision 121).
   * Answers with the reason when the name is not one.
   */
  function renameProfile(name: string): string | null {
    const typed = typedProfileName(name);
    if (typed === null) return `A name has 1 to ${PROFILE_NAME_MAX} characters.`;
    updateProfile((p) => ({ ...p, name: typed }));
    return null;
  }
  // The library sync (decision 168) reads and changes the profile at once, between its calls to the
  // account, so it keeps its own view of the latest profile (a change made through `updateProfile`
  // shows in it before the next draw). A pass of an earlier session changes nothing (`updateProfile`).
  const latestProfile = useRef<Profile | null>(null);
  useEffect(() => {
    latestProfile.current = profile;
  }, [profile]);
  const updater = useRef(updateProfile);
  const draftEnder = useRef(endDraft);
  useEffect(() => {
    updater.current = updateProfile;
    draftEnder.current = endDraft;
  });
  const syncHost = useMemo<SyncHost>(
    () => ({
      profile: () => latestProfile.current ?? defaultProfile(),
      apply: (change) => {
        const base = latestProfile.current ?? defaultProfile();
        const next = change(base);
        latestProfile.current = next;
        // Against the profile as it is when the update runs: a change the player made in the same
        // frame is not put back (the sync's changes are each one tank's, so they apply to any).
        updater.current((live) => (live === base ? next : change(live)));
      },
      deleted: (tank) => draftEnder.current(editorDraftKey(tank)),
    }),
    [],
  );
  const librarySync = useLibrarySync({
    client: accountApi(),
    accountId: accountView.state.status === 'in' ? accountView.state.account.id : null,
    // The import offer for a new account decides first what goes up.
    paused: importItems !== null,
    profile,
    host: syncHost,
    syncNow,
  });
  function showScreen(next: Screen) {
    openToken.current += 1;
    loading.current = 0;
    setPickingId(null);
    // Nothing of an arena is kept: leaving it drops its World, and the next visit makes another.
    if (screen === 'arena' && next !== 'arena') {
      // Back and Forward can leave with the pause screen's settings open: they close with it.
      if (overlay === 'settings' && profile) persist(profile);
      setOverlay(null);
      setWorld(null);
      setArenaChoice(null);
      setArenaTankKey(null);
      setArenaEnemyKey(null);
      setArenaOpponent(null);
      setArenaPasted(null);
      // The arena is left: a reload of the next one finds no opponent.
      clearArenaOpponent();
      opponentToPlace.current = false;
      arenaReturn.current = null;
      arenaSwitches.current = null;
      setMusicRequest({ mode: 'menu' });
    }
    if (next === 'menu' && screen !== 'menu' && profile) {
      setMenuMotion(new MainMenuMotion());
      setMusicRequest({ mode: 'menu' });
    }
    setLeavingHome(
      screen === 'menu' && (next === 'library' || next === 'workshop') && menuCamera.flies
        ? savedRun
        : null,
    );
    setScreen(next);
  }
  /**
   * The workshop's list, from the notice of a tank that is gone or not on this device (plan,
   * "Removed or missing tanks"). The editor it was raised for is left as any other way out leaves
   * it (its work stays the draft it is), and the arena's field is dropped by `showScreen`.
   */
  function openWorkshopFromNotice() {
    setAddressNotice('');
    if (editor) {
      editorLeft.current = true;
      setEditor(null);
    }
    openWorkshopFrom('menu');
  }
  /**
   * A subscribed card's author name in My tanks (decision 119): the workshop opens on that
   * publisher's page, and Back leads to My tanks.
   */
  function openPublisherFromLibrary(publisher: { id: string; handle: string | null }) {
    setWorkshopFrom('library');
    setWorkshopPlace(
      workshopTail({
        page: 'publisher',
        id: publisher.id,
        name: publisher.handle,
        filters: NO_FILTERS,
      }),
    );
    showScreen('workshop');
  }
  /** The workshop's list, opened from the menu or from My tanks (decision 150). */
  function openWorkshopFrom(from: 'menu' | 'library') {
    setWorkshopFrom(from);
    setWorkshopPlace(null);
    showScreen('workshop');
  }
  function settingsChange(settings: Settings, control?: SettingControl) {
    if (control === 'efficiency') stage.background.efficient = settings.efficient;
    // Efficiency, the look and reduced motion save the game data at once. Normal settings stay live
    // until the settings close (or another save); a chosen draw size saves immediately.
    updateProfile(
      (p) => ({ ...p, settings }),
      control === 'efficiency' ||
        control === 'look' ||
        control === 'reducedMotion' ||
        settings.drawSize !== profile?.settings.drawSize,
    );
  }
  useEffect(() => {
    if (!playNow || !profile) return;
    // A press that was overtaken (another profile session) starts nothing.
    if (playNow.session !== liveSession.current) return setPlayNow(null);
    if (!subscriptionOfId(profile.subscriptions, playNow.id)) return;
    setPlayNow(null);
    // A run begins as the basic tank, with the enemy sources the profile used last (quick play).
    beginRun(profile.enemySources, [], playNow.replace, true);
  }, [playNow, profile]);
  // A press that is still waiting when the player leaves the workshop starts nothing (a library
  // that filled up meanwhile leaves it waiting for a subscription that never comes).
  useEffect(() => {
    if (screen !== 'workshop') setPlayNow(null);
  }, [screen]);
  function startRun() {
    if (!profile) return;
    const replace = replaceSave.current;
    replaceSave.current = false;
    // The choice of the dialog becomes the profile's last-used one only when the run starts.
    const sources = sourcesDraft ?? profile.enemySources;
    runProfileUpdate((p) => ({ ...p, enemySources: sources }));
    beginRun(sources, continueRun ? profile.progression : [], replace, true);
  }
  /**
   * Starts a run at the start field: `history` is the player's tank of each level reached so far.
   * `replace` takes the old run save's place; without it that save is left as it is. The enemy
   * sources are the run's for good: the world copies them and its save keeps them. A run that
   * `counts` is a new one: the workshop tanks of its enemy sources are counted as used (G9). The
   * restart after a game update goes on with the run it replaces and counts nothing. `edited`: the
   * tank of the editor a quick play was started from, which this run holds as if it were in the
   * library (it is not saved).
   */
  function beginRun(
    sources: EnemySources,
    history: TankDesign[],
    replace: boolean,
    counts = false,
    edited: TankDesign | null = null,
  ) {
    if (!profile) return;
    runExtra.current = edited;
    const tanks = withEditedTank(profile.tanks, edited);
    // The designs are copied into the run: a version picked later does not change it (G13).
    const localTanks = communityTanks(
      sources,
      tanks,
      withoutEditedTank(subscribedEnemies, edited),
      withoutEditedTank(weeklyEnemies, edited),
    );
    setRunUnsaved(false);
    const at = liveSession.current;
    const saves =
      slot.current === null || testMode
        ? null
        : savesForNewRun(slot.current, profile.id, {
            replace,
            answer: lookup.current ?? findRun(profile.id),
            onSkip: () => {
              if (at === liveSession.current) setRunUnsaved(true);
            },
          });
    const make = () =>
      new World(
        localTanks,
        history,
        undefined,
        stage.effects,
        profileClass,
        // The same tank held twice is listed once, the own one first (docs/decisions.md 179).
        uniqueTanks(
          [...withEditedTank(keptTanks, edited), ...withoutEditedTank(keptSubscribed, edited)],
          tankIdentity,
        ).filter((tank) => tank.avatar),
        undefined,
        profile.secondaryHelpSeen,
        false,
        sources,
        { journey: testMode, testRun: testMode },
      );
    let run = make();
    // `?depth=` of the photoreal test: the first run starts at that depth, once. A jump that did
    // not land leaves a half-moved world, so the run starts fresh at depth 0 instead.
    if (pendingDepth.current !== null) {
      const depth = pendingDepth.current;
      pendingDepth.current = null;
      if (placeAtDepth(run, depth)) stage.background.move(run.player.x, run.player.y);
      else run = make();
    }
    enterRun(run, saves);
    // Told after the run has begun, and outside the game's rules: it changes nothing in the run.
    // A player with no subscribed tank can take none in the run: nothing is kept for them.
    // A test run reports nothing.
    if (counts) {
      if (profile.subscriptions.length > 0)
        runUses.startRun(profile.id, usesOfDesigns(localTanks, profile.subscriptions));
      else runUses.endRun(profile.id);
    }
  }
  /**
   * The fallback after a game update (plan, workstream C): the saved run cannot be restored, so a
   * run starts again with the profile's tank of each level, at the highest of them, and takes the
   * old save's place. It has the enemy choice of the saved run, every source of it (decision 161),
   * with the player's enemy tanks and the subscribed ones as the profile has them now. A save that
   * names no source has the choice it had before sources existed.
   */
  function restartRun(localSources: boolean, chosen?: EnemySources) {
    if (!profile) return;
    const history = profile.progression;
    // The editor's class allowance is the session's: the run had reached these levels.
    if (history.length > 1)
      profileClass.recordUpgrade(history.length - 1, firstBossBeatenForLevel(history.length - 1));
    beginRun(chosen ?? enemySourcesOf(localSources), history, true);
  }
  /**
   * Goes on with the saved run: from where it was, or, for a save of an older version, from the
   * profile's progression. A save that cannot be continued by now leaves the menu.
   */
  async function resumeRun() {
    if (!profile || resuming.current) return;
    resuming.current = true;
    const at = liveSession.current;
    // Read again, as another tab may have changed the save: only this answer counts. While a
    // slow one is on its way the main button shows that it is looking.
    const slow = setTimeout(() => setSavedRun('unknown'), SLOW_SAVE_MS);
    const found = await findRun(profile.id);
    clearTimeout(slow);
    resuming.current = false;
    if (at !== liveSession.current || shownScreen.current !== 'menu') return;
    lookup.current = Promise.resolve(found);
    if (found.status === 'outdated') return restartRun(found.localSources, found.enemySources);
    const restored =
      found.status === 'continue' || found.status === 'older-backup'
        ? restoreCheckpoint(found.checkpoint, {
            mainEffects: stage.effects,
            profileClass,
            secondaryHelpSeen: profile.secondaryHelpSeen,
            journey: testMode,
            testRun: testMode,
          })
        : null;
    if (restored?.ok) {
      const next = restored.world;
      // The editor's class allowance is the session's: the run had reached these levels.
      const reached = next.progression.history.length - 1;
      if (reached > 0) profileClass.recordUpgrade(reached, next.firstBossBeaten);
      savedLibrary.current = { world: next, tanks: keptTanks, subscribed: keptSubscribed };
      runExtra.current = null;
      // The restore moved the field before anything listened: the background follows now.
      stage.background.move(next.player.x, next.player.y);
      // Saving over the backup of a newer save would push that save out: nothing is written.
      // A test run of the photoreal switch writes nothing, so the saved run stays as it is.
      const saves = found.status === 'older-backup' || testMode ? null : runSaves;
      setRunUnsaved(!saves && !testMode);
      enterRun(next, saves, true);
    } else {
      // The save is gone, or cannot be continued any more: the menu shows what is there now.
      setSavedRun(found.status);
    }
  }
  /**
   * The menu's Play when there is no run to continue (plan, workstream F, "Quick play": "Play is
   * quick play with the last-used enemy sources"): a normal run from the basic tank at once, with
   * the sources the profile used last (a profile that never chose has the defaults the sources
   * screen shows). The "Enemy sources" button opens that screen to change them.
   */
  function quickPlay() {
    if (!profile) return;
    beginRun(profile.enemySources, [], false, true);
  }
  function openSources() {
    if (!menuMotion.open()) return;
    replaceSave.current = false;
    setContinueRun(false);
    setSourcesDraft(profile?.enemySources ?? null);
    setOverlay('sources');
  }
  function enterRun(next: World, saves: RunSaves | null, continued = false) {
    if (!profile) return;
    // The browser draws effects from the sim's render-only FX records (decision 149).
    next.fxEnabled = true;
    startingWorld.current = next;
    keeper.current =
      slot.current === null || !saves || next.testRun
        ? null
        : new RunKeeper(next, slot.current, profile.id, saves, continued);
    // The highest level only goes up: a fresh run replaces the history and never lowers it.
    // A run started from the editor is a try-out of a tank that is not saved: the levels it reaches
    // do not enter the profile, which would then name a tank the library does not have.
    // A test run of the photoreal switch connects nothing to the profile (`linkRunToProfile`).
    const links = linkRunToProfile(next, updateProfile, runReturn.current !== null);
    next.onUpgradeMenuOpen = () => {
      links.levelReached();
      openUpgradeMenu(next, true);
    };
    next.onWinScreenOpen = () => {
      if (!pack || winRef.current) return;
      const screen = new WinScreen(stage, (action) => {
        if (winRef.current !== screen) return;
        winRef.current = null;
        setWin(null);
        if (action === 'continue') next.command({ type: 'continue-after-win' });
        // A run started from the editor goes back to it (the browser's Back, which `run` answers).
        else if (runReturn.current) window.history.back();
        else {
          // The run's save stays. A boss field's bubbles are still held by the win screen.
          keeper.current?.leave();
          keeper.current = null;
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
  /**
   * The photoreal test's depth jump (docs/photoreal-test-spec.md, section 7): a new test run with
   * the tank and enemy sources of the run shown, placed at field (depth, 0). It replaces the run
   * shown and is never saved.
   */
  function startDepthRun(depth: number) {
    if (!testMode || !profile || !world || world.arena) return;
    const next = new World(
      world.localTanks,
      world.progression.history.slice(0, world.progression.level + 1),
      undefined,
      stage.effects,
      new ProfileClassAllowance(),
      world.avatarLibrary,
      undefined,
      true,
      false,
      world.enemySources,
      { journey: true, testRun: true },
    );
    // A jump that did not land leaves the run shown as it is.
    if (!placeAtDepth(next, depth)) return;
    // Everything that stood over the old run goes: its upgrade menu, its win screen, its pause
    // and edit overlays, and its callbacks, so none of them acts on the new run.
    upgradeRef.current?.menu.dispose();
    upgradeRef.current = null;
    setUpgrade(null);
    setEditor(null);
    winRef.current?.dispose();
    winRef.current = null;
    setWin(null);
    world.onWinScreenOpen = () => {};
    world.onUpgradeMenuOpen = () => {};
    keeper.current?.leave();
    keeper.current = null;
    // The background follows the new place, as it does after Continue.
    stage.background.move(next.player.x, next.player.y);
    enterRun(next, null);
  }
  const depthRunner = useRef(startDepthRun);
  depthRunner.current = startDepthRun;
  useEffect(() => {
    if (!testMode) return;
    const onDepth = (event: Event) => {
      const depth = (event as CustomEvent<unknown>).detail;
      if (isPhotorealDepth(depth)) depthRunner.current(depth);
    };
    window.addEventListener(PHOTOREAL_DEPTH_EVENT, onDepth);
    return () => window.removeEventListener(PHOTOREAL_DEPTH_EVENT, onDepth);
  }, [testMode]);
  /**
   * A World with the arena option, driving the chosen, the last-used or the basic tank. It has no
   * callbacks and no run keeper: nothing that happens in it reaches the profile or a run save.
   */
  function startArena(current: Profile) {
    // A tank tested from the editor is the opponent as it is in the editor, beside the library's.
    const library = arenaOpponent ? [arenaOpponent, ...current.tanks] : current.tanks;
    // The enemy tanks of the arena's opponent list (the library's, the subscribed ones and the
    // weekly pack's, each at the version held); there are no waves to use them.
    const enemies = arenaEnemySources(
      library,
      subscribedEnemyDesigns(current.subscriptions, 'chosen'),
      subscribedEnemyDesigns(current.subscriptions, 'pack'),
    );
    const next = new World(
      enemies.all,
      [arenaTank(current.progression, STARTER, arenaChoice)],
      undefined,
      stage.effects,
      new ProfileClassAllowance(),
      current.tanks.filter((tank) => tank.avatar),
      undefined,
      // No secondary weapon help, and the profile's own latch is left as it is.
      true,
      true,
    );
    // A restart keeps the player's two switches: it clears the field, not the choices.
    const kept = arenaSwitches.current;
    arenaSwitches.current = null;
    if (kept) {
      next.command({ type: 'arena-invulnerable', on: kept.invulnerable });
      next.command({ type: 'arena-enemy-fire', on: kept.enemyFire });
    }
    // The enemy of a test from the editor stands in the field from the start, where the arena's
    // own "spawn enemy" puts it.
    if (arenaOpponent && opponentToPlace.current) {
      const design = arenaEnemy(arenaOpponent.id, next.localTanks);
      const at = design && arenaSpawnPoint(design, next.player, next.field, ARENA_SPAWN_DISTANCE);
      if (at) next.command({ type: 'arena-spawn-enemy', id: arenaOpponent.id, at });
    }
    // A built-in opponent the address names (`enemy=builtin:<id>`) stands in the field as well:
    // it is there whenever the address names it (a link, a reload, the field began again with it).
    const builtin = builtinIdOfKey(arenaEnemyKey);
    if (builtin) {
      const design = arenaEnemy(builtin, next.localTanks);
      const at = design && arenaSpawnPoint(design, next.player, next.field, ARENA_SPAWN_DISTANCE);
      if (at) next.command({ type: 'arena-spawn-enemy', id: builtin, at });
    }
    next.fxEnabled = true;
    startingWorld.current = next;
    keeper.current = null;
    setPace(1);
    setArenaEnemies(enemies);
    setWorld(next);
    setMusicRequest({ mode: 'game' });
  }
  /**
   * Starts the arena's field over: a new World with the same tank, no enemies, target or shots, the
   * player at rest in the middle at full health, at the normal pace. The switches stay as set.
   */
  function restartArena() {
    if (!world?.arena) return;
    arenaSwitches.current = { invulnerable: world.invulnerable, enemyFire: world.enemyFire };
    // A restart clears the field, the opponent with it: the address stops naming one.
    opponentToPlace.current = false;
    setArenaEnemyKey(null);
    setArenaPasted(null);
    setWorld(null);
  }
  // The arena's World is made once the arena shows, however it was reached: the menu, Back or
  // Forward, or a page loaded on `/arena`.
  useEffect(() => {
    if (screen === 'arena' && pack && profile && !world) startArena(profile);
  }, [screen, pack, profile, world]);
  // A pasted opponent beside a driven tank has no name in the address (it names one tank): the tab
  // notes which draft stands as the opponent of which driven tank, so that a reload puts it back.
  // (With no tank driven the address names the opponent itself.) Only the arena writes or clears
  // it: the screens before it (the start, the first load) must leave it for `openArenaWith`.
  useEffect(() => {
    if (screen !== 'arena' || !profile?.id) return;
    const driven = arenaTankKey ?? (arenaChoice ? splitArenaKey(shownTank()).tank : null);
    // (Only a tank in the field is driven: an enemy-role tank the address names is not.)
    if (arenaPasted && arenaChoice && !arenaReturn.current)
      writeArenaOpponent(encodeArenaOpponent(profile.id, driven, editorDraftKey(arenaPasted)));
    else clearArenaOpponent();
  }, [screen, profile?.id, arenaPasted, arenaChoice, arenaTankKey, arenaEnemyKey]);
  /** A tank entered from a code joins the library, unless the library already has it. */
  function copyToLibrary(tank: TankDesign) {
    if (!profile) return;
    const now = Date.now();
    // It joins under a fresh library id of its own (decision 218), never the id the code carried.
    // (The id is known here, before the profile changes, to move what was named by the old one.)
    const joined = importTank(profile, tank, now);
    const own = joined === profile ? undefined : joined.tanks[joined.tanks.length - 1];
    // The library holds it now: a draft of it (held by "Try it") is no longer unsaved work.
    const key = editorDraftKey(tank);
    const held = drafts.current[key];
    if (
      held &&
      editorDraftKey(held.design) === key &&
      held.history.length === initialEditorSnapshots(held.base.parts).length &&
      held.redo.length === 0
    )
      endDraft(key);
    else if (held && own) {
      // The player worked on it in the editor since: that work is the new library tank's draft, so
      // it moves to the tank's key (the key holds the id), and Edit on the tank finds it.
      const base = structuredClone(own);
      const moved: EditorDraft = { ...held, base, design: { ...held.design, id: own.id } };
      endDraft(key);
      changeDeviceDraft(editorDraftKey(base), moved);
      drafts.current = keepEditorDraft(drafts.current, editorDraftKey(base), moved);
    }
    // A tank the arena holds by the id of the code (tried or standing as the opponent, named by
    // its address) is the library tank now: the address names it by its new id.
    if (own) {
      const renamed = (it: TankDesign | null) =>
        it && it.id === tank.id && sameViewerTank(it, tank) && it.avatar === tank.avatar
          ? { ...it, id: own.id }
          : null;
      const driven = renamed(arenaChoice);
      if (driven) {
        setArenaChoice(driven);
        if (arenaTankKey === tank.id) setArenaTankKey(own.id);
      }
      const opponent = renamed(arenaPasted);
      if (opponent) {
        setArenaPasted(opponent);
        if (arenaEnemyKey === tank.id) setArenaEnemyKey(own.id);
      }
    }
    updateProfile((p) => importTank(p, tank, now));
  }
  /**
   * "Copy to library" on a subscribed tank: an editable copy of the version held (decision 102).
   * The answer says what happened, for the library's message.
   */
  function copySubscribed(subscription: Subscription): CopyResult['status'] {
    if (!profile) return 'unreadable';
    const now = Date.now();
    const result = copySubscription(profile, subscription, now);
    if (result.status === 'copied')
      updateProfile((p) => copySubscription(p, subscription, now).profile);
    return result.status;
  }
  /**
   * A tank was published from the editor (G3): the library tank it was published from is now linked
   * to the workshop's, and the player lands on the tank's workshop page (decision 126).
   */
  function afterPublish(tank: TankDesign, result: Published) {
    // The parts and the roles that went out are noted too, so Share knows a change made since. The
    // roles are those of the library tank that was published, as Share reads them (a role box the
    // publish dialog changed after the save is not on it, and is no change of it).
    const identity = partsIdentity(tank) ?? null;
    const published = rolesOf(tank);
    updateProfile((p) =>
      recordPublished(p, tank.id, result.id, result.version, result.name, identity, published),
    );
    if (editor?.draftKey) endDraft(editor.draftKey);
    editorLeft.current = true;
    setEditor(null);
    setWorkshopPlace(workshopTail({ page: 'tank', id: result.id, version: null }));
    showScreen('workshop');
  }
  /**
   * A workshop link or reference pasted into an "enter tank code" window (plan, "Both kinds of
   * code"): the workshop opens on that tank's page. Nothing is subscribed to or added. Back leads
   * to My tanks from there, and to the menu from the arena or the editor; an editor's work stays as
   * the draft it already is, and the arena's field is dropped, as any other way out does.
   */
  function openReferencePage(reference: WorkshopReference) {
    if (editor) {
      editorLeft.current = true;
      setEditor(null);
    }
    setWorkshopFrom(screen === 'library' ? 'library' : 'menu');
    setWorkshopPlace(
      workshopTail({ page: 'tank', id: reference.id, version: reference.version ?? null }),
    );
    showScreen('workshop');
  }
  /**
   * Opens the arena on a tank to try (plan, "Enter tank code": "driven if it is a player-role tank,
   * as the opponent if it is an enemy-role tank"). A tank usable by the player is driven (one marked
   * for both too, as the arena's address does: `drivableInArena`); an enemy tank stands in the field
   * as the opponent of the last-used player tank.
   */
  function tryInArena(tank: TankDesign) {
    // Already in the arena: drop its World, so the next one takes the new tank.
    if (screen === 'arena') setWorld(null);
    if (drivableInArena(tank)) {
      setArenaChoice(tank);
      setArenaTankKey(null);
      // An opponent standing in the field stays there: the next World places it again (`startArena`
      // lets go of the flag once it has), and the address goes on naming it.
      const standing = world?.field.enemies.some(
        (enemy) => enemy.design.id === ARENA_EDITOR_TEST_ID,
      );
      if (screen === 'arena' && standing && arenaOpponent) opponentToPlace.current = true;
    } else {
      // The tank being driven stays the one driven (the last-used one when none was chosen), and
      // the pasted tank takes the place of the opponent the address named, if any.
      setArenaEnemyKey(null);
      standOpponent(tank);
    }
    showScreen('arena');
  }
  /** A tank entered from a code stands in the field as the opponent; the arena's address names it. */
  function standOpponent(tank: TankDesign) {
    setArenaPasted(tank);
    setArenaOpponent({ ...tank, id: ARENA_EDITOR_TEST_ID });
    opponentToPlace.current = true;
  }
  /**
   * A tank tried from a code is held on the device as a draft (plan, "Enter tank code": "so
   * reloading the editor or the arena keeps it. It joins the library only when the player saves
   * it"): the arena's address names it by its id, and a reload finds it again. A tank the library
   * holds as it is needs none, and one already held as a draft keeps its work.
   */
  function holdAsDraft(tank: TankDesign) {
    const key = editorDraftKey(tank);
    const own = library.current.find((held) => held.id === tank.id);
    if (key in drafts.current || (own && editorDraftKey(own) === key)) return;
    const draft = newEditorDraft(tank, tank.name);
    // Only a draft the device holds is kept: the address names it, and a name a reload cannot find
    // again would end in "Tank not found" (a full store, or a profile that lives in memory only).
    if (!changeDeviceDraft(key, draft)) return;
    drafts.current = keepEditorDraft(drafts.current, key, draft);
  }
  /**
   * "Try it" in a code window: the tank came from a code, so the device holds it as a draft. (The
   * library's own "Try" on a tank it holds, a subscribed one included, is `tryInArena` alone.)
   */
  function tryCodeInArena(tank: TankDesign) {
    holdAsDraft(tank);
    tryInArena(tank);
  }
  /**
   * "Open in editor" for a tank that is not the library's: the pasted tank in the code windows (My
   * tanks and the arena), the workshop tank on its page. It opens as an unsaved copy, and the
   * device holds it as a draft from this moment (plan, "Enter tank code", "Kept across a reload":
   * `holdAsDraft`), so a reload of the editor finds it before any change; it is the player's own
   * once saved, and the address then names the saved tank (`draftCopy`). The editor returns to the
   * screen it came from, as the entry below it in the history says (the browser's Back must agree
   * with the editor's own); the arena's field is dropped by the way out, so it opens again fresh.
   * One path for every place.
   */
  function editAsDraft(tank: TankDesign) {
    holdAsDraft(tank);
    edit(tank, false, false, { draftCopy: true });
  }
  /**
   * The new editor's "Test in arena": a player tank is driven, an enemy tank is the opponent of the
   * last-used player tank (the basic one if there is none). The editor stays as it is in the
   * session; leaving the arena brings it back (`backToEditor`).
   */
  function testFromEditor(tank: TankDesign, work: EditorWork) {
    if (!editor) return;
    // The editor comes back as it is now: a saved build has no draft (a save ends it), so the work
    // and its undo and redo are held here; any draft the session has is the same work.
    arenaReturn.current = {
      ...editor,
      initial: work.design,
      history: work.history,
      redo: work.redo,
    };
    if (drivableInArena(tank)) {
      setArenaChoice(tank);
      setArenaOpponent(null);
      opponentToPlace.current = false;
    } else {
      setArenaChoice(null);
      setArenaOpponent({ ...tank, id: ARENA_EDITOR_TEST_ID });
      opponentToPlace.current = true;
    }
    showScreen('arena');
  }
  /** The editor a test in the arena started from, with the work, undo and redo the session holds. */
  function backToEditor(back: EditorContext) {
    arenaReturn.current = null;
    const draft = back.draftKey ? drafts.current[back.draftKey] : undefined;
    setEditor({
      ...back,
      ...(draft
        ? {
            initial: draft.design,
            history: draft.history,
            redo: draft.redo,
            base: draft.base,
            saveName: draft.saveName,
          }
        : {}),
      resumed: back.resumed || !!draft,
      unsaved: draftRefused.current,
    });
    showScreen('creator');
  }
  /**
   * The editor's "Play" (row F7): quick play, as the menu's Play starts it (a normal run from the
   * basic tank, with the enemy sources used last), holding the tank as it is in the editor, saved or
   * not. A saved run is left alone: this run is then not saved (`beginRun`, `replace` false), and
   * the run's own notice says so. Leaving the run returns to the editor (`leaveRunToEditor`).
   */
  function playFromEditor(tank: TankDesign) {
    if (!editor || !profile) return;
    runReturn.current = editor;
    setEditor(null);
    beginRun(profile.enemySources, [], false, true, tank);
  }
  /** The editor a run was started from, with the work, undo and redo the session holds. */
  function leaveRunToEditor() {
    const back = runReturn.current;
    if (!back) return;
    runReturn.current = null;
    runExtra.current = null;
    // The run is left as the pause menu's Main menu leaves it: its save stays, its World goes.
    upgradeRef.current?.menu.dispose();
    upgradeRef.current = null;
    setUpgrade(null);
    // The win screen listens to the stage until it is disposed (a Back while it is up).
    winRef.current?.dispose();
    winRef.current = null;
    setWin(null);
    world?.command({ type: 'pause' });
    keeper.current?.leave();
    keeper.current = null;
    if (world) {
      world.onWinScreenOpen = () => {};
      world.onUpgradeMenuOpen = () => {};
    }
    setWorld(null);
    // Back can come with the pause screen's settings open: they are saved first, as the arena's
    // exit does (`showScreen`).
    if (overlay === 'settings' && profile) persist(profile);
    setOverlay(null);
    setMusicRequest({ mode: 'menu' });
    backToEditor(back);
  }
  function openUpgradeMenu(target: World, automatic: boolean) {
    upgradeRef.current?.menu.dispose();
    const menu = new UpgradeMenu(stage, () => {
      if (upgradeRef.current?.menu !== menu) return;
      target.command({ type: automatic ? 'finish-upgrade' : 'cancel-edit' });
      upgradeRef.current = null;
      setUpgrade(null);
      setEditor(null);
      setOverlay(null);
      setScreen('game');
      refresh();
    });
    // An upgrade has its suggestions already; an edit asked the World to open its offers
    // (`open-edit-offers`) and has none. Both list every tank the player can use.
    const context = {
      menu,
      world: target,
      automatic,
      tanks: target.usableOffers(),
      suggested: [...target.suggested],
    };
    upgradeRef.current = context;
    setUpgrade(context);
  }
  function menu() {
    // An arena test started in the editor ends where the browser's Back does: the editor's entry
    // before the arena's. The traversal is handled like any Back (`backToEditor`), so the history
    // holds no second editor entry that Back would bounce off.
    // A run started from the editor leaves the same way (`leaveRunToEditor`).
    if (arenaReturn.current || runReturn.current) {
      window.history.back();
      return;
    }
    world?.command({ type: 'pause' });
    // The World is dropped here, so no later step would take a due save.
    keeper.current?.leave();
    keeper.current = null;
    if (world) {
      // Like the win screen's quit: drop the World so its registries can be collected.
      world.onWinScreenOpen = () => {};
      world.onUpgradeMenuOpen = () => {};
    }
    setWorld(null);
    showScreen('menu');
    setOverlay(null);
  }
  /**
   * Opens the editor. How it was opened says which published tank it follows (`ownTank`,
   * `publishedId`; `editedLink`): never the id of `initial` itself, which a tank from a code can
   * share with an own tank of the player's. `ownTank`: a tank of the player's library.
   */
  function edit(
    initial: TankDesign,
    upgrade = false,
    blankName = screen === 'menu',
    {
      workshopKey,
      draftCopy = false,
      publishedId,
      ownTank,
    }: { workshopKey?: string; draftCopy?: boolean; publishedId?: string; ownTank?: string } = {},
  ) {
    world?.command({ type: 'pause' });
    upgradeRef.current?.menu.showChild('creator');
    const saveName = blankName ? '' : initial.name;
    // A run's tank is edited as it is now; outside a run the tank's unsaved draft is taken up.
    const inRun = screen === 'game';
    const draft = inRun
      ? newEditorDraft(initial, saveName)
      : openEditorDraft(drafts.current, initial, saveName);
    draftRefused.current = false;
    setEditor({
      initial: draft.design,
      history: draft.history,
      redo: draft.redo,
      resumed: !inRun && editorDraftKey(initial) in drafts.current,
      base: draft.base,
      draftKey: inRun ? null : editorDraftKey(initial),
      slotTank: inRun ? null : initial,
      saveName: draft.saveName,
      returnTo: screen,
      upgrade,
      workshopKey,
      draftCopy: draftCopy || undefined,
      ...(publishedId !== undefined ? { publishedId } : {}),
      ...(ownTank !== undefined ? { ownTank } : {}),
    });
    showScreen('creator');
    setOverlay(null);
  }
  /** The open editor's work changed: the session keeps it. */
  function keepWork(
    { design, history, redo }: EditorWork,
    { base, saveName } = editor ?? { base: design, saveName: '' },
  ): boolean | undefined {
    if (!editor?.draftKey) return;
    const draft = { design, history, redo, base, saveName };
    drafts.current = keepEditorDraft(drafts.current, editor.draftKey, draft);
    // Whether the device holds it too, for the new editor's "Draft saved".
    const stored = changeDeviceDraft(editor.draftKey, draft);
    draftRefused.current = !stored;
    return stored;
  }
  /**
   * Keeps (`draft`) or forgets (`null`) a draft on the device, in the slot of this profile and only
   * while the slot still holds it: a tab left open on a deleted profile writes nothing.
   */
  function changeDeviceDraft(key: string, draft: EditorDraft | null): boolean {
    if (slot.current === null || !profile?.id) return false;
    const held = slotExpectation(slot.current);
    return (
      held?.state === 'ok' &&
      held.id === profile.id &&
      changeStoredDraft(slot.current, profile.id, key, draft)
    );
  }
  /**
   * A draft ends (its tank was saved or deleted). The session lets go at once; the device does so
   * once the profile has been written (`persist`), so that a refused write loses neither.
   */
  function endDraft(key: string) {
    drafts.current = dropEditorDraft(drafts.current, key);
    if (!endedDrafts.current.includes(key)) endedDrafts.current.push(key);
  }
  function saveTank(design: TankDesign): CreatorSaveResult {
    if (!profile || !editor) return;
    const inRun = editor.returnTo === 'game' && world;
    // The World is asked first: `acceptsEdit` (its refusal states and the level's class limit; the
    // one rule `edit-player` uses too) or `acceptsUpgrade`. Refused: nothing changes, and the
    // creator shows its "Tank submission error". Then the live profile gets the library entry and counter and the World installs the
    // tank; the install's progression update writes the whole profile. A refused write only shows
    // the bottom notice.
    const command = editor.upgrade ? 'place-upgrade' : 'edit-player';
    // The profile as the shell knows it now, with the changes of the sync that no render has shown
    // yet (the closure's `profile` may be a render behind).
    const base = latestProfile.current ?? profile;
    // A profile that lives only in memory (no slot: the browser's storage cannot be used) has no
    // write that could succeed. A Save then works in memory and says so (decision 230); a write
    // that fails on a device that does store is a failed Save.
    const memoryOnly = slot.current === null;
    // Set when the device refused the write that holds the new library tank (a run's save).
    let writeRefused = false;
    const saved = saveCreatedTankInRun(
      base,
      design,
      {
        accepts: (tank) =>
          !inRun || (editor.upgrade ? inRun.acceptsUpgrade(tank) : inRun.acceptsEdit(tank)),
        // Before the install, so every write the install's updates cause holds the library too.
        adopt: (next) => {
          if (!inRun) return;
          // The library with the tank is written before the World installs it (decision 230): a
          // refused write leaves the run as it was and the editor open on unsaved work. A test run
          // keeps its edits local: nothing reaches the real library, counter or device.
          writeRefused = adoptInRunSave(inRun.testRun, next, memoryOnly, {
            persist,
            // Only what the save itself changes is put onto the profile as it is by then.
            setLatest: (saved) => {
              latestProfile.current = saved;
            },
            apply: (saved) => updateProfile((live) => applySave(live, base, saved), false),
          });
        },
        install: (tank) => {
          if (!inRun) return true;
          if (writeRefused) return false;
          const installed = inRun.command({ type: command, design: tank });
          if (installed) inRun.command({ type: 'pause' });
          return installed;
        },
      },
      Date.now(),
    );
    if (writeRefused) return { refused: SAVE_FAILED_MESSAGE };
    if (saved.status === 'refused' || saved.status === 'install-failed')
      return { refused: CREATOR_EDIT_ERRORS[1] };
    const tank = saved.tank;
    // A tank the player published is edited under a new library id with every save: the link
    // follows the newest one, so "open my published tank" always finds the latest working copy.
    const link =
      inRun || !tank
        ? undefined
        : editedLink(base, { ownTank: editor.ownTank, publishedId: editor.publishedId });
    let keptInMemory = false;
    if (!inRun && tank) {
      // Outside a run the write to the device comes first, and it decides (decision 230): when the
      // device refuses it the library, the counter and the draft stay as they were, the editor is
      // told, and its work is unsaved, so Save can be pressed again. The draft ends only with the
      // write that holds the tank (`persist`).
      if (session !== liveSession.current) return { refused: SAVE_FAILED_MESSAGE };
      // What the Save changes, put onto a profile: the new tank, the counter, the stamps.
      const build = (from: Profile): Profile => {
        const next = applySave(from, base, saved.profile);
        return link ? recordPublished(next, tank.id, link.id, link.version) : next;
      };
      const next = build(base);
      const key = editor.draftKey;
      const keptDrafts = drafts.current;
      const alreadyEnded = !!key && endedDrafts.current.includes(key);
      if (key) endDraft(key);
      // The write is outside the updater below: its answer is needed here, and an updater may run
      // again (it must have no effects).
      const stored = persist(next);
      if (!stored && !memoryOnly) {
        drafts.current = keptDrafts;
        if (key && !alreadyEnded)
          endedDrafts.current = endedDrafts.current.filter((k) => k !== key);
        return { refused: SAVE_FAILED_MESSAGE };
      }
      keptInMemory = !stored;
      // A sync step that runs before the next render reads a profile that holds the new tank.
      latestProfile.current = next;
      // The Save is applied onto the profile as it is when the update runs, as the sync's changes
      // are: an update queued in the same batch is not put back.
      updateProfile((live) => (live === base ? next : build(live)), false);
    } else {
      // Saved: nothing of this build is unsaved. A later edit starts a draft again. Before the
      // write below, which is what lets the device forget the draft.
      if (tank && editor.draftKey) endDraft(editor.draftKey);
      // An in-run save was adopted and written above; an empty one (nothing to install) here.
      // (`install` always records the progression, which writes the profile.)
      // (Not in a test run, which never writes the real profile.)
      if (!tank && !(inRun && inRun.testRun))
        updateProfile((live) => applySave(live, base, saved.profile));
    }
    if (!tank) return;
    // The draft is gone, so a test in the arena and back must find the saved build, not the one the
    // editor opened on: it becomes the starting point (a later change starts a draft again).
    // Only outside a run: the editor stays open after a save and has the arena to go to.
    setEditor({
      ...editor,
      saved: true,
      ...(link ? { publishedId: link.id } : {}),
      // The save is the player's own tank now: the address names the new library tank, whatever the
      // editor was opened on (a library tank, a new tank, a workshop tank or an unsaved copy), so a
      // reload opens what was saved and not the tank it started from (plan, "the address names the
      // tank being edited").
      workshopKey: undefined,
      draftCopy: undefined,
      // The draft a later edit makes is the saved tank's: that is the key a reload looks it up by.
      ...(!inRun
        ? { slotTank: tank, draftKey: editorDraftKey(tank), moved: true, savedTank: tank }
        : {}),
      ...(!inRun
        ? {
            // (The id stays: it keys the mounted editor.)
            initial: { ...structuredClone(design), id: editor.initial.id },
            history: undefined,
            redo: undefined,
          }
        : {}),
    });
    refresh();
    return keptInMemory ? { memoryOnly: tank } : tank;
  }
  /**
   * The editor is left. `back`: the new editor's Back button (decision 42), which always returns to
   * the upgrade screen of a run; a save in a run, and the old creator's exit, finish it instead
   * when the level already has its tank.
   */
  function exitEditor(back = false) {
    if (editor) {
      const context = upgradeRef.current;
      // The browser's Back asked: the new editor has no dialog, so it is answered as left.
      editorLeft.current = true;
      if (editor.returnTo === 'game' && context) {
        if (!back && context.world.progression.history[context.world.progression.level]) {
          context.menu.complete();
        } else {
          // The same menu returns to its offers after an unsaved return.
          context.menu.returnToOffers();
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
  function closeOverlay() {
    // The settings are beside the stage, so nothing holds their Back while the menu still fades.
    if (screen === 'menu' && overlay === 'settings') menuMotion.turnBack();
    else if (screen === 'menu' && !menuMotion.back()) return;
    if (overlay === 'settings' && screen === 'menu' && profile) persist(profile);
    setOverlay(null);
  }
  /**
   * Loading is done: exactly the profile the loading screen started (`startOneProfile`) is loaded
   * (not whatever the shared selection says now: another tab may have changed it) and the game
   * shows. `ready` is the artwork the loading screen built. Answers with the reason when that
   * profile can no longer be played.
   */
  function startProfile(ready: AssetPack, choice: PlayChoice): string | null {
    const loaded = loadProfileOfSlot(choice.slot, choice.expect);
    if (!loaded) {
      // Nothing was started: the loading screen says so with Try again and keeps the artwork (it is
      // not thrown away and built again).
      return PROFILE_CHANGED;
    }
    liveSession.current += 1;
    setSession(liveSession.current);
    slot.current = choice.slot;
    // The unsaved work this profile left on the device comes back.
    drafts.current =
      loaded.id && choice.slot !== null ? readEditorDrafts(choice.slot, loaded.id) : {};
    keeper.current = null;
    stage.background.efficient = loaded.settings.efficient;
    setStorageError(false);
    setStartUnsaved(!choice.saved);
    library.current = loaded.tanks;
    startedProfile.current = loaded;
    setProfile(loaded);
    setPack(ready);
    setMenuMotion(new MainMenuMotion());
    setMusicRequest({ mode: 'menu' });
    // The loading screen comes first whatever the address; then the area the address names at this
    // moment (Back, Forward and Home while loading only moved it). Later calls change nothing.
    feed({ type: 'start' });
    return null;
  }
  // The address follows the screen, and Back/Forward move between areas without loading anything.
  // One sequencer (`core/app-history.ts`) owns every history write and every traversal; this
  // component feeds it events and runs the one command each step may return.
  const sequence = useRef<FrameHistory | null>(null);
  // The editor's own exit request, the very function its "Exit tank creator" button calls.
  const exitGuard = useRef<(() => boolean) | null>(null);
  // Set by `exitEditor` when the editor goes back to the screen it came from: the answer to an
  // exit request that no dialog held up.
  const editorLeft = useRef(false);
  const feedLatest = useRef<(event: FrameEvent) => void>(() => {});
  /**
   * The tank of the library the address names while the editor or the arena shows it
   * (`?tank=local:<id>`). A tank no one can find again has none: a new tank, the editor of a run,
   * an arena test of the editor's unsaved work, and a tank that is not in the library or held as
   * an unsaved draft.
   */
  function shownTank(): string | null {
    // The address finds a tank by its id, so only the first tank of an id has one: two imported
    // files can bring the same id, and a link to it would open the other.
    const named = (tank: TankDesign, drafted: boolean) => {
      // (An id that starts with NUL would read back as a workshop tank's key: it has no address.)
      // (Nor one with the arena key's opponent mark, `arenaKey`.)
      if (tank.id === 'new' || tank.id.startsWith('\u0000') || tank.id.includes('\u0001'))
        return null;
      const own = library.current.find((held) => held.id === tank.id);
      const found = own
        ? editorDraftKey(own) === editorDraftKey(tank)
        : drafted && editorDraftKey(tank) in drafts.current;
      return found ? tank.id : null;
    };
    // A workshop tank opened by its address keeps naming itself (`?tank=<id>[&version=<n>]`).
    if (screen === 'creator' && editor?.workshopKey && editor.returnTo !== 'game')
      return editor.workshopKey;
    // The arena names the tank driven and the opponent standing in the field (`tank=`, `enemy=`).
    if (screen === 'arena' && !arenaReturn.current && (arenaTankKey || arenaEnemyKey))
      return arenaKey(
        arenaTankKey ?? (arenaChoice ? named(arenaChoice, true) : null),
        arenaEnemyKey,
      );
    if (screen === 'creator' && editor?.slotTank && editor.returnTo !== 'game')
      return named(editor.slotTank, true);
    // A tank tried from a code is held as a draft, and named as one. With no tank driven by name,
    // the address names the one entered from a code that stands in the field as the opponent (one
    // address names one tank: the driven tank wins, as `tank=` is the driven one).
    if (screen === 'arena' && !arenaReturn.current) {
      if (arenaChoice) return named(arenaChoice, true);
      if (arenaPasted) return named(arenaPasted, true);
    }
    // In the workshop the slot holds the place in the area (null: the list with no filters).
    if (screen === 'workshop') return workshopPlace;
    return null;
  }
  function currentView(): FrameView {
    return {
      screen,
      returnTo: editor?.returnTo ?? null,
      // A run started from the editor may be left by the browser's Back, back to that editor.
      editorRun: screen === 'game' && runReturn.current !== null,
      // The selector has no address of its own: it counts like a dialog on the menu.
      dialogOpen: screen === 'menu' && overlay !== null,
      busy: menuMotion.busy,
      tank: shownTank(),
      // (A Save moved the editor's tank, or "Spawn enemy" changed the arena's named opponent.)
      moved:
        (screen === 'creator' && editor?.moved === true) ||
        (screen === 'arena' && opponentSpawned.current),
    };
  }
  /** The editor opens the tank `?tank=local:<id>` names: the library's, or an unsaved draft's. */
  function openEditorOn(id: string | undefined) {
    // At the start the address opens in the step that loads the profile, before the state holds it.
    const author = (profile ?? startedProfile.current)?.name;
    if (id === undefined) return edit(newEnemyTank(author), false, true);
    if (workshopReferenceOfKey(id)) return openWorkshopTank(id);
    const kept = library.current.find((own) => own.id === id);
    if (kept) return edit(kept, false, false, { ownTank: kept.id });
    // A tank entered from a code is held as a draft, which the address names by the tank's id. It
    // is still an unsaved copy, as when it was opened (`editAsDraft`): a save is the address's tank.
    const draft = Object.entries(drafts.current).find(
      ([key, held]) => held.base.id === id && editorDraftKey(held.base) === key,
    );
    if (draft) return edit(draft[1].base, false, false, { draftCopy: true });
    setAddressNotice(TANK_NOT_FOUND, true, 'creator');
    edit(newEnemyTank(author), false, true);
  }
  /**
   * The editor opens the workshop tank an address names (`?tank=<id>[&version=<n>]`).
   * What the profile holds opens at once; another tank or version asks the workshop, and the screen
   * waits for the answer. If the player goes elsewhere meanwhile (`openToken` moved), the answer is
   * dropped. A tank that cannot be had opens what a missing library tank does, with a message.
   * The editor opens an own published tank as its working copy; any other workshop tank opens as
   * an unsaved copy to edit (UNCONFIRMED: the plan does not say what the editor does with a tank
   * that is not the player's own), which saves as a tank of the player's own.
   */
  function openWorkshopTank(key: string) {
    const reference = workshopReferenceOfKey(key);
    // At the start, the address opens in the same step that loads the profile, before the state
    // holds it: the profile just loaded is the one to look in.
    const held = profile ?? startedProfile.current;
    if (!reference || !held) return;
    const token = ++openToken.current;
    const answered = liveSession.current;
    // Until it answers, the frame is still on the screen it came from, and its history waits: the
    // screen the answer shows is the commit the sequencer is waiting for (see `loading`).
    loading.current = token;
    void loadWorkshopTank(held, reference).then((loaded) => {
      // The player went elsewhere, or left this profile, while the workshop answered.
      if (token !== openToken.current || answered !== liveSession.current) return;
      loading.current = 0;
      if (loaded.status !== 'ready') {
        const gone = loaded.reason === 'not-found';
        setAddressNotice(loaded.message, gone, gone ? 'creator' : undefined);
        edit(newEnemyTank(held.name), false, true);
        return;
      }
      // An own tank's older version is its build as a copy that stays linked to the published tank
      // (plan, section 4): Publish makes the next version, not a new tank.
      edit(loaded.design, false, false, { workshopKey: key, publishedId: loaded.publishedId });
    });
  }
  /**
   * The arena opens on what its address names (`?tank=…`, `enemy=…`, decision 3): the tank to
   * drive, and the workshop tank to stand in the field as the opponent against it. A library tank
   * is taken at once; a workshop tank is asked of the workshop (or the profile), the screen waits
   * for the answers, and an answer that comes in after the player went elsewhere is dropped.
   * A tank that cannot be had opens what a missing library tank does, with a message, and the
   * other name still opens. A workshop tank named in the wrong role (an enemy tank as `tank=`, a
   * player tank as `enemy=`) is refused the same way (decision 188); one marked for both is
   * taken in either place. "Try it" and "Fight it" on a workshop tank's page come here with a key
   * each.
   */
  function openArenaWith(tankKey: string | null, enemyKey: string | null) {
    const tankRef = workshopReferenceOfKey(tankKey),
      enemyRef = workshopReferenceOfKey(enemyKey);
    let local: TankDesign | undefined;
    // A tank entered from a code and tried in the arena, held as a draft: driven if the player can
    // drive it, else it stands in the field as the opponent (`tank=` names an enemy-role tank to
    // fight, as it does for a workshop tank).
    let pasted: TankDesign | undefined;
    if (tankKey !== null && !tankRef) {
      const kept = library.current.find((own) => own.id === tankKey);
      // (Of two builds that share an id, the one held last, which is the one tried last.)
      const drafted = Object.entries(drafts.current)
        .filter(([key, held]) => held.base.id === tankKey && editorDraftKey(held.base) === key)
        .at(-1)?.[1].base;
      if (kept && drivableInArena(kept)) local = kept;
      else if (!kept && drafted && drivableInArena(drafted)) local = drafted;
      else if (!kept && drafted) pasted = drafted;
      else if (kept) setAddressNotice(TANK_NOT_DRIVABLE);
      else setAddressNotice(TANK_NOT_FOUND, true, 'arena');
    }
    // At the start, the address opens in the same step that loads the profile, before the state
    // holds it: the profile just loaded is the one to look in.
    const held = profile ?? startedProfile.current;
    // A pasted opponent beside the tank the address names (a reload of the arena): the draft the
    // device holds stands in the field again. `tank=` names the driven tank, and `enemy=` a
    // workshop opponent takes the place of it.
    let restored = false;
    // A built-in tank named as the opponent (`enemy=builtin:<id>`, decision 196) needs no answer
    // from the workshop: it is an enemy tank of the catalog, or it is refused here (a player tank
    // is in the wrong role, any other id is no tank), and the arena opens without it.
    const builtinId = builtinIdOfKey(enemyKey);
    const builtin = builtinId === null ? null : builtinOpponent(builtinId);
    const builtinSaid =
      builtin?.status === 'wrong'
        ? LINK_NOT_AN_ENEMY
        : builtin?.status === 'unknown'
          ? WORKSHOP_TANK_GONE
          : '';
    const standBuiltin = () => {
      if (builtin?.status !== 'ready') return;
      // It stands in the field from the start (`startArena`), in the place of any other opponent.
      setArenaOpponent(null);
      setArenaPasted(null);
      opponentToPlace.current = false;
      setArenaEnemyKey(enemyKey);
    };
    if (!pasted && !enemyRef && builtinId === null) {
      const key = decodeArenaOpponent(readArenaOpponent(), held?.id, tankKey);
      // The record is used up: only the arena that shows next writes it again.
      clearArenaOpponent();
      // The draft the device holds, or the tank the library holds since (copied or saved).
      const base = key
        ? (drafts.current[key]?.base ?? held?.tanks.find((tank) => editorDraftKey(tank) === key))
        : undefined;
      if (key && base && editorDraftKey(base) === key) {
        pasted = base;
        restored = true;
      }
    }
    // The opponent stands beside the driven tank: with the tank gone it is not put back (the
    // address would then name the opponent).
    if (restored && tankKey && !local && !tankRef) {
      pasted = undefined;
      restored = false;
    }
    if ((!tankRef && !enemyRef) || !held) {
      if (local) setArenaChoice(local);
      if (pasted) standOpponent(pasted);
      standBuiltin();
      if (builtinSaid)
        setAddressNotice(builtinSaid, false, builtin?.status === 'unknown' ? 'arena' : undefined);
      showScreen('arena');
      return;
    }
    const token = ++openToken.current;
    const answered = liveSession.current;
    // Until it answers, the frame is still on the screen it came from, and its history waits: the
    // screen the answer shows is the commit the sequencer is waiting for (see `loading`).
    loading.current = token;
    void Promise.all([
      tankRef ? loadWorkshopTank(held, tankRef) : null,
      enemyRef ? loadWorkshopTank(held, enemyRef) : null,
    ]).then(([tank, enemy]) => {
      // The player went elsewhere, or left this profile, while the workshop answered.
      if (token !== openToken.current || answered !== liveSession.current) return;
      loading.current = 0;
      const failed = [tank, enemy].find((answer) => answer && answer.status !== 'ready');
      // A tank named in the wrong role is refused (decision 188): the arena opens without it, as
      // for a tank that could not be had.
      const wrongTank = tank?.status === 'ready' && wrongRoleFor('tank', tank.design),
        wrongEnemy = enemy?.status === 'ready' && wrongRoleFor('enemy', enemy.design);
      const lost = failed && failed.status !== 'ready' ? failed : null;
      const gone = lost?.reason === 'not-found';
      const said = [
        lost?.message ?? '',
        wrongTank ? TANK_NOT_DRIVABLE : '',
        wrongEnemy ? LINK_NOT_AN_ENEMY : '',
        builtinSaid,
      ].filter(Boolean);
      // (Two tanks that are gone say it once.)
      if (said.length > 0) {
        const place = gone || builtin?.status === 'unknown' ? 'arena' : undefined;
        setAddressNotice([...new Set(said)].join(' '), gone, place);
      }
      standBuiltin();
      if (local) setArenaChoice(local);
      // (A restored opponent needs the driven workshop tank to have loaded and to be drivable.)
      if (restored && tankRef && !(tank?.status === 'ready' && drivableInArena(tank.design)))
        pasted = undefined;
      if (pasted) standOpponent(pasted);
      // (An enemy tank named as the tank is refused above, and is not named by the address.)
      if (tank?.status === 'ready' && !wrongTank) {
        setArenaChoice(tank.design);
        // (The opponent a reload puts back stays: it stands beside this driven tank.)
        if (!pasted) {
          setArenaOpponent(null);
          setArenaPasted(null);
          opponentToPlace.current = false;
        }
        setArenaTankKey(tankKey);
      }
      if (enemy?.status === 'ready' && !wrongEnemy) {
        // The opponent stands in the field as an enemy whatever roles the tank is marked for (a
        // tank for both stands there with `avatar` off).
        setArenaOpponent({ ...enemy.design, avatar: false, id: ARENA_EDITOR_TEST_ID });
        setArenaPasted(null);
        opponentToPlace.current = true;
        setArenaEnemyKey(enemyKey);
      }
      showScreen('arena');
    });
  }
  /**
   * What the workshop's tank page does with a tank (decisions 101 to 103): subscribe to it, copy it
   * to the library, drive or fight it in the arena. Each answers the sentence the page says.
   */
  const tankHandlers: TankPageHandlers = {
    isSubscribed: (id) => !!profile && !!subscriptionOfId(profile.subscriptions, id),
    isOwnPublished: (id) => !!profile?.published.some((link) => link.id === id),
    onSubscribe: (tank) => {
      if (!profile) return '';
      const result = subscribeProfile(profile, subscriptionOf(tank), Date.now());
      if (result.status === 'subscribed') {
        updateProfile(() => result.profile);
        return 'Subscribed. The tank is in your library.';
      }
      return subscribeRefusal(result.status);
    },
    onPlayNow: async (tank, replace, own) => {
      if (!profile) return { status: 'said', text: '' };
      const at = liveSession.current;
      // The save is read before anything changes, so a player who is asked loses nothing by saying no.
      const found = await findRun(profile.id);
      // The player went elsewhere, or left this profile, while the save was read: nothing happens.
      if (at !== liveSession.current || shownScreen.current !== 'workshop')
        return { status: 'said', text: '' };
      // 'keep': the store did not say; the run then starts as Play does, and saves what it may.
      const saved = found.status !== 'none' && found.status !== 'keep';
      if (saved && !replace) return { status: 'replace' };
      if (own) {
        // Decision 187: no subscription (the server refuses one to an own tank). The run starts at
        // once with the own library copy, which the library already holds; a copy no longer on this
        // device leaves the published version shown, which this one run holds as if it were saved.
        const held = ownPublished(profile, tank.id)?.tank ?? null;
        const design = held ?? subscriptionDesign(subscriptionOf(tank));
        if (!design)
          return { status: 'said', text: 'This tank cannot be read by this version of the game.' };
        beginRun(profile.enemySources, [], saved, true, held ? null : design);
        return { status: 'started' };
      }
      const now = Date.now();
      const result = subscribeProfile(profile, subscriptionOf(tank), now);
      if (result.status === 'subscribed')
        updateProfile((p) => {
          const again = subscribeProfile(p, subscriptionOf(tank), now);
          return again.status === 'subscribed' ? again.profile : p;
        });
      else if (result.status !== 'already')
        return { status: 'said', text: subscribeRefusal(result.status) };
      // The run starts once the profile holds the subscription (see `playNow`).
      setPlayNow({ id: tank.id, replace: saved, session: at });
      return { status: 'started' };
    },
    onUnsubscribe: (id) => {
      updateProfile((p) => unsubscribeProfile(p, id));
      return 'Removed from your library.';
    },
    onCopy: (tank) => {
      if (!profile) return '';
      const result = copySubscription(profile, subscriptionOf(tank), Date.now());
      if (result.status === 'copied') {
        updateProfile(() => result.profile);
        return 'A copy is in your library. You can change it in the editor.';
      }
      return result.status === 'full'
        ? 'Your library is full. Remove a tank to make room.'
        : 'This tank cannot be read by this version of the game.';
    },
    // "Open in editor" (decision 179): the version shown opens as an unsaved copy, by the one path
    // the code windows use too (`editAsDraft`). The editor's Back and the browser's Back return to
    // this page, which `workshopPlace` still names. On the player's own published tank it continues
    // the tank instead (decision 214): the one path of the address `?tank=<own id>[&version=<n>]`
    // (`openWorkshopTank`), with the version the page shows named when it is not the latest.
    onEdit: (tank) => {
      // The account is still being checked (a reload of the page with a remembered login): whether
      // this is the player's own tank is not known yet, and an unlinked copy of it would be wrong.
      if (accountView.state.status === 'checking' && profile && ownPublished(profile, tank.id))
        return 'Checking your account. Try again in a moment.';
      if (
        profile &&
        continuesOwnTank(
          profile,
          accountView.state.status === 'in' ? accountView.state.account.id : null,
          tank,
        )
      ) {
        const shown = tank.version.version;
        if (shown === tank.latestVersion) {
          openWorkshopTank(workshopTankKey({ id: tank.id }));
          return '';
        }
        // An older version: the page holds its build, so the editor opens on it without a second
        // ask of the workshop (which could fail and leave a blank editor), linked to the tank. The
        // design is the one the address `?tank=<id>&version=<n>` makes (`ownVersionDesign`, the
        // same source as `loadWorkshopTank`), not the unsaved copy of another tank's page
        // (`subscriptionDraft`, its own id): the draft is kept under the design's id, so a reload,
        // which opens by the address, must find the same one.
        const held = ownVersionDesign(profile, tank);
        if (!held) return 'This tank cannot be read by this version of the game.';
        openToken.current += 1;
        edit(held, false, false, {
          workshopKey: workshopTankKey({ id: tank.id, version: shown }),
          publishedId: tank.id,
        });
        return '';
      }
      const draft = subscriptionDraft(subscriptionOf(tank));
      if (!draft) return 'This tank cannot be read by this version of the game.';
      editAsDraft(draft);
      return '';
    },
    onUse: (tank, as) => {
      // The version the page shows, named: with none named, a tank of the player's own opens
      // as its working copy and a subscription as the version held, not the one on the page.
      const key = workshopTankKey({ id: tank.id, version: tank.version.version });
      // "Fight it" names the tank as the opponent (`enemy=`), "Try it" as the tank to drive.
      if (as === 'fight') openArenaWith(null, key);
      else openArenaWith(key, null);
    },
    // A report met 401: the pill and the account dialog ask again who is logged in.
    onLoginEnded: () => void account.retry(),
  };
  /**
   * What the workshop's packs page does to the library (decisions 113, 114): a pack is a group of
   * subscriptions, kept in the profile with their codes, so they play with no server. Each answers
   * the sentence the page says.
   */
  const packHandlers: PackHandlers = {
    installedWeek: profile ? installedWeek(profile.subscriptions) : null,
    held: profile
      ? packMembers(profile.subscriptions).map((held) => ({
          id: held.id,
          name: held.name,
          handle: held.handle,
          version: held.version,
        }))
      : [],
    isHeld: (id) => !!profile && !!subscriptionOfId(profile.subscriptions, id),
    // The change is made on the newest profile (an update queued since the last render is not lost);
    // the sentence is of the profile the player saw.
    onInstall: (pack, keep) => {
      if (!profile) return '';
      const now = Date.now();
      updateProfile((p) => installPackProfile(p, pack, new Set(keep), now).profile);
      return installedText(installPackProfile(profile, pack, new Set(keep), now).done);
    },
    onLeave: (keep) => {
      if (!profile) return '';
      updateProfile((p) => leavePackProfile(p, new Set(keep)).profile);
      return leftText(leavePackProfile(profile, new Set(keep)).left);
    },
  };
  /**
   * The arena opens on its address: the tank it names (`?tank=…`) is driven, the last-used one
   * when it names none, and the tank `enemy=` names stands in the field against it.
   */
  function openArenaOn(key: string | undefined) {
    const { tank, enemy } = splitArenaKey(key);
    openArenaWith(tank, enemy);
  }
  function run(command: FrameCommand) {
    if (command.type === 'push' || command.type === 'replace') {
      (command.type === 'push' ? pushAddress : replaceAddress)(
        command.address,
        command.tank ?? null,
      );
      feed({ type: 'settled' }); // a traversal that waited for the push may go on
    } else if (command.type === 'apply') {
      if (command.action === 'open-editor') {
        // Back from an arena test returns to the editor it started from.
        const back = arenaReturn.current;
        if (back) backToEditor(back);
        else if (runReturn.current) leaveRunToEditor();
        else openEditorOn(command.tank);
      } else if (command.action === 'open-arena') openArenaOn(command.tank);
      else if (command.action === 'open-workshop') {
        // A step of the browser's history into the workshop comes from the screen that is shown:
        // its Back button leads there. (From the workshop's own pages it stays as it was.)
        if (screen === 'library' || screen === 'menu') setWorkshopFrom(screen);
        setWorkshopPlace(command.tank ?? null);
        showScreen('workshop');
      } else showScreen(command.action === 'open-library' ? 'library' : 'menu');
    } else {
      // `ask-exit`: the editor opens its dialog or stays inert (either way it stays), or, the new
      // editor, which has no dialog to ask first, leaves at once.
      editorLeft.current = false;
      exitGuard.current?.();
      feed({ type: 'answered', left: editorLeft.current });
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
    sequence.current = createHistory(currentAddress(), currentTank());
    const stop = listenToAddress((address, tank) => {
      // Back or Forward while a workshop tank is being fetched leaves that open: its answer is
      // dropped, and the history goes on from the screen that is still shown.
      const fetching = loading.current !== 0;
      if (fetching) {
        openToken.current += 1;
        loading.current = 0;
      }
      feedLatest.current({ type: 'pop', address, tank });
      if (fetching) feedLatest.current({ type: 'screen' });
    });
    // The moving menu has no React state of its own, so the stage's steps look again.
    const unsubscribe = stage.subscribe({
      beforeStep: () => feedLatest.current({ type: 'settled' }),
    });
    return () => {
      stop();
      unsubscribe();
    };
  }, [stage]);
  if (profile) library.current = profile.tanks;
  // Removed tanks stay as the player's own (G19, decision 199): once per game start, a player who
  // holds subscribed tanks asks the workshop which of them are still there, and the rest become
  // their own tanks, and the player is told once (decision 209, `keepAndTell`). A workshop that does not answer changes nothing, and the game
  // never waits for it. The change waits for a pass of the account sync that is running (one lock),
  // and takes what the profile holds then: a subscription the player removed meanwhile, or the sync
  // took, is left alone, so a tank is made once.
  const removalChecked = useRef(0);
  // The subscriptions as they are now, for an answer that comes in after the player changed them.
  const subscriptionsNow = useRef<readonly Subscription[]>([]);
  subscriptionsNow.current = profile?.subscriptions ?? [];
  useEffect(() => {
    if (!pack || !profile || removalChecked.current === session) return;
    removalChecked.current = session;
    if (profile.subscriptions.length === 0) return;
    void checkSubscriptions(profile.subscriptions).then(({ gone, latest, publishers }) => {
      // The player left this profile meanwhile: the answer is not theirs to act on.
      if (session !== liveSession.current) return;
      // The same answer gave the newest version of the tanks still there: noted, not marked seen,
      // so the library says "Upgrade" with no look at the version picker (decisions 102, 103).
      // Only a version newer than the one known is a change to write.
      const learned = new Map(
        [...latest].filter(([id, version]) =>
          subscriptionsNow.current.some((held) => held.id === id && version > held.latestVersion),
        ),
      );
      // And the publisher's id of a subscription made before the game kept it: filled in from the
      // same answer, with no request of its own, so the library card's author name links.
      const named = new Map(
        [...publishers].filter(([id]) =>
          subscriptionsNow.current.some((held) => held.id === id && held.publisherId === undefined),
        ),
      );
      if (gone.length === 0 && learned.size === 0 && named.size === 0) return;
      void withLibraryLock(() => {
        if (session !== liveSession.current) return;
        // Through the sync's own host: the change shows in the sync's view of the profile at once,
        // before the lock is given to the next pass (a plain `updateProfile` shows there only after
        // the next draw, and that pass would work from the profile as it was). A removed tank
        // becomes the player's own (decision 199); it takes the subscriptions the profile holds
        // now, so one the player or the sync removed meanwhile is left alone.
        // The one function that converts also queues the one-time note (decision 209, shown by the
        // listener below): only a tank that was made just now is told, so a tank another device
        // made and the sync brought down says nothing here (told once per account, by the device
        // that made it), and a start-up that finds nothing new says nothing.
        keepAndTell(syncHost, gone, (kept) =>
          notePublishers(noteLatestVersions(kept, learned), named),
        );
      });
    });
  }, [pack, profile, session]);
  // The note for tanks made from removed subscriptions, from whichever path made them (the
  // start-up check above, or the subscription sync finding the row gone): decision 209.
  useEffect(
    () =>
      onKeptNote((names) =>
        setAddressNoticeState({ text: keptNotice(names), workshop: false, place: undefined }),
      ),
    [],
  );
  // Counting uses (G9): what an earlier visit could not tell the workshop is sent when the game
  // starts, when the network is back and when the page is hidden. It is silent and the game never
  // waits for it; with nothing waiting, no request is made.
  useEffect(() => {
    const reporter = usesReporter();
    // With the photoreal switch on nothing goes to the workshop, not even an earlier visit's uses.
    const send = () => {
      if (!testMode) void reporter.flush();
    };
    const hidden = () => {
      if (document.visibilityState === 'hidden') send();
    };
    send();
    window.addEventListener('online', send);
    document.addEventListener('visibilitychange', hidden);
    return () => {
      window.removeEventListener('online', send);
      document.removeEventListener('visibilitychange', hidden);
    };
  }, []);
  // The tank the address names can change with no screen change (Try It in the arena).
  const shownTankId = shownTank();
  useEffect(() => {
    // Before the start screen is done a loaded address (such as /editor) waits for its area.
    if (pack && loading.current === 0) feedLatest.current({ type: 'screen' });
    opponentSpawned.current = false;
  }, [pack, screen, shownTankId]);
  const settings = profile?.settings;
  // One value for the canvas HUD and the overlays, from the real view, the device kind, the
  // safe-area insets and the weapon panel's height: a change of any of them makes a new one.
  const weaponPanelHeight = world ? firePanelHeight(world.player) : 0;
  const view = useSyncExternalStore(
      subscribeViews,
      () => views.current,
      () => views.current,
    ),
    device = useSyncExternalStore(
      subscribeDevice,
      () => hudEnvironment.current,
      () => hudEnvironment.current,
    );
  const layouts = useRef<{
    view: WindowView;
    device: HudEnvironment;
    height: number;
    layout: HudLayout;
  } | null>(null);
  // The same function serves the viewport's own view listener, so a resized window is drawn with
  // its layout in the same frame, and an unchanged input gives the very same object (the renderer
  // takes a new object to mean a new layout).
  const layoutFor = useCallback(
    (shown: WindowView) => {
      const last = layouts.current;
      if (
        last &&
        last.view === shown &&
        last.device === device &&
        last.height === weaponPanelHeight
      )
        return last.layout;
      const layout = shownHudLayout(
        shown,
        device.kind,
        weaponPanelHeight,
        device.insets,
        DEV_TOOLS_ENABLED,
      );
      layouts.current = { view: shown, device, height: weaponPanelHeight, layout };
      return layout;
    },
    [device, weaponPanelHeight],
  );
  const hudPlacement = useMemo(() => layoutFor(view), [layoutFor, view]);
  // The path Next.js's router holds, for tests: it must follow the address the frame writes.
  const routerPath = usePathname();
  const updateState = {
    runInProgress: world !== null,
    // The Feedback dialog counts as away from the menu: no update dialog or reload takes the focus
    // or the draft from it.
    onMainMenu: !!pack && !!profile && screen === 'menu' && overlay === null && feedback === null,
    unsaved: storageError || startUnsaved,
  };
  const mayReload = mayReloadForUpdate(updateState);
  // The dialog first; the corner notice takes over once it is dismissed.
  const updateDialogShown =
    dismissedUpdate !== undefined &&
    showsUpdateDialog({ ...updateState, updateReady }, updateVersion, dismissedUpdate);
  const atMenu = !!pack && !!profile && screen === 'menu';
  // A new weekly pack is advertised on the menu's Workshop button (workstream G, "Packs"): the list
  // of weeks is asked for once the menu has shown (the workshop's own hook, but its own instance:
  // the menu and the workshop do not share an answer, so a player who opens the packs page for the
  // first time makes one more request from the menu), and a failed or empty answer leaves the
  // button as it was. `packsSeen` is the newest week the player
  // had in front of them when they last opened the packs page, kept on this device.
  const [menuShown, setMenuShown] = useState(false);
  useEffect(() => {
    if (atMenu) setMenuShown(true);
  }, [atMenu]);
  const [packsSeen, setPacksSeen] = useState<string | null>(() => readPacksSeen());
  const menuPacks = usePackList(
    menuShown && asksForPacks(packsSeen, profile ? installedWeek(profile.subscriptions) : null),
  );
  const markPacksSeen = useCallback((week: string) => {
    rememberPacksSeen(week);
    setPacksSeen(week);
  }, []);
  const newPack =
    menuPacks.list.status === 'ready' && unseenWeek(menuPacks.list.value, packsSeen) !== null;
  // Continue also takes up a save of an older version, as far as the plan's fallback goes, and
  // the backup behind a newer one.
  const homeRun = leavingHome ?? savedRun,
    continues = homeRun === 'continue' || homeRun === 'outdated' || homeRun === 'older-backup';
  // A run is never left unsaved without a word: the menu says what a run from Play would do, and
  // a run that is not saved says so while it goes on. This notice is also the only warning before
  // Continue replaces a save of another version.
  const saveNotice = storageError
    ? 'LOCAL SAVING UNAVAILABLE'
    : atMenu && savedRun === 'unusable'
      ? 'SAVED RUN COULD NOT BE READ · PLAY WILL NOT SAVE · NEW GAME REPLACES IT'
      : atMenu && savedRun === 'outdated'
        ? 'THE GAME WAS UPDATED · CONTINUE RESTARTS THE RUN AT YOUR LEVEL WITH YOUR TANKS'
        : atMenu && savedRun === 'newer'
          ? 'SAVED RUN IS FROM A NEWER VERSION · PLAY WILL NOT SAVE · NEW GAME REPLACES IT'
          : atMenu && savedRun === 'older-backup'
            ? 'SAVED RUN IS FROM A NEWER VERSION · CONTINUE PLAYS ITS BACKUP WITHOUT SAVING · NEW GAME REPLACES IT'
            : atMenu && savedRun === 'keep'
              ? 'SAVED RUN NOT AVAILABLE · PLAY MAY NOT SAVE'
              : world && runUnsaved
                ? 'THIS RUN IS NOT SAVED'
                : startUnsaved
                  ? 'CHANGES MAY NOT BE SAVED'
                  : '';
  // A reload asked for and still on its way is dropped as soon as it may not happen any more, for
  // instance when the player starts a run. In the commit itself: no takeover can come between.
  useLayoutEffect(() => {
    if (!mayReload) appUpdate.cancel();
  }, [appUpdate, mayReload]);
  // The start screen is stuck: every failed round asks the server for a newer version, and one that
  // is ready is taken without a word. Dropped when loading goes on or a report opens meanwhile.
  useEffect(() => {
    if (startStuck) appUpdate.check();
  }, [appUpdate, startStuck]);
  const takesUpdate = takesUpdateAtStart({
    // Only a version that is known: the page is loaded once for each.
    updateReady: updateVersion !== '',
    onStartScreen: !pack,
    stuck: startStuck > 0,
    dialogOpen: feedback !== null,
  });
  useLayoutEffect(() => {
    if (!takesUpdate) return;
    appUpdate.apply();
    return () => appUpdate.cancel();
  }, [appUpdate, takesUpdate]);
  return (
    <main
      ref={shell}
      className="site-shell"
      data-window-view=""
      // A chosen draw size; without one (no profile yet, or none chosen) the stylesheet's default
      // for the device is in charge.
      style={
        settings?.drawSize != null
          ? ({ '--draw-size': settings.drawSize } as CSSProperties)
          : undefined
      }
      data-router-path={routerPath}
      onPointerDownCapture={() => audioOutput.unlock()}
      // A touch counts as a user gesture for audio only when the finger lifts.
      onPointerUpCapture={() => audioOutput.unlock()}
      // A press from assistive technology may come as a click alone.
      onClickCapture={() => audioOutput.unlock()}
      onKeyDownCapture={() => audioOutput.unlock()}
    >
      <div ref={fitProbe} className="stage-fit-probe" aria-hidden="true" />
      {/* Here and not on the loading screen: it still says "Ready" when that screen has gone. */}
      <LoadingAnnouncer message={pack ? LOADING_WORDS.ready : said.words} repeat={said.repeat} />
      <div className="stage-frame">
        <div ref={stageSpace} className="stage-space">
          <MainStage runtime={stage} views={views} reef={menuReef}>
            {!pack ? (
              <AssetGate
                reporting={feedback !== null}
                onReady={startProfile}
                onSay={sayLoading}
                onReport={openLoadingReport}
                onStuck={setStartStuck}
              />
            ) : null}
            {pack && profile && (screen === 'menu' || leavingHome !== null) ? (
              <HomeMenu
                left={screen !== 'menu'}
                look={profile.settings.look}
                // The tank the main button starts with: the saved run's, else a new run's.
                tank={(continues && profile.progression.at(-1)) || STARTER}
                stage={stage}
                motion={menuMotion}
                covered={
                  screen !== 'menu' ||
                  overlay !== null ||
                  updateDialogShown ||
                  accountOpen ||
                  importItems !== null ||
                  feedback !== null
                }
                main={homeRun === 'unknown' ? 'loading' : continues ? 'continue' : 'play'}
                replaceable={homeRun === 'unusable' || homeRun === 'newer'}
                workshopNew={newPack}
                overlayRoot={menuOverlay}
                onPop={(radius) => audio?.playPop(radius)}
                onAction={(name) => {
                  if (menuMotion.busy || resuming.current) return;
                  if (name === 'play_btn') {
                    if (continues) void resumeRun();
                    else if (savedRun !== 'unknown') quickPlay();
                  } else if (name === 'sources_btn') {
                    if (savedRun === 'unknown') return;
                    // Over a run that can be continued, the sources are the next game's: the
                    // way there asks first, as New game does (a run started from the screen
                    // would not be saved beside that save).
                    if (continues) {
                      if (!menuMotion.open()) return;
                      setOverlay('new-game');
                    } else openSources();
                  } else if (name === 'newGame_btn') {
                    if (!menuMotion.open()) return;
                    setOverlay('new-game');
                  } else if (name === 'settings_btn') {
                    if (!menuMotion.open()) return;
                    setOverlay('settings');
                  } else if (name === 'enemyCreator_btn') {
                    edit(newEnemyTank(profile?.name));
                  } else if (name === 'partsPacks_btn') showScreen('library');
                  else if (name === 'workshop_btn') openWorkshopFrom('menu');
                  else if (name === 'arena_btn') showScreen('arena');
                }}
              />
            ) : null}
            {pack &&
            profile &&
            (inPlay || (screen === 'creator' && editor?.returnTo === 'game')) &&
            world ? (
              <>
                <GameViewport
                  key={session}
                  world={world}
                  pack={pack}
                  settings={profile.settings}
                  audio={audio}
                  stage={stage}
                  renderScale={renderScale}
                  views={views}
                  layout={hudPlacement}
                  layoutFor={layoutFor}
                  insets={device.insets}
                  // The pause screen's settings are read against a clean picture, and the arena's
                  // field has no tutorial to tell.
                  // Nor under a pause button's words while a finger holds them up.
                  hideCaptions={overlay === 'settings' || pauseHint || world.arena}
                  // On an upright phone the tank goes too, behind settings and tank information.
                  hideAvatar={overlay === 'settings' || pauseInfo}
                  pace={world.arena || DEV_TOOLS_ENABLED ? pace : 1}
                  onStickHeld={world.arena ? setStickHeld : undefined}
                  isUpgradeOpen={() => upgradeRef.current !== null}
                  closePause={() => pauseControls.current?.closeByPad()}
                  onChange={refresh}
                  // A run whose picture is broken is saved at once: it may never go on.
                  onHold={() => keeper.current?.holdSave()}
                  onReport={openLoadingReport}
                  onReady={() => {
                    if (startingWorld.current !== world) return;
                    startingWorld.current = null;
                    stage.effects.flash();
                  }}
                  // The HUD comes with the first picture (the viewport shows it with the flash).
                  onShown={() => {
                    setFramedWorld(world);
                  }}
                />
                {photorealWanted(photoreal.mode, profile.settings.look) &&
                framedWorld !== world ? null : (
                  <GameHud
                    world={world}
                    layout={hudPlacement}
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
                      world.command({ type: 'open-edit-offers' });
                      openUpgradeMenu(world, false);
                      setOverlay('edit-choice');
                      refresh();
                    }}
                  />
                )}
                {DevTools ? (
                  <DevTools
                    world={world}
                    place={hudPlacement.devToolsRect}
                    onCommand={(command) => {
                      const done = world.command(command);
                      refresh();
                      return done;
                    }}
                    pace={pace}
                    onPace={setPace}
                    onSendPerformance={(report) => {
                      // Typing the note must not steer the tank: the run pauses under the dialog.
                      if (world.mode === 'playing') world.command({ type: 'pause' });
                      openFeedback(report);
                    }}
                  />
                ) : null}
                {upgrade ? <UpgradeBackdrop menu={upgrade.menu} /> : null}
                {screen === 'arena' &&
                world.arena &&
                (world.mode === 'playing' || world.mode === 'paused') ? (
                  <ArenaPanel
                    world={world}
                    enemies={arenaEnemies}
                    subscribedEnemies={subscribedEnemies}
                    weeklyEnemies={weeklyEnemies}
                    shown={world.mode === 'playing'}
                    stickHeld={stickHeld}
                    open={device.kind !== 'phone'}
                    // Under the weapon panel; upright, where the panel is as wide as the
                    // screen, under the minimap too.
                    top={
                      Math.max(
                        hudPlacement.rects.weapons.y + weaponPanelHeight,
                        hudPlacement.upright
                          ? hudPlacement.rects.minimap.y + hudPlacement.rects.minimap.height
                          : 0,
                      ) + 4
                    }
                    pace={pace}
                    onPace={setPace}
                    onCommand={(command) => {
                      const done = world.command(command);
                      // The built-in enemy last spawned is the opponent the address names; a
                      // tank only the library holds is not named (decision 187), and takes the
                      // place of a built-in one.
                      if (done && command.type === 'arena-spawn-enemy') {
                        const named = ENEMIES.some((design) => design.id === command.id)
                          ? builtinTankKey(command.id)
                          : builtinIdOfKey(arenaEnemyKey) !== null
                            ? null
                            : arenaEnemyKey;
                        if (named !== arenaEnemyKey) {
                          // The address changes with no new place: its entry is rewritten.
                          opponentSpawned.current = true;
                          // A workshop opponent the address named is no longer named: the next
                          // World does not stand it in the field again.
                          if (workshopReferenceOfKey(arenaEnemyKey))
                            opponentToPlace.current = false;
                          setArenaEnemyKey(named);
                        }
                      }
                      refresh();
                    }}
                    onImportTank={copyToLibrary}
                    onTryTank={tryCodeInArena}
                    shareOf={() =>
                      arenaShare(
                        // (The tanks and subscriptions as they are when Share is pressed.)
                        profile,
                        world.player.design,
                        // The address key names the driven tank only when one is driven by it.
                        arenaChoice ? arenaTankKey : null,
                        // The opponent in the field, named in the link too (`enemy=`).
                        arenaEnemyKey,
                        !!arenaChoice,
                      )
                    }
                    onEditTank={editAsDraft}
                    onReference={openReferencePage}
                    onRestart={restartArena}
                  />
                ) : null}
                {inPlay &&
                world.mode === 'paused' &&
                (overlay === null || overlay === 'settings') ? (
                  <PausePanel
                    controls={pauseControls}
                    pack={pack}
                    poses={world.poses}
                    closeKey={profile.settings.h5}
                    onResume={() => {
                      world.command({ type: 'resume' });
                      refresh();
                    }}
                    onSettings={() => setOverlay('settings')}
                    onInfoChange={setPauseInfo}
                    onHintHeld={setPauseHint}
                    tank={world.player}
                    stage={stage}
                    covered={overlay === 'settings'}
                    efficient={profile.settings.efficient}
                    onMenu={menu}
                    renderScale={renderScale}
                    onFeedback={() => openFeedback()}
                    away={feedback !== null}
                  />
                ) : null}
                {upgrade ? (
                  <UpgradePanel
                    menu={upgrade.menu}
                    active={screen === 'game' && (upgrade.automatic || overlay === 'edit-choice')}
                    current={world.player.design}
                    suggested={upgrade.suggested}
                    tanks={upgrade.tanks}
                    favorites={upgradeFavorites}
                    onFavorite={(tank) =>
                      runProfileUpdate((p) =>
                        // Un-favouriting the shown tank removes the favourite from every copy.
                        upgradeFavorites.includes(tank.id)
                          ? {
                              ...p,
                              favoriteTanks: withoutSameTank(p.favoriteTanks, tank, heldTanks),
                            }
                          : setFavorite(p, tank.id, true),
                      )
                    }
                    onSelect={(tank) => {
                      const type = upgrade.automatic ? 'place-upgrade' : 'edit-player';
                      if (!world.command({ type, design: tank })) return;
                      // A subscribed workshop tank the player takes is one use of it (G9).
                      runUses.addUses(profile.id, usesOfDesigns([tank], profile.subscriptions));
                      upgrade.menu.beginClosing();
                      refresh();
                    }}
                    onEdit={(tank) => edit(tank, upgrade.automatic)}
                    // Back is only in the menu that Edit opened: nothing was chosen, so it ends
                    // like the old NO did (`cancel-edit`, which resumes the game).
                    onBack={upgrade.automatic ? undefined : () => upgrade.menu.complete()}
                  />
                ) : null}
                {inPlay && world.mode === 'secondary-help' ? (
                  <SecondaryHelpPanel
                    layout={hudPlacement}
                    binding={profile.settings.h8}
                    onClose={() => {
                      world.command({ type: 'close-secondary-help' });
                      refresh();
                    }}
                  />
                ) : null}
                {screen === 'game' && world.mode === 'won' && win ? (
                  <WinPanel screen={win} />
                ) : null}
              </>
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
              {pack && profile && overlay === 'new-game' ? (
                <Dialog title="Start a new game?" onClose={closeOverlay}>
                  <p>Your saved run will be replaced when the new game starts.</p>
                  <div className="dialog-actions" style={{ justifyContent: 'flex-end' }}>
                    <Pill onClick={closeOverlay}>CANCEL</Pill>
                    <Pill
                      tone="sun"
                      onClick={() => {
                        replaceSave.current = true;
                        setContinueRun(false);
                        setOverlay('sources');
                      }}
                    >
                      NEW GAME
                    </Pill>
                  </div>
                </Dialog>
              ) : null}
              {updateDialogShown ? (
                <Dialog title="An update is available" onClose={dismissUpdate}>
                  <p>A new version of the game is ready.</p>
                  <div className="dialog-actions" style={{ justifyContent: 'flex-end' }}>
                    <Pill onClick={dismissUpdate}>DISMISS</Pill>
                    <Pill tone="sun" onClick={() => appUpdate.apply()}>
                      UPDATE NOW
                    </Pill>
                  </div>
                </Dialog>
              ) : null}
              {pack && profile && overlay === 'sources' ? (
                <EnemySourcesScreen
                  choice={sourcesDraft ?? profile.enemySources}
                  library={profile.tanks}
                  subscribed={subscribedEnemies}
                  weekly={weeklyEnemies}
                  weeklyWeek={installedWeek(profile.subscriptions)}
                  useAvatars={continueRun}
                  canUseAvatars={profile.progression.length > 0}
                  onChange={setSourcesDraft}
                  onUseAvatars={setContinueRun}
                  onPlay={startRun}
                  onClose={closeOverlay}
                />
              ) : null}
            </fieldset>
          </MainStage>
        </div>
      </div>
      {/* The settings fill the window, beside the stage: from the menu, and over a paused run. */}
      {pack &&
      settings &&
      overlay === 'settings' &&
      (screen === 'menu' || (inPlay && world?.mode === 'paused')) ? (
        <SettingsScreen
          settings={settings}
          onChange={settingsChange}
          onClose={closeOverlay}
          onAccount={screen === 'menu' ? () => setAccountOpen(true) : undefined}
          duringRun={
            screen === 'menu'
              ? undefined
              : {
                  pauseKey: settings.h5,
                  onPlayOn: () => {
                    closeOverlay();
                    pauseControls.current?.resumeFromSettings();
                  },
                }
          }
        />
      ) : null}
      {/* The account pill sits in the window's corner on the menu; its dialog spans the window. */}
      {pack && profile && screen === 'menu' && overlay === null ? (
        <AccountPill session={account} onOpen={() => setAccountOpen(true)} covered={accountOpen} />
      ) : null}
      {/* The menu's Feedback button (decision 3): never over the game. */}
      {pack && profile && screen === 'menu' && overlay === null ? (
        <FeedbackPill onOpen={() => openFeedback()} covered={feedback !== null || accountOpen} />
      ) : null}
      {feedback && (feedback.loading || (pack && profile)) ? (
        <FeedbackDialog
          details={feedback.details}
          files={feedback.files}
          performance={feedback.performance}
          prefill={
            feedback.loading
              ? { message: LOADING_REPORT_MESSAGE, category: LOADING_REPORT_CATEGORY }
              : undefined
          }
          showEverything={feedback.loading}
          onClose={() => setFeedback(null)}
        />
      ) : null}
      {pack && profile && accountOpen ? (
        <AccountDialog
          session={account}
          onClose={() => setAccountOpen(false)}
          profileName={profile.name}
          onRename={renameProfile}
        />
      ) : null}
      {pack && profile && importItems && !accountOpen ? (
        <ImportDialog
          offer={importItems}
          client={accountApi()}
          onClose={() => {
            // The tanks the offer did not send stay on the device, in every profile it covered (the
            // sync holds back what the player did not bring; one that was sent is linked to its
            // copy). The profile in play is known by its id here, the others by the reader's.
            if (accountView.state.status === 'in') {
              const slot = getSelectedSlot();
              const byProfile = new Map<string, string[]>();
              for (const item of importItems) {
                const owner = item.slot === slot ? profile.id : item.profileId;
                if (owner) byProfile.set(owner, [...(byProfile.get(owner) ?? []), item.tank.id]);
              }
              for (const [owner, ids] of byProfile)
                holdBack(browserSyncStore(), owner, accountView.state.account.id, ids);
            }
            setImportItems(null);
          }}
        />
      ) : null}
      {/* The version picker is a window-sized pop-up of the library: real pixels, like the editor. */}
      {pack && profile && screen === 'library' && pickingId
        ? (() => {
            const picking = profile.subscriptions.find((held) => held.id === pickingId);
            return picking ? (
              <div className="vp-window">
                <VersionPicker
                  key={`${session}:${picking.id}`}
                  subscription={picking}
                  // The newest version the workshop has is noted first, and the versions its list
                  // showed then count as seen: the picker is open (decision 128). Only up to that
                  // list: a version the game heard of from the start-up check that this (possibly
                  // cached, older) list does not hold stays unseen.
                  onLatest={(latest, uses) =>
                    updateProfile((p) =>
                      markSeenProfile(
                        noteLatestProfile(p, picking.id, latest, uses),
                        picking.id,
                        latest,
                      ),
                    )
                  }
                  onPick={(tank) => updateProfile((p) => pickVersionProfile(p, tank, Date.now()))}
                  onClose={() => setPickingId(null)}
                />
              </div>
            ) : null;
          })()
        : null}
      {/* The new editor fills the window, so it sits beside the stage, not in its scaled box. */}
      {pack && profile && screen === 'creator' && editor ? (
        <EditorScreen
          key={`${session}:${editor.initial.id}`}
          initial={editor.initial}
          initialHistory={editor.history}
          initialRedo={editor.redo}
          resumed={editor.resumed ?? false}
          unsaved={editor.unsaved}
          savedBuild={editor.savedTank}
          backLabel={
            editor.returnTo === 'library'
              ? 'Library'
              : editor.returnTo === 'game'
                ? 'Upgrade'
                : editor.returnTo === 'arena'
                  ? 'Arena'
                  : editor.returnTo === 'workshop'
                    ? 'Workshop'
                    : 'Menu'
          }
          level={editor.returnTo === 'game' ? (world?.editorLimits.level ?? 1) : PLAYER_MAX_LEVEL}
          run={
            editor.returnTo === 'game'
              ? {
                  // With unlock-all on, the editor gets the unlocked limits, not the level's.
                  maxTier: world ? world.editorLimits.maxTier : classLimitForLevel(0, false),
                  unlockedParts: world?.editorLimits.unlockedParts,
                }
              : undefined
          }
          maxTier={editorMaxTier(
            profile.progression.length - 1,
            profile.achievements,
            editor.initial.classId,
          )}
          onWork={keepWork}
          onExit={exitEditor}
          onSave={saveTank}
          publish={
            editor.returnTo === 'game'
              ? undefined
              : {
                  session: account,
                  client: accountApi(),
                  link: (() => {
                    const held = editedLink(profile, {
                      ownTank: editor.ownTank,
                      publishedId: editor.publishedId,
                    });
                    return held
                      ? {
                          id: held.id,
                          version: held.version,
                          // The name it was published under, not the library's (they may differ).
                          name: held.name ?? editor.initial.name,
                          identity: held.identity,
                          roles: held.roles,
                        }
                      : null;
                  })(),
                  onPublished: afterPublish,
                }
          }
          onTestInArena={testFromEditor}
          onReference={openReferencePage}
          onPlay={playFromEditor}
          exitGuard={exitGuard}
        />
      ) : null}
      {/* My tanks fills the window too, beside the stage: its cards are the workshop's, in real pixels. */}
      {pack && profile && screen === 'library' ? (
        <TankLibrary
          key={session}
          tanks={profile.tanks}
          subscriptions={profile.subscriptions}
          changed={profile.libraryChanged}
          published={profile.published}
          onCopy={copySubscribed}
          onUnsubscribe={(subscription) =>
            updateProfile((p) => unsubscribeProfile(p, subscription.id))
          }
          onOpenVersions={setPickingId}
          onBack={() => showScreen('menu')}
          onWorkshop={() => openWorkshopFrom('library')}
          onEdit={(t) => edit(t, false, undefined, { ownTank: t.id })}
          onEditCode={editAsDraft}
          // "Remix a built-in" (decisions 69, 70): an unsaved copy in the editor, kept as the draft
          // `remix:<built-in id>`; it joins My tanks only when saved.
          onRemix={(design) => edit(builtInRemixDraft(design, profile?.name), false, false)}
          onTry={tryInArena}
          onTryCode={tryCodeInArena}
          onReference={openReferencePage}
          onPublisher={openPublisherFromLibrary}
          onImport={copyToLibrary}
          accountSection={
            accountView.state.status === 'in' ? (
              <LibrarySyncSection view={librarySync} onSyncNow={() => setSyncNow((n) => n + 1)} />
            ) : null
          }
          onDelete={(tank) => {
            endDraft(editorDraftKey(tank));
            updateProfile((p) => ({ ...p, tanks: removeViewerTank(p.tanks, tank) }));
          }}
        />
      ) : null}
      {/* The workshop fills the window too, beside the stage. */}
      {pack && profile && screen === 'workshop' ? (
        <WorkshopScreen
          key={session}
          tail={workshopPlace}
          tankHandlers={tankHandlers}
          packHandlers={packHandlers}
          onAccountChanged={() => void account.retry()}
          account={account}
          accountOpen={accountOpen}
          onOpenAccount={() => setAccountOpen(true)}
          onPacksSeen={markPacksSeen}
          onImportTank={copyToLibrary}
          onTryTank={tryCodeInArena}
          onEditTank={editAsDraft}
          onPlace={(place: WorkshopPlace) => setWorkshopPlace(workshopTail(place) || null)}
          backLabel={workshopFrom === 'library' ? 'My tanks' : 'Menu'}
          onBack={() => showScreen(workshopFrom === 'library' ? 'library' : 'menu')}
        />
      ) : null}
      {/* The notices over the bottom of the window take no room from the stage. They stack, so
          that no two overlap; on a short menu they keep to a corner, clear of the buttons. */}
      <div
        className="notices"
        data-menu={atMenu || undefined}
        // Under the Feedback dialog (which draws above them) they take no focus or presses.
        inert={updateDialogShown || feedback !== null}
      >
        <UpdateNotice
          shown={showsUpdateNotice({ ...updateState, updateReady }) && !updateDialogShown}
          onReload={() => appUpdate.apply()}
        />
        <AddressNotice
          text={addressNotice.text}
          onDismiss={() => setAddressNotice('')}
          onWorkshop={addressNotice.workshop ? openWorkshopFromNotice : undefined}
        />
        <KeysNotice
          text={
            updateState.onMainMenu && profile && !profile.unsetKeysNoticeDismissed
              ? unsetKeysNotice(profile.settings)
              : ''
          }
          onDismiss={() => updateProfile((p) => ({ ...p, unsetKeysNoticeDismissed: true }))}
        />
        <p className="save-notice" aria-live="polite">
          {saveNotice}
        </p>
      </div>
    </main>
  );
}
