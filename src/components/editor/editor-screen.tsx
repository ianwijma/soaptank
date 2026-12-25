'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { CREATOR_AUTHOR, creatorSavePrerequisite } from '@/game/core/creator-save';
import type { EditorWork } from '@/game/core/editor-session';
import { editorStatsBar } from '@/game/core/editor-stats-bar';
import { PLAYER_MAX_CLASS } from '@/game/core/tiers';
import type { TankDesign, TankPart, Vec } from '@/game/core/types';
import type { WorkshopReference } from '@/game/core/workshop-reference';
import { withCalculatedFields } from '@/game/simulation/design-stats';
import { addPart } from '@/game/simulation/editor-add';
import { partById } from '@/game/data/catalog';
import { paletteState, type PaletteContext } from '@/game/simulation/editor-palette';
import {
  acceptedEditorParts,
  canRedoEditor,
  canUndoEditor,
  initialEditorSnapshots,
  recordEditorEdit,
  redoEditorStep,
  undoEditorStep,
  type EditorSnapshots,
  type EditorTimeline,
} from '@/game/simulation/editor-history';
import { modeAxes, modeOps, setGroupMode, type MirrorMode } from '@/game/simulation/editor-mirror';
import { validPlacement } from '@/game/simulation/editor-placement';
import {
  type PartSelection,
  emptySelection,
  removeParts,
} from '@/game/simulation/editor-selection';
import {
  liveSelection,
  selectionLeaders,
  selectionMirrorMode,
  selectionSummary,
  wholeGroups,
} from '@/game/simulation/editor-selection-summary';
import { editorKeyAction } from '@/game/simulation/editor-keys';
import {
  type NudgeStep,
  moveSelectionTo,
  nextNudgeStep,
  nudgeParts,
  setRotation,
  setHit,
  setScale,
} from '@/game/simulation/editor-transform';
import {
  EMPTY_CREATOR_SUBMISSION,
  MEMORY_ONLY_MESSAGE,
  editorSaveBlock,
  savedTankName,
  type CreatorSaveResult,
} from '@/game/simulation/editor-save';
import { editorSaveCheck } from '@/game/simulation/editor-validation';
import { tankStats } from '@/game/simulation/tank-stats';
import type { AccountClient } from '@/game/services/account-client';
import type { AccountSession } from '@/game/services/account-session';
import type { Published } from '@/game/services/account-publish';
import { readEditorAnimation, rememberEditorAnimation } from '@/game/services/editor-animation';
import { photorealPicturesWantedNow } from '@/game/services/photoreal-store';
import { savedRoles, withRoles, type TankRoles } from '@/game/services/tank-code-build';
import { Panel, Pill } from '../kit/kit';
import { Icon } from '../ui';
import { PublishDialog, type PublishTarget } from '../publish-dialog';
import {
  changedSincePublished,
  ownShare,
  type OwnShare,
  type PublishedRoles,
} from '@/game/core/published';
import { keptPublishBlock } from '@/game/core/kept-tank';
import { remixLabel } from '@/game/core/remix-mark';
import { tankLink } from '@/game/core/workshop-tank-page';
import { SharePanel } from '../share-panel';
import { TankCodeDialog } from '../tank-code-dialog';
import { EditorAvailable } from './editor-available';
import { DrawingBoundary } from '../drawing-boundary';
import type { EditorView } from '@/game/core/editor-view';
import { EditorCanvas } from './editor-canvas';
import { EditorLeftDock } from './editor-left-dock';
import { EditorMirrorDock } from './editor-mirror-dock';
import { EditorPhoneHistory } from './editor-phone-history';
import { EditorPhoneTabs } from './editor-phone-tabs';
import { EditorPlaced } from './editor-placed';
import { EditorRightDock } from './editor-right-dock';
import { EditorSand } from './editor-sand';
import { EditorFacts, EditorMeters, EditorStatsBar } from './editor-stats-bar';
import { EditorTopBar } from './editor-top-bar';
import { usePhoneUpright } from './use-phone-upright';
import './editor.css';

/** A press in a field: it types, so no key of the editor applies. */
const inField = (target: EventTarget | null) =>
  target instanceof Element &&
  target.closest(
    'input:not([type="range"]), textarea, select, [contenteditable=""], [contenteditable="true"]',
  ) !== null;
/** A slider or a tab uses the arrows itself; Delete, Ctrl+Z and the rest stay the editor's. */
const usesArrows = (target: EventTarget | null) =>
  target instanceof Element &&
  target.closest('input[type="range"], [role="tab"], [role="slider"]') !== null;

/** The highest tier a tank may have in the standalone editor. */
const MAX_TIER = PLAYER_MAX_CLASS;
/**
 * A brand-new tank, the one the menu's creator opens (decision 169): it starts with both role
 * boxes ticked, so its one role is the player's (decision 40: the stats and the parts on offer
 * follow "usable by the player"). A tank that is already stored, a code's tank and a draft that
 * holds roles keep the roles they have. A draft of a new tank that holds no marks (nothing on it
 * to carry them) keeps its one role: the player's (both ticked, which an empty tank cannot tell
 * from "the player only") or the enemy's, as drafts made before this decision were.
 */
const startsWithBothRoles = (tank: TankDesign, resumed: boolean) =>
  tank.id === 'new' &&
  // A remix of a built-in keeps the role of the built-in (decision 70).
  tank.remixOf?.kind !== 'builtin' &&
  savedRoles(tank) === null &&
  (!resumed || tank.avatar);
const BOTH_ROLES: TankRoles = { enemy: true, player: true };
/**
 * The design as the session keeps it: the roles ticked go with it in its code, so a resumed draft
 * shows them too. While the parts make no tank for the role, it is the design as it is.
 */
function withKeptRoles(design: TankDesign, roles: TankRoles | null): TankDesign {
  if (!roles) return design;
  try {
    return withRoles(design, roles);
  } catch {
    return design;
  }
}
/**
 * What the library was last given, as the editor compares it (`savedAt`): the parts, the name and
 * the roles of the tank a Save wrote. An editor that comes back from the arena starts from it, so
 * "saved" is true exactly while the work is that build (an undo back to it included), as before
 * the arena; a draft made after the save differs, so the work is then unsaved.
 */
function savedAtOf(saved: TankDesign) {
  const roles = savedRoles(saved) ?? { enemy: !saved.avatar, player: saved.avatar };
  return {
    parts: JSON.stringify(saved.parts),
    name: saved.name,
    roles: JSON.stringify({ enemy: roles.enemy, player: roles.player }),
  };
}
/** The mirror mode new parts are placed with until the player picks one: today's top-bottom. */
const FIRST_MIRROR_MODE: MirrorMode = 'top-bottom';

/**
 * The new tank editor's frame (plan, workstream E; the editor everywhere since step 9, row E21):
 * the top bar, three docks and the stats bar, laid out over the whole
 * window. The canvas shows the tank with zoom, pan and a mini-map; the docks are empty slots that
 * the steps after this one fill. Back, Undo and Redo work and the stats follow the build, which the
 * session keeps as it does for the old editor.
 */
export function EditorScreen({
  initial,
  initialHistory,
  initialRedo,
  resumed,
  unsaved = false,
  backLabel,
  level,
  run,
  maxTier: openMaxTier,
  onWork,
  onExit,
  onSave,
  onTestInArena,
  onReference,
  onPlay,
  exitGuard,
  publish,
  savedBuild,
}: {
  /**
   * The tank the last Save wrote, when the editor comes back (from the arena) on that very build:
   * it is saved still, so Save says "Saved" and Publish takes that tank, not a second copy.
   */
  savedBuild?: TankDesign | null;
  /**
   * Publishing from the editor (workstream G, G3): the login state, the client, the tank's link
   * when it was published before (the next version goes to it), and what to do once it is out.
   * Absent: Publish stays off.
   */
  publish?: {
    session: AccountSession;
    client: Pick<AccountClient, 'request'>;
    link: {
      id: string;
      version: number;
      name: string;
      identity?: string;
      roles?: PublishedRoles;
    } | null;
    onPublished: (tank: TankDesign, result: Published) => void;
  };
  initial: TankDesign;
  /** The undo history of work taken up again; absent for a tank just opened. */
  initialHistory?: EditorSnapshots;
  /** What undo took away from that work. */
  initialRedo?: EditorSnapshots;
  /** The session already held a draft of this tank. */
  resumed: boolean;
  /** The device refused the draft earlier in this session (coming back from the arena). */
  unsaved?: boolean;
  /** Where Back goes (the screen the editor was opened from). */
  backLabel: string;
  /** The level that sets the gun points allowed. */
  level: number;
  /**
   * Set when the editor was opened during a run (decision 42, "run mode"): the tank is played as
   * the player's, the level's limits hold (`maxTier`, the parts `unlockedParts` names), there is no
   * Enter tank code, Share, Publish or Test in arena, and a save that was taken leaves the editor
   * (the run goes on with the tank). Back returns to the upgrade screen.
   */
  run?: { maxTier: number; unlockedParts?: readonly number[] };
  /** Outside a run: the highest tier this profile builds (tier 7 and 8 need the first boss win). */
  maxTier?: number;
  /**
   * The build and its history, each time an edit has changed them. It answers whether the device
   * holds the draft (false: only the session does, a reload would lose it).
   */
  onWork?: (work: EditorWork) => boolean | void;
  /** Leaves the editor. `back`: by Back (a run returns to its upgrade screen), not by a save. */
  onExit: (back?: boolean) => void;
  /**
   * Writes the finished tank to the library, by the rules the old creator's Save used (a new
   * library tank each time); answers the saved tank, or why it was refused.
   */
  onSave: (tank: TankDesign) => CreatorSaveResult;
  /**
   * Drives (a player tank) or fights (an enemy tank) the finished build in the test arena. The work
   * is already in the session (or, once saved, the `work` holds it: a save ends the draft), and the
   * arena returns here when it is left, with the work as it was, its undo and redo included.
   */
  onTestInArena: (tank: TankDesign, work: EditorWork) => void;
  /**
   * A workshop link pasted into the code window: the editor is left for that tank's workshop page.
   * The work stays as the draft it already is.
   */
  onReference: (reference: WorkshopReference) => void;
  /**
   * Starts a quick-play run that holds the finished build as it is (saved or not). The work is
   * already in the session, and leaving the run returns here.
   */
  onPlay: (tank: TankDesign) => void;
  /** Holds the exit request for the browser's Back; the editor has no dialog to ask first. */
  exitGuard?: { current: (() => boolean) | null };
}) {
  // The canvas's view, above the boundary that may have to make the canvas again.
  const keptView = useRef<EditorView | null>(null);
  const [design, setDesign] = useState<TankDesign>(() => ({
    ...structuredClone(initial),
    ...(startsWithBothRoles(initial, resumed) ? { avatar: true } : {}),
  }));
  const [timeline, setTimeline] = useState<EditorTimeline>(() => ({
    history: initialHistory ?? initialEditorSnapshots(initial.parts),
    redo: initialRedo ?? [],
  }));
  // The mode new parts are placed with (the dock acts on the selection too, once parts can be
  // selected); the mirror lines on the canvas follow it.
  const [mirror, setMirror] = useState<MirrorMode>(FIRST_MIRROR_MODE);
  const [picked, setPicked] = useState<PartSelection>(emptySelection);
  // Parts that an undo, a load or a drag merge took away are no longer selected.
  const selection = useMemo(() => liveSelection(design.parts, picked), [design.parts, picked]);
  const selectedMode = useMemo(
    () => selectionMirrorMode(design.parts, selection),
    [design.parts, selection],
  );
  // The dock and the lines show the selection's mode, or the one for new parts with none selected.
  const shownMode = selectedMode ?? mirror;
  const lines = useMemo(
    () => modeAxes(shownMode === 'mixed' ? 'four-way' : shownMode),
    [shownMode],
  );
  // The canvas animation (decision 156): off until switched on in the top right menu, then
  // remembered on this device.
  const [animate, setAnimate] = useState(readEditorAnimation);
  function toggleAnimation() {
    rememberEditorAnimation(!animate);
    setAnimate(!animate);
  }
  const [touched, setTouched] = useState(false);
  const [deviceFailed, setDeviceFailed] = useState(unsaved);
  // The part armed for placing, and why the last placing was refused.
  const [chosen, setChosen] = useState<number | null>(null);
  const [message, setMessage] = useState('');
  const nextKey = useRef(0);
  // The windows over the editor: the tank code window and the share panel (the tank it shares).
  const [entering, setEntering] = useState(false);
  // The tank being shared, and what Share gives for it, worked out when it was pressed (it hashes
  // the tank's parts).
  const [sharing, setSharing] = useState<{ tank: TankDesign; give: OwnShare } | null>(null);
  // The publish flow, open on the saved tank it publishes (null: closed).
  const [publishing, setPublishing] = useState<PublishTarget | null>(null);
  // The tank the last save wrote to the library, for Publish to take.
  const savedTank = useRef<TankDesign | null>(savedBuild ?? null);
  // The roles the player ticked in the Save step (decision 40): null until they have (or the
  // tank's code holds some), then the tank is saved with both marks in its code. Until then the
  // boxes show the one role the tank has. A brand-new tank has both ticked from the start (169).
  const [roles, setRoles] = useState<TankRoles | null>(() =>
    startsWithBothRoles(initial, resumed) ? BOTH_ROLES : savedRoles(initial),
  );
  // What the last button press could not do, said in words until the next press.
  const [notice, setNotice] = useState('');
  // The New look: the canvas lies on the sand and the tank is the photoreal one (decision 290).
  const [photoreal] = useState(photorealPicturesWantedNow);
  // Whether the remix of a built-in has been saved (decision 73): the banner goes with the save.
  const [remixSaved, setRemixSaved] = useState(false);
  const builtInRemix =
    !run && !remixSaved && design.id === 'new' && design.remixOf?.kind === 'builtin'
      ? remixLabel(design.remixOf)
      : null;
  // In a run the tank is the player's, whatever its stored role says (the level's budget and the
  // unlocked parts hold), and no tier above the level's limit is built.
  const asPlayer = run !== undefined || design.avatar;
  const maxTier = run?.maxTier ?? openMaxTier ?? MAX_TIER;
  const stats = useMemo(
    () => editorStatsBar(design.parts, design.avatar, level, asPlayer),
    [design.parts, design.avatar, level, asPlayer],
  );
  const paletteContext: PaletteContext = {
    avatar: asPlayer,
    level,
    classId: stats.tierNumber,
    budget: stats.gp.allowed,
    gp: stats.gp.used,
    bp: stats.bp.used,
    unlockedParts: run?.unlockedParts,
  };
  // A part past the edge stays where it is and is outlined; saving is refused for it later.
  const invalid = useMemo(
    () =>
      new Set(
        design.parts
          .filter((part) => !validPlacement(part, stats.tierNumber, maxTier))
          .map((part) => part.key),
      ),
    [design.parts, stats.tierNumber, maxTier],
  );

  const summary = useMemo(
    () => selectionSummary(design.parts, selection, invalid),
    [design.parts, selection, invalid],
  );

  // The newest parts, and whether a drag or a slider has changed them without an undo step yet.
  const partsRef = useRef(design.parts);
  partsRef.current = design.parts;
  const unrecorded = useRef(false);
  /** New parts: one undo step (`record`) or, while a drag or slider goes on, not yet. */
  function setParts(next: TankPart[], record = true) {
    if (next === partsRef.current) return;
    partsRef.current = next;
    setDesign((was) => ({ ...was, parts: next }));
    setTouched(true);
    if (record) {
      unrecorded.current = false;
      setTimeline((was) => recordEditorEdit(was, next));
    } else unrecorded.current = true;
  }
  /** A drag or a slider ended: what it changed is one undo step. */
  function commit() {
    if (!unrecorded.current) return;
    unrecorded.current = false;
    setTimeline((was) => recordEditorEdit(was, partsRef.current));
  }
  /** A drag was cancelled: the parts it began with are back, and the move is not an undo step. */
  function cancelDrag(before: TankPart[]) {
    const moved = JSON.stringify(partsRef.current);
    partsRef.current = before;
    setDesign((was) => ({ ...was, parts: before }));
    // A step was recorded while the drag went on (the window lost focus): the moved parts are the
    // newest step, and it is taken back.
    if (!unrecorded.current)
      setTimeline((was) =>
        was.history.length > 1 && JSON.stringify(was.history.at(-1)) === moved
          ? { history: was.history.slice(0, -1), redo: was.redo }
          : was,
      );
    unrecorded.current = false;
  }
  const leaders = () => selectionLeaders(partsRef.current, selection);
  /** The mirror dock: with parts selected it changes them (decision 47), else new parts. */
  function chooseMirror(mode: MirrorMode) {
    if (!selection.keys.length) {
      setMirror(mode);
      return;
    }
    const keys = leaders(),
      next = setGroupMode(partsRef.current, keys, mode);
    setParts(next);
    setPicked(wholeGroups(next, keys));
  }

  // Hands the work to the session when it changes, but not as the editor opens.
  const handedOn = useRef({ design, timeline });
  useEffect(() => {
    if (handedOn.current.design === design && handedOn.current.timeline === timeline) return;
    handedOn.current = { design, timeline };
    // The roles ticked go with the draft in the design's code, so a resumed draft shows them too.
    // While the parts make no tank for the role, the draft holds the design as it is.
    const kept = withKeptRoles(design, roles);
    const stored = onWork?.({ design: kept, history: timeline.history, redo: timeline.redo });
    setDeviceFailed(stored === false);
  }, [design, timeline, onWork, roles]);

  // The browser's Back leaves like the Back button: a draft is kept, so nothing is asked. While a
  // window is open it does nothing, as in the old editor (the window closes first).
  useEffect(() => {
    if (!exitGuard) return;
    exitGuard.current = () => {
      if (entering || sharing || publishing) return false;
      onExit(true);
      return true;
    };
    return () => {
      exitGuard.current = null;
    };
  });

  /**
   * Arms a part card (or lets it go). With a card armed the mirror dock is for the new part, so
   * whatever was selected is let go.
   */
  function arm(id: number | null) {
    setChosen(id);
    setMessage('');
    if (id !== null) setPicked(emptySelection());
  }
  /** A selection made in the placed list: a part armed for placing is put down first. */
  function selectRows(next: PartSelection) {
    arm(null);
    setPicked(next);
  }
  /** Adds the armed part at a point of the tank, as one edit; a refused part says why. */
  function place(point: Vec, dropped?: number) {
    const type = dropped ?? chosen;
    if (type === null) return;
    // A card cannot be armed while it is locked, but a drop carries any part id: a part the level
    // has not unlocked (a run) or that the catalog does not know is not placed.
    const def = partById(type);
    if (!def) return;
    if (paletteState(def, paletteContext).locked) {
      setMessage(`Unlocks at level ${def.tier}.`);
      return;
    }
    const parts = partsRef.current;
    // A new key that no part holds, nor any copy of it (`<key>-twin`, `<key>-twin-2`, ...).
    let key: string;
    do key = `part-${Date.now().toString(36)}-${nextKey.current++}`;
    while (parts.some((p) => p.key === key || p.key.startsWith(`${key}-twin`)));
    const added = addPart(parts, type, point, mirror, key, { avatar: asPlayer, level, maxTier });
    if ('error' in added) {
      setMessage(added.error);
      return;
    }
    setMessage('');
    setParts(added.parts);
  }

  /** Undo and redo put the parts of the accepted snapshot back, as the old editor's undo does. */
  function move(next: EditorTimeline, from = timeline) {
    if (next === from) return;
    // An undo or redo while a drag or slider was going on takes the work as the history has it.
    unrecorded.current = false;
    setTimeline(next);
    setDesign({ ...design, parts: acceptedEditorParts(next.history) });
    setTouched(true);
    setNotice('');
  }

  // The nudge: the step with no Ctrl or Shift held (the pad's centre button cycles it), and which
  // of those two are held now (the pad lights its centre and key line).
  const [stepBase, setStepBase] = useState<NudgeStep>(1);
  const [held, setHeld] = useState({ ctrl: false, shift: false });
  /** Moves the selection by counts. The arrows and the pad call it; the undo step comes when they stop. */
  function nudge(dx: number, dy: number) {
    setParts(nudgeParts(partsRef.current, selection, dx, dy), false);
  }
  /** The keys of the editor (`simulation/editor-keys.ts`), read by the newest render each time. */
  const keyboard = useRef<(event: KeyboardEvent) => void>(() => {});
  keyboard.current = (event) => {
    const ctrl = event.ctrlKey,
      shift = event.shiftKey;
    setHeld((was) => (was.ctrl === ctrl && was.shift === shift ? was : { ctrl, shift }));
    // A window over the editor has the keyboard.
    if (entering || sharing || publishing) return;
    const action = editorKeyAction(
      { key: event.key, ctrl, shift, meta: event.metaKey, alt: event.altKey },
      {
        typing:
          inField(event.target) || (event.key.startsWith('Arrow') && usesArrows(event.target)),
        base: stepBase,
      },
    );
    if (!action) return;
    const parts = partsRef.current;
    if (action.kind === 'nudge' || action.kind === 'delete' || action.kind === 'clear') {
      if (!selection.keys.length) return;
      event.preventDefault();
      if (action.kind === 'nudge') nudge(action.dx, action.dy);
      else if (action.kind === 'clear') setPicked(emptySelection());
      else {
        commit();
        setParts(removeParts(parts, selection.keys));
        setPicked(emptySelection());
      }
      return;
    }
    event.preventDefault();
    // A key still held has moved the parts without a step: it counts as one, so Ctrl+Z undoes it.
    const settled = unrecorded.current ? recordEditorEdit(timeline, parts) : timeline;
    if (action.kind === 'undo') move(undoEditorStep(settled), settled);
    else if (action.kind === 'redo') move(redoEditorStep(settled), settled);
    else {
      // Select all: a card armed for placing is let go, as with any other selection.
      arm(null);
      setPicked(
        wholeGroups(parts, selectionLeaders(parts, { keys: parts.map((p) => p.key), ghosts: [] })),
      );
    }
  };
  useEffect(() => {
    const down = (event: KeyboardEvent) => keyboard.current(event);
    const up = (event: KeyboardEvent) => {
      const { ctrlKey: ctrl, shiftKey: shift } = event;
      setHeld((was) => (was.ctrl === ctrl && was.shift === shift ? was : { ctrl, shift }));
      // One undo step for a held arrow, when it is let go.
      if (event.key.startsWith('Arrow')) commit();
    };
    const blur = () => {
      setHeld({ ctrl: false, shift: false });
      commit();
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', blur);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', blur);
    };
    // `commit` only reads refs and setters, so the first one stays right.
  }, []);

  /**
   * A tank read from a code becomes the work: its parts replace the build as one edit, so undo
   * brings the earlier build back. The tank's own name and role stay with the one being edited.
   */
  function loadCode(tank: TankDesign) {
    // A key is one part: a code that repeats one would be drawn as fewer parts, and the draft
    // that holds it would be refused on a reload. The window shows this and stays open.
    if (new Set(tank.parts.map((part) => part.key)).size !== tank.parts.length)
      throw new Error('This tank code gives two parts the same key, so the editor cannot load it.');
    setTimeline(recordEditorEdit(timeline, tank.parts));
    // A code that marks both roles brings both (and the player's role the tank follows then); any
    // other leaves the tank's roles as they are.
    const marked = savedRoles(tank);
    const both = marked !== null && marked.enemy && marked.player;
    setDesign({ ...design, parts: structuredClone(tank.parts), ...(both && { avatar: true }) });
    if (both) setRoles(marked);
    setTouched(true);
    setNotice('');
  }

  /** Share gives the code of the tank as it is now, held to the same finished-tank check as save. */
  function share() {
    let tank = withCalculatedFields(
      design,
      tankStats({ parts: design.parts, role: design.avatar ? 'player' : 'enemy' }),
    );
    const missing = creatorSavePrerequisite(tank, 'share');
    setNotice(missing ?? '');
    if (missing) return;
    // The code that is shared carries the roles the player ticked.
    try {
      tank = withChosenRoles(tank);
    } catch (problem) {
      setNotice(problem instanceof Error ? problem.message : 'This tank cannot be shared.');
      return;
    }
    // The tank as it is now: still the published version gives the workshop link, else the code.
    setSharing({ tank, give: ownShare(publish?.link, tank) });
  }

  /**
   * Test in the arena asks the save check first (a bubble, a weapon for a player tank, nothing past
   * the edge), and says what is missing when it fails. The editor's work stays in the session, so
   * coming back from the arena finds it, with its undo and redo.
   */
  function test() {
    const { tank, missing } = finishedBuild('test');
    if (!missing)
      onTestInArena(tank, {
        design: withKeptRoles(design, roles),
        history: timeline.history,
        redo: timeline.redo,
      });
  }
  /**
   * Play (quick play, row F7) asks the same check as the arena test, and says what is missing in
   * the same place. The run holds the tank as it is now: no save is needed.
   */
  function play() {
    const { tank, missing } = finishedBuild('play');
    if (!missing) onPlay(tank);
  }
  /** The build as it is now, with what a use of it that needs a finished one lacks (said in the notice). */
  function finishedBuild(use: 'test' | 'play') {
    const tank = withCalculatedFields(
      design,
      tankStats({ parts: design.parts, role: design.avatar ? 'player' : 'enemy' }),
    );
    const missing =
      creatorSavePrerequisite(tank, use) ??
      (editorSaveCheck(design.parts, stats.tierNumber, maxTier).message || null);
    setNotice(missing ?? '');
    return { tank, missing };
  }

  // What the library was last given: the work is "saved" while the parts and the name still are
  // those (an undo back to them counts), so Save is not pressed twice for one tank.
  // The parts are compared by value: an undo gives back a copy of them, not the same array.
  const [savedAt, setSavedAt] = useState<{ parts: string; name: string; roles: string } | null>(
    // Back from a test in the arena after a save: what was saved is the build it compares with.
    () => (savedBuild ? savedAtOf(savedBuild) : null),
  );
  const partsNow = useMemo(() => JSON.stringify(design.parts), [design.parts]);
  // The roles count too: ticking a box after a save makes the work unsaved again.
  /** The roles the boxes show: the ticked ones, or the one role the tank has. */
  const shownRoles: TankRoles = roles ?? { enemy: !design.avatar, player: design.avatar };
  // Compared as shown: ticking a box and ticking it back is no change.
  const rolesNow = JSON.stringify(shownRoles);
  const saved =
    savedAt !== null &&
    savedAt.parts === partsNow &&
    savedAt.name === design.name &&
    savedAt.roles === rolesNow;
  // The version label's mark (decision 182): the work is no longer the version published, by
  // Share's own test, on the tank Share would give (the ticked roles in its code). An edit shows it
  // at once; an undo back to the published build and roles takes it away.
  // Keyed on what the test reads (the shell hands a new link object on every render, and a rename
  // or a drag changes `design`), so it is not run again while none of that changed.
  const publishedIdentity = publish?.link?.identity;
  const publishedRoles = publish?.link?.roles;
  const hasLink = publish?.link !== undefined;
  const { parts: designParts, avatar: designAvatar, sourceCode: designCode } = design;
  const changedSince = useMemo(() => {
    if (!hasLink) return false;
    let tank: Pick<TankDesign, 'parts' | 'avatar' | 'sourceCode'> = {
      parts: designParts,
      avatar: designAvatar,
      sourceCode: designCode,
    };
    try {
      if (roles) tank = withRoles({ ...design, ...tank }, roles);
    } catch {
      // A build that cannot carry its roles is judged as the design holds it.
    }
    return changedSincePublished({ identity: publishedIdentity, roles: publishedRoles }, tank);
    // `design` is read only for what `withRoles` carries along; the test reads the keys above.
  }, [hasLink, publishedIdentity, publishedRoles, designParts, designAvatar, designCode, roles]);
  // A tank kept from a removed workshop tank is not offered for Publish while its build is the one
  // it was kept with (decision 210): a rename or a change of the roles alone does not count.
  const keptBlock = useMemo(
    () => keptPublishBlock({ parts: designParts, keptFrom: design.keptFrom }),
    [designParts, design.keptFrom],
  );
  // A run also holds a save to the level's tier and gun points (`creatorSaveLimitError`).
  const saveReason = editorSaveBlock(
    design,
    stats.tierNumber,
    maxTier,
    run ? stats.gp.allowed : undefined,
  );
  /**
   * A box was ticked or unticked (in the Save step or in Publish, which writes the same value).
   * At least one stays ticked (decision 120). The tank's one role follows "usable by the player",
   * so the stats and the parts on offer are the player's while it is ticked (decision 40).
   */
  function changeRoles(next: TankRoles) {
    if (!next.enemy && !next.player) {
      setNotice('A tank must be usable as an enemy, by the player, or both.');
      return;
    }
    if (next.enemy === shownRoles.enemy && next.player === shownRoles.player) return;
    setRoles(next);
    setDesign((was) => ({ ...was, avatar: next.player }));
    setTouched(true);
    setNotice('');
  }
  /** The tank with the roles the player chose in its code, for a save or a share. Throws the build's words. */
  function withChosenRoles(tank: TankDesign): TankDesign {
    return roles ? withRoles(tank, roles) : tank;
  }
  /** The tap on the name took a new one: it is part of the work and of the draft, no undo step. */
  function rename(name: string) {
    setDesign((was) => ({ ...was, name }));
    setTouched(true);
    setNotice('');
  }
  /**
   * Save writes the tank to the library by the old creator's rules (`onSave`: a new library tank,
   * as ever), unless the build is refused first, and says why.
   */
  function saveTank(): TankDesign | null {
    commit();
    setNotice(saveReason ?? '');
    if (saveReason) return null;
    const tank = withCalculatedFields(
      design,
      tankStats({ parts: design.parts, role: design.avatar ? 'player' : 'enemy' }),
    );
    let toSave: TankDesign;
    try {
      toSave = withChosenRoles({
        ...tank,
        name: savedTankName(design.name),
        author: design.author || CREATOR_AUTHOR,
      });
    } catch (problem) {
      setNotice(problem instanceof Error ? problem.message : 'This tank cannot be saved.');
      return null;
    }
    const result = onSave(toSave);
    if (!result) setNotice(EMPTY_CREATOR_SUBMISSION);
    else if ('refused' in result) setNotice(result.refused);
    else {
      // A tank only in memory is in the library for this session: saved, with a word on it.
      const tank = 'memoryOnly' in result ? result.memoryOnly : result;
      if ('memoryOnly' in result) setNotice(MEMORY_ONLY_MESSAGE);
      setSavedAt({ parts: partsNow, name: design.name, roles: rolesNow });
      savedTank.current = tank;
      // The remix of a built-in is a tank of the library now: the banner has said its piece.
      setRemixSaved(true);
      // A run's save has installed the tank: the run goes on with it, so the editor is done.
      if (run) onExit();
      return tank;
    }
    return null;
  }

  /**
   * Publish takes the tank as the library holds it: the work is saved first when it is not (and
   * a refused save says why and stops here), then the flow opens on that saved tank.
   */
  function openPublish() {
    if (!publish) return;
    // A tank kept from a removed workshop tank, still as it was kept (decision 210): not offered,
    // and the press says why, as a refused Save does.
    if (keptBlock) {
      setNotice(keptBlock);
      return;
    }
    const tank = saved && savedTank.current ? savedTank.current : saveTank();
    if (!tank) return;
    const link = publish.link;
    setPublishing({
      design: tank,
      tier: stats.tierNumber,
      version: link ? { id: link.id, next: link.version + 1, name: link.name } : null,
      // What the boxes show, so Publish never starts from other roles than the Save step does.
      roles: shownRoles,
    });
  }

  // The phone held upright has its own layout; every other window keeps the three docks.
  const phone = usePhoneUpright();
  const canUndo = canUndoEditor(timeline),
    canRedo = canRedoEditor(timeline);
  const placedDock = {
    parts: design.parts,
    selection,
    invalid,
    onSelect: selectRows,
    onParts: (next: TankPart[]) => setParts(next),
  };
  const availableDock = {
    context: paletteContext,
    chosen,
    onChoose: arm,
    copies: modeOps(mirror).length + 1,
    message,
  };
  const rightDock = (
    <EditorRightDock
      summary={summary}
      armed={chosen ?? undefined}
      step={stepBase}
      held={held}
      onNudge={nudge}
      onCycleStep={() => setStepBase(nextNudgeStep(stepBase))}
      onMove={(axis, counts) =>
        setParts(moveSelectionTo(partsRef.current, selection, { [axis]: counts }))
      }
      onRotation={(degrees, record) =>
        setParts(setRotation(partsRef.current, selection, degrees), record)
      }
      onScale={(percent, record) =>
        setParts(setScale(partsRef.current, selection, percent), record)
      }
      onHit={(percent, record) => setParts(setHit(partsRef.current, selection, percent), record)}
      onCommit={commit}
    />
  );

  // What lies over the canvas: it stays when the canvas itself cannot be rendered.
  const overCanvas = (
    <>
      <EditorMirrorDock mode={shownMode} onChange={chooseMirror} />
      {phone ? (
        <EditorPhoneHistory
          canUndo={canUndo}
          canRedo={canRedo}
          onUndo={() => move(undoEditorStep(timeline))}
          onRedo={() => move(redoEditorStep(timeline))}
        />
      ) : null}
    </>
  );

  return (
    <>
      {photoreal ? <EditorSand /> : null}
      <div
        className="editor-screen"
        data-phone={phone ? '' : undefined}
        data-run={run ? '' : undefined}
        data-sand={photoreal ? '' : undefined}
        // What the browser tests read of the build (the parts, as `JSON.stringify` has them).
        data-parts-json={partsNow}
      >
        <EditorTopBar
          name={design.name}
          backLabel={backLabel}
          // A run's edit keeps no draft (Back drops it), so the bar does not say one is kept.
          draft={run ? 'none' : deviceFailed ? 'unsaved' : resumed || touched ? 'saved' : 'none'}
          saved={saved}
          // A run's edit is no published tank's: it carries no link (`publish` is absent).
          version={publish?.link?.version}
          changed={changedSince}
          save={{
            state: saved ? 'saved' : saveReason ? 'blocked' : 'ready',
            reason: saveReason ?? '',
            onSave: saveTank,
          }}
          canUndo={canUndo}
          canRedo={canRedo}
          phone={phone}
          run={run !== undefined}
          animation={{ on: animate, onToggle: toggleAnimation }}
          roles={run ? undefined : { ...shownRoles, onChange: changeRoles }}
          onRename={rename}
          onBack={() => onExit(true)}
          onUndo={() => move(undoEditorStep(timeline))}
          onRedo={() => move(redoEditorStep(timeline))}
          onEnterCode={() => {
            setNotice('');
            setEntering(true);
          }}
          onShare={share}
          onTest={test}
          onPlay={play}
          onPublish={publish && !run ? openPublish : undefined}
          publishBlock={keptBlock ?? undefined}
          banner={
            builtInRemix ? (
              <Panel
                className="editor-remix-banner"
                role="status"
                data-testid="editor-remix-banner"
              >
                <Icon name="remix" size={14} />
                <span>
                  <b>Remix of {builtInRemix}.</b> Saving adds a new tank to My tanks. The built-in{' '}
                  {builtInRemix} stays as it is.
                </span>
              </Panel>
            ) : undefined
          }
        />
        {notice ? (
          <Panel className="editor-notice" role="alert">
            {notice}
            <Pill data-round aria-label="Dismiss" onClick={() => setNotice('')}>
              <Icon name="close" size={16} />
            </Pill>
          </Panel>
        ) : null}
        {phone ? (
          <Panel
            className="editor-phone-meters"
            role="group"
            aria-label="Gun points and complexity"
          >
            <EditorMeters stats={stats} />
          </Panel>
        ) : (
          <EditorLeftDock placed={placedDock} available={availableDock} />
        )}
        <DrawingBoundary
          on={[design.parts, stats.tierNumber, lines]}
          fallback={
            <section className="editor-canvas" aria-label="Tank">
              {overCanvas}
            </section>
          }
        >
          <EditorCanvas
            parts={design.parts}
            tier={stats.tierNumber}
            lines={lines}
            invalid={invalid}
            selection={selection}
            onSelect={setPicked}
            onParts={(next) => setParts(next, false)}
            onCommit={commit}
            animate={animate}
            onCancel={cancelDrag}
            onPlace={chosen === null ? undefined : place}
            kept={keptView}
          >
            {overCanvas}
          </EditorCanvas>
        </DrawingBoundary>
        {phone ? (
          <EditorPhoneTabs
            placedCount={design.parts.length}
            panels={{
              parts: (
                <EditorAvailable {...availableDock} placeHint="tap the canvas to place" details />
              ),
              placed: <EditorPlaced {...placedDock} />,
              edit: rightDock,
              stats: (
                <div className="editor-phone-stats">
                  <span className="editor-eyebrow">Live stats</span>
                  <EditorFacts stats={stats} />
                </div>
              ),
            }}
          />
        ) : (
          <>
            {rightDock}
            <EditorStatsBar stats={stats} />
          </>
        )}
        {entering ? (
          <TankCodeDialog
            onLoad={loadCode}
            onReference={onReference}
            onClose={() => setEntering(false)}
          />
        ) : null}
        {sharing ? (
          <SharePanel
            tank={sharing.tank}
            link={
              sharing.give.kind === 'link'
                ? tankLink(location.origin, sharing.give.id, null)
                : undefined
            }
            reason={sharing.give.kind === 'code' ? sharing.give.reason : undefined}
            onClose={() => setSharing(null)}
          />
        ) : null}
        {publishing && publish ? (
          <PublishDialog
            session={publish.session}
            client={publish.client}
            target={publishing}
            onRoles={changeRoles}
            onClose={() => setPublishing(null)}
            onPublished={(result) => {
              setPublishing(null);
              publish.onPublished(publishing.design, result);
            }}
          />
        ) : null}
      </div>
    </>
  );
}
