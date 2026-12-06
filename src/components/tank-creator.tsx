'use client';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { AssetPack } from '@/game/assets/asset-pack';
import type { TankDesign, TankPart } from '@/game/core/types';
import type { ViewerLimits } from '@/game/core/tank-viewer';
import { costs, PARTS, partById } from '@/game/data/catalog';
import { canPlacePart } from '@/game/simulation/designer';
import { createStatsMemo, withCalculatedFields } from '@/game/simulation/design-stats';
import { creatorSavePrerequisite } from '@/game/core/creator-save';
import { distanceToNextTier } from '@/game/core/tiers';
import { usableFromLevel } from '@/game/simulation/tank-stats';
import {
  CREATOR_EDIT_ERRORS,
  creatorBudget,
  creatorEditError,
  creatorFinalDesign,
  creatorLimitMessage,
} from '@/game/simulation/editor-validation';
import { NudgeHold } from '@/game/simulation/nudge-hold';
import {
  initialEditorSnapshots,
  acceptedEditorParts,
  appendEditorSnapshot,
  undoEditorSnapshot,
  type EditorSnapshots,
} from '@/game/simulation/editor-history';
import type { EditorWork } from '@/game/core/editor-session';
import { firstAffordablePart, orderedPalette } from '@/game/simulation/editor-palette';
import { CreatorButton, CreatorSlider } from './creator-controls';
import { CREATOR_CONTROLS } from '@/game/core/creator-controls';
import { EditorDisplayState, editorDisplayTopology } from '@/game/simulation/editor-display';
import { DISPLAY_IDENTITY, displayMatrixProduct } from '@/game/core/display-transform';
import { displayTwips } from '@/game/core/display-values';
import { stageDisplayPoint } from './stage-pointer';
import { CreatorSaveDialog, type CreatorSaveResult } from './creator-save-dialog';
import { SharePanel } from './share-panel';
import { TankCodeDialog } from './tank-code-dialog';
import { CreatorGuide } from './creator-guide';
import { CreatorAlert } from './creator-alert';
import { CreatorStats } from './creator-stats';
import { CreatorEnemyStats, CreatorStatsTab } from './creator-enemy-stats';
import { CreatorPaletteFrame, CreatorPaletteTabs, CreatorPaletteRows } from './creator-palette';
import { CREATOR_PALETTE } from '@/game/core/creator-palette';
import { CreatorPartDetails } from './creator-part-details';
import { CreatorHeldStrip, heldStripPlace, type HeldStripPlace } from './creator-held-strip';
import { CreatorSelectionInfo } from './creator-selection-info';
import { creatorWeaponIcons, type CreatorWeaponIcon } from '@/game/core/creator-details';
import { creatorThumbnailScale, type CreatorDetailFocus } from '@/game/core/creator-details';
import { CLASS_RINGS, STEPS_PER_SECOND } from '@/game/core/constants';
import {
  placementParts,
  acceptedPlacement,
  validPlacement,
} from '@/game/simulation/editor-placement';
import {
  emptySelection,
  marqueeSelection,
  orderSelection,
  removeParts,
  toggleSelection,
  transformSelection,
  unlinkPartialSelection,
  centerSelection,
  nudgeSelection,
  selectedTransform,
  type PartSelection,
} from '@/game/simulation/editor-selection';
import {
  beginSelectionDrag,
  advanceSelectionDrag,
  type SelectionDrag,
} from '@/game/simulation/editor-drag';

export function TankCreator({
  pack,
  overGame = false,
  initial,
  initialSaveName = initial.name,
  initialHistory,
  onWork,
  helpSeen = true,
  onHelpStart,
  level,
  maxClass,
  unlockedParts,
  profileMaxClass,
  onSave,
  onExit,
  exitGuard,
  onLoad,
  onImportCode,
}: {
  pack: AssetPack;
  overGame?: boolean;
  initial: TankDesign;
  initialSaveName?: string;
  /** The undo history of work taken up again; absent for a tank just opened. */
  initialHistory?: EditorSnapshots;
  /** The build and its history, each time an edit has changed them (never mid-gesture). */
  onWork?: (work: EditorWork) => void;
  helpSeen?: boolean;
  onHelpStart?: () => void;
  level: number;
  maxClass: number;
  unlockedParts?: readonly number[];
  profileMaxClass?: number;
  onSave: (tank: TankDesign) => CreatorSaveResult;
  onExit: () => void;
  /** Holds the exit button's own request, for the browser's Back: it returns false when refused. */
  exitGuard?: { current: (() => boolean) | null };
  onLoad: (limits: ViewerLimits & { avatar: boolean }) => void;
  /** A tank entered from a code is copied to the library; the build on screen is not touched. */
  onImportCode: (tank: TankDesign) => void;
}) {
  const [design, setDesignState] = useState<TankDesign>(() => structuredClone(initial)),
    designLive = useRef(design);
  const [displayState] = useState(() => new EditorDisplayState(initial.parts));
  const displayedParts = displayState.present(design.parts);
  // The tier, and for an enemy tank life, reward and speed, are calculated from the parts
  // (`tankStats`); nothing is typed in or measured from drawn pixels. Every read below (palette
  // gates, build validation, the class meter, the save) takes the same numbers.
  const role = design.avatar ? 'player' : 'enemy';
  // A drag gives `design.parts` a new list every frame while the committed geometry is unchanged;
  // the memo recounts only when a release saves new geometry. A held nudge moves the saved `x`
  // every tick, so while it is held the numbers stay as they were and are recounted when it ends.
  const [statsOf] = useState(createStatsMemo);
  const [nudging, setNudging] = useState(false);
  const stats = statsOf(design.parts, role, nudging);
  const classId = stats.tier;
  const [guideActive, setGuideActive] = useState(() => !helpSeen),
    [alertRequest, setAlertRequest] = useState<{ message: string } | null>(null),
    [alertActive, setAlertActive] = useState(false);
  const finalDesign = useMemo(() => withCalculatedFields(design, stats), [design, stats]);
  // In a run the design is played as the player's tank, whatever its stored `avatar` field says:
  // the player's budget and part unlocks apply (a saved enemy flagged design must not get the
  // enemy budget there). The standalone creator still follows the field.
  const asPlayer = overGame || design.avatar;
  const { gp, bp } = costs(design.parts),
    budget = creatorBudget(classId, level, asPlayer);
  const toNextTier = distanceToNextTier(stats.size);
  // Only a player-role tank can be "usable" (plan, workstream H): the design's own role, also when
  // a run plays an enemy-flagged design as the player's tank.
  const usableFrom = design.avatar ? usableFromLevel(classId, design.parts) : undefined;
  // In a run the level caps the class and the gun points. A tank loaded into the creator is not
  // checked by an edit, so a build over the cap (a code that declared a smaller class) is refused
  // when it is saved, with the editor's own messages (from the final geometry, see `creatorFinalDesign`).
  const paletteContext = { avatar: asPlayer, level, classId, budget, gp, bp, unlockedParts };
  const [category, setCategory] = useState(1),
    [chosen, setChosen] = useState<number | null>(() =>
      firstAffordablePart(
        PARTS.filter((p) => Math.floor(p.id / 1000) === 1),
        paletteContext,
      ),
    ),
    [placing, setPlacing] = useState<number | null>(null),
    [selection, setSelectionState] = useState<PartSelection>(emptySelection),
    [symmetric, setSymmetric] = useState(true),
    [message, setMessage] = useState('');
  const [advanced, setAdvanced] = useState(false);
  const selectionLive = useRef(selection),
    marqueePending = useRef(false),
    workspaceSuspended = useRef(false),
    canceledPointers = useRef(new Set<number>()),
    releasedEvents = useRef(new WeakSet<Event>());
  const [history, setHistory] = useState(
      () => initialHistory ?? initialEditorSnapshots(initial.parts),
    ),
    historyLive = useRef(history);
  // The limit message belongs to the captured final tank, not to the live editor's numbers.
  const [saveDialog, setSaveDialog] = useState<{
    kind: 'save' | 'exit';
    tank: TankDesign;
    limitError: string;
  } | null>(null);
  const dialogOpener = useRef<HTMLElement | null>(null);
  // The build the Share panel offers, as it was when Share was pressed.
  const [sharing, setSharing] = useState<TankDesign | null>(null);
  // The enter-tank-code window is open.
  const [entering, setEntering] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  const previewCanvas = useRef<HTMLCanvasElement>(null);
  const detailCanvas = useRef<HTMLCanvasElement>(null),
    detailsCounter = useRef(0),
    detailsId = useId();
  const [details, setDetails] = useState<CreatorDetailFocus | null>(null);
  // The words of the part a finger holds, and where in the window they go.
  const creatorBox = useRef<HTMLDivElement>(null);
  const [heldPart, setHeldPart] = useState<{ id: number; place: HeldStripPlace } | null>(null);
  const artwork = useRef<import('@/game/render/creator-artwork').CreatorArtwork | null>(null);
  const artworkFrame = useRef(1);
  const drawRef = useRef<() => void>(() => {});
  const preview = useRef<HTMLButtonElement>(null);
  const guideWasOpen = useRef(guideActive),
    alertWasOpen = useRef(false);
  useEffect(() => {
    if (guideWasOpen.current && !guideActive) preview.current?.focus({ preventScroll: true });
    guideWasOpen.current = guideActive;
  }, [guideActive]);
  useEffect(() => {
    if (alertWasOpen.current && !alertActive) {
      const opener = dialogOpener.current;
      (opener?.isConnected && opener.getClientRects().length ? opener : canvas.current)?.focus({
        preventScroll: true,
      });
    }
    alertWasOpen.current = alertActive;
  }, [alertActive]);
  const placement = useRef<{ id: number; mode: 'pointer' | 'keyboard' } | null>(null);
  const nextPart = useRef(0);
  const radii = useRef(new Map<number, number>());
  const selectionBoxes = useRef<{
    parts: TankPart[];
    selection: PartSelection;
    boxes: Map<string, { x: number; y: number; width: number; height: number }>;
  } | null>(null);
  const [selectionIcons, setSelectionIcons] = useState<CreatorWeaponIcon[]>([]);
  const iconSnapshot = useRef<{ boxes: object | null; hidden: boolean } | null>(null);
  const drag = useRef<{
      before: TankDesign;
      beforeDisplay: TankPart[];
      from: { x: number; y: number };
      hit?: string;
      moving: boolean;
      moved: boolean;
      selection: PartSelection;
      beforeMarquee: boolean;
      session: SelectionDrag | null;
    } | null>(null),
    pointer = useRef({ x: 0, y: 0 }),
    snapLocked = useRef(false);
  const active = displayedParts.find(
    (p) => p.key === selection.keys.find((key) => !selection.ghosts.includes(key)),
  );
  const palette = orderedPalette(
    PARTS.filter((p) => Math.floor(p.id / 1000) === category),
    paletteContext,
  );
  function setDesign(next: TankDesign | ((previous: TankDesign) => TankDesign)) {
    const value = typeof next === 'function' ? next(designLive.current) : next;
    displayState.retain(value.parts);
    designLive.current = value;
    setDesignState(value);
  }
  function setSelection(next: PartSelection) {
    selectionLive.current = next;
    setSelectionState(next);
  }
  function setSnapshots(next: typeof history) {
    historyLive.current = next;
    setHistory(next);
  }
  function showEditorAlert(message: string) {
    dialogOpener.current = document.activeElement as HTMLElement | null;
    const restored = { ...designLive.current, parts: acceptedEditorParts(historyLive.current) };
    displayState.reset(restored.parts);
    setDesign(restored);
    setSelection(emptySelection());
    setDetails(null);
    placement.current = null;
    setPlacing(null);
    nudge.end();
    setNudging(false);
    controlBefore.current = null;
    artwork.current?.clearLayer('design');
    artwork.current?.clearLayer('draft');
    setAlertActive(true);
    setAlertRequest({ message });
  }
  function commit(next: TankDesign) {
    // Any edit command ends a nudge still running, so the stats are never held past it.
    if (nudge.end()) setNudging(false);
    // The render that follows takes the same stats from the memo.
    const nextClass = statsOf(next.parts, role).tier,
      nextBudget = creatorBudget(nextClass, level, overGame || next.avatar),
      error = creatorEditError(displayState.present(next.parts), nextClass, maxClass, nextBudget);
    if (error) {
      showEditorAlert(CREATOR_EDIT_ERRORS[error]);
      return false;
    }
    setDesign({ ...next, classId: nextClass });
    setSnapshots(appendEditorSnapshot(historyLive.current, next.parts));
    setMessage('');
    return true;
  }
  const controlBefore = useRef<{
    saved: TankDesign;
    displayed: TankPart[];
    field: 'scale' | 'rotation';
  } | null>(null);
  const [nudge] = useState(() => new NudgeHold<PartSelection>());
  // Hands the work to the frame's editor session. A tank only just opened has nothing to hand on,
  // and a drag, a slider or a held nudge hands on what its end leaves.
  const handedOn = useRef({ design, history });
  useEffect(() => {
    if (drag.current || controlBefore.current || nudge.current) return;
    if (handedOn.current.design === design && handedOn.current.history === history) return;
    handedOn.current = { design, history };
    // This editor has no redo: whatever a stored draft held ends with its first edit.
    onWork?.({ design, history, redo: [] });
  }, [design, history, nudge, onWork]);
  const transform = selectedTransform(displayedParts, selection);
  function beginControl(field: 'scale' | 'rotation') {
    if (!endNudge()) return;
    const saved = designLive.current;
    controlBefore.current = {
      saved: structuredClone(saved),
      displayed: structuredClone(displayState.present(saved.parts)),
      field,
    };
  }
  function endControl(cancel = false) {
    const before = controlBefore.current;
    controlBefore.current = null;
    if (!before) return;
    // Script-bound outlines are refreshed even after a no-op handle release.
    selectionBoxes.current = null;
    if (cancel) {
      displayState.adopt(before.displayed);
      setDesign(before.saved);
    } else
      commit({
        ...designLive.current,
        parts: displayState.saveTransform(
          designLive.current.parts,
          selectionLive.current.keys,
          before.field,
        ),
      });
  }
  function nudgedDesign(direction: number, selected: PartSelection, frames = 1) {
    displayState.nudge(selected.keys, direction, frames);
    return {
      ...designLive.current,
      parts: nudgeSelection(designLive.current.parts, selected, direction, frames),
    };
  }
  function beginNudge(direction: number) {
    nudge.begin(selection, direction);
    setNudging(true);
  }
  /** Ends a running nudge and commits where it stopped; false when that commit was refused. */
  function endNudge(): boolean {
    const current = nudge.end();
    setNudging(false);
    if (!current) return true;
    // Target MOUSE_UP records held motion before stage selection callbacks.
    // The separate CLICK reads the surviving selection after those callbacks.
    return commit(designLive.current);
  }
  function changePart(change: { rotation?: number; scale?: number }) {
    const saved = designLive.current;
    const transformed = unlinkPartialSelection(
      transformSelection(displayState.present(saved.parts), selection, change),
      selection,
    );
    displayState.adopt(transformed);
    const next = {
      ...saved,
      parts: editorDisplayTopology(saved.parts, transformed),
    };
    if (controlBefore.current) setDesign(next);
    else {
      // Accessible range input commits immediately; pointer gestures wait for release.
      marqueePending.current = false;
      const field = change.scale !== undefined ? 'scale' : 'rotation';
      commit({ ...next, parts: displayState.saveTransform(next.parts, selection.keys, field) });
    }
  }
  function draw() {
    const parts = displayState.present(designLive.current.parts);
    const cv = canvas.current;
    if (!cv) return;
    const ctx = cv.getContext('2d')!;
    ctx.clearRect(0, 0, 700, 700);
    ctx.save();
    ctx.scale(2, 2);
    ctx.translate(175, 175);
    for (let i = maxClass; i >= 1; i--) {
      ctx.strokeStyle = i === maxClass ? 'rgba(160,241,255,.32)' : 'rgba(137,228,249,.12)';
      ctx.lineWidth = i === classId ? 1.2 : 0.6;
      ctx.beginPath();
      ctx.arc(0, 0, CLASS_RINGS[i - 1], 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(130,227,240,.14)';
    ctx.beginPath();
    ctx.moveTo(-162, 0);
    ctx.lineTo(160, 0);
    ctx.stroke();
    ctx.fillStyle = '#bceeffaa';
    ctx.beginPath();
    ctx.moveTo(162, 0);
    ctx.lineTo(153, -7);
    ctx.lineTo(153, 7);
    ctx.fill();
    ctx.beginPath();
    ctx.stroke();
    if (artwork.current)
      artwork.current.draw(
        ctx,
        'design',
        parts.map((part) => ({
          part,
          alpha: selection.ghosts.includes(part.key) ? 0.25 : 1,
        })),
        artworkFrame.current,
      );
    if (
      !selectionBoxes.current ||
      (!controlBefore.current &&
        (selectionBoxes.current.parts !== parts || selectionBoxes.current.selection !== selection))
    )
      selectionBoxes.current = { parts: parts, selection, boxes: new Map() };
    const selectionMoving = !!(drag.current?.moved && drag.current.moving);
    for (const p of parts) {
      if (!artwork.current) {
        ctx.save();
        if (selection.ghosts.includes(p.key)) ctx.globalAlpha = 0.25;
        pack.drawPart(ctx, p);
        ctx.restore();
      }
      if (selection.keys.includes(p.key) && !selectionMoving) {
        let box = selectionBoxes.current.boxes.get(p.key);
        if (!box) {
          const r = artwork.current?.localBounds(p) ?? pack.part(p.type),
            angle = (p.rotation * Math.PI) / 180;
          const corners = [
            [r.x, r.y],
            [r.x + r.width, r.y],
            [r.x + r.width, r.y + r.height],
            [r.x, r.y + r.height],
          ].map(([x, y]) => ({
            x: p.x + (x * Math.cos(angle) - y * Math.sin(angle)) * p.scale,
            y: p.y + (x * Math.sin(angle) + y * Math.cos(angle)) * p.scale,
          }));
          box = {
            x: Math.min(...corners.map((c) => c.x)),
            y: Math.min(...corners.map((c) => c.y)),
            width: Math.max(...corners.map((c) => c.x)) - Math.min(...corners.map((c) => c.x)),
            height: Math.max(...corners.map((c) => c.y)) - Math.min(...corners.map((c) => c.y)),
          };
          selectionBoxes.current.boxes.set(p.key, box);
        }
        ctx.strokeStyle = '#00cbff';
        ctx.lineWidth = 1;
        ctx.strokeRect(box.x, box.y, box.width, box.height);
      }
    }
    if (
      iconSnapshot.current?.boxes !== selectionBoxes.current ||
      iconSnapshot.current?.hidden !== selectionMoving
    ) {
      iconSnapshot.current = { boxes: selectionBoxes.current, hidden: selectionMoving };
      setSelectionIcons(
        selectionMoving
          ? []
          : creatorWeaponIcons(parts, selection.keys, selectionBoxes.current.boxes),
      );
    }
    if (drag.current?.moved && !drag.current.moving) {
      ctx.strokeStyle = '#00cbff';
      ctx.lineWidth = 1;
      const from = drag.current.from,
        to = pointer.current;
      ctx.strokeRect(from.x, from.y, to.x - from.x, to.y - from.y);
    }
    const drafts = placing ? pendingPlacement(placing, pointer.current) : [];
    if (artwork.current)
      artwork.current.draw(
        ctx,
        'draft',
        drafts.map((part, index) => ({
          part,
          alpha: index === 0 ? 1 : 0.25,
          invalid: !validPlacement(part, classId, maxClass),
        })),
        artworkFrame.current,
      );
    else {
      for (const [index, part] of drafts.entries()) {
        ctx.save();
        ctx.globalAlpha = index === 0 ? 1 : 0.25;
        if (!validPlacement(part, classId, maxClass)) ctx.filter = 'grayscale(1)';
        pack.drawPart(ctx, part);
        ctx.restore();
      }
    }
    ctx.restore();
    const pc = previewCanvas.current?.getContext('2d');
    if (pc) {
      pc.clearRect(0, 0, 282, 134);
      pc.save();
      pc.scale(2, 2);
      pc.translate(
        -CREATOR_PALETTE.library.preview.bounds.x,
        -CREATOR_PALETTE.library.preview.bounds.y,
      );
      const part: TankPart | null =
        chosen === null
          ? null
          : {
              key: `preview-${chosen}`,
              type: chosen,
              x: 0,
              y: 0,
              radius: 0,
              scale: 1,
              rotation: 0,
              twin: '',
            };
      if (artwork.current)
        artwork.current.draw(pc, 'preview', part ? [{ part }] : [], artworkFrame.current);
      else if (part) pack.drawPart(pc, part);
      pc.restore();
    }
    const dc = detailCanvas.current?.getContext('2d');
    if (!details) artwork.current?.clearLayer('details');
    else if (dc) {
      dc.clearRect(0, 0, 98, 98);
      dc.save();
      dc.scale(2, 2);
      const viewer = CREATOR_PALETTE.details.viewer;
      dc.translate(viewer.matrix.tx / 20 - viewer.mask.x, viewer.matrix.ty / 20 - viewer.mask.y);
      const part: TankPart = {
        key: `details-${details.instance}`,
        type: details.id,
        x: 0,
        y: 0,
        radius: 0,
        scale: 1,
        rotation: 0,
        twin: '',
      };
      if (artwork.current) artwork.current.draw(dc, 'details', [{ part }], artworkFrame.current);
      else {
        const raster = pack.part(part.type);
        part.scale = creatorThumbnailScale(raster.width - 6, raster.height - 6);
        pack.drawPart(dc, part);
      }
      dc.restore();
    }
  }
  useEffect(() => {
    drawRef.current = draw;
    draw();
  });
  useEffect(() => {
    let cancelled = false,
      request = 0;
    let renderer: import('@/game/render/creator-artwork').CreatorArtwork | undefined;
    async function start() {
      try {
        const { CreatorArtwork } = await import('@/game/render/creator-artwork');
        if (cancelled) return;
        renderer = new CreatorArtwork(pack);
        await renderer.init();
        if (cancelled) {
          renderer.destroy();
          return;
        }
        artwork.current = renderer;
        selectionBoxes.current = null;
        let previous = performance.now(),
          accumulator = 0;
        const tick = (now: number) => {
          if (cancelled) return;
          accumulator += document.hidden ? 0 : Math.min(100, now - previous);
          previous = now;
          const step = 1000 / STEPS_PER_SECOND;
          if (accumulator >= step) {
            const frames = Math.floor(accumulator / step);
            if (nudge.current) {
              const { selection, direction } = nudge.current;
              const next = nudgedDesign(direction, selection, frames);
              setDesign(next);
            }
            artworkFrame.current += frames;
            accumulator %= step;
            drawRef.current();
          }
          request = requestAnimationFrame(tick);
        };
        drawRef.current();
        request = requestAnimationFrame(tick);
      } catch (error) {
        if (artwork.current === renderer) artwork.current = null;
        renderer?.destroy();
        if (!cancelled)
          setMessage(
            `Animated artwork could not start: ${error instanceof Error ? error.message : 'WebGL unavailable'}`,
          );
      }
    }
    void start();
    return () => {
      cancelled = true;
      cancelAnimationFrame(request);
      artwork.current = null;
      if (renderer) renderer.destroy();
    };
  }, [pack]);
  function hitPart(part: TankPart, x: number, y: number) {
    return artwork.current?.hitPart(part, x, y) ?? pack.hitDesignPart(part, x, y);
  }
  function point(e: { clientX: number; clientY: number }) {
    return stageDisplayPoint(e, canvas.current!.closest('.creator')!, CREATOR_CONTROLS.workspace);
  }
  function releaseMarquee(
    release: { x: number; y: number },
    rectangle?: { from: { x: number; y: number }; to: { x: number; y: number } },
  ) {
    const saved = designLive.current.parts;
    const next = marqueeSelection(
      displayState.present(saved),
      selectionLive.current,
      rectangle?.from ?? release,
      rectangle?.to ?? release,
      symmetric,
      hitPart,
      { saved, release, rectangle: !!rectangle },
    );
    // Both handles are refreshed even when membership did not change.
    setSelection({ keys: [...next.keys], ghosts: [...next.ghosts] });
    selectionBoxes.current = null;
  }
  function stageSelectionRelease(event: React.PointerEvent, release = point(event)) {
    if (
      event.button !== 0 ||
      workspaceSuspended.current ||
      guideActive ||
      alertActive ||
      saveDialog ||
      sharing ||
      entering ||
      releasedEvents.current.has(event.nativeEvent)
    )
      return;
    releasedEvents.current.add(event.nativeEvent);
    // The release handler remains registered after the selection clears its painted
    // rectangle. Only the workspace CLICK or a rebind clears the retained marquee flag.
    if (marqueePending.current) releaseMarquee(release);
  }
  function pendingPlacement(id: number, pos: { x: number; y: number }, key = 'preview') {
    let radius = radii.current.get(id);
    if (radius === undefined) {
      radius = (pack.part(id).width - 6) / 2;
      radii.current.set(id, radius);
    }
    return placementParts(id, radius, pos, symmetric, key);
  }
  function beginPlacement(id: number, mode: 'pointer' | 'keyboard', pos: { x: number; y: number }) {
    workspaceSuspended.current = mode === 'pointer';
    setDetails(null);
    pointer.current = pos;
    radii.current.delete(id);
    const radius = artwork.current?.beginDraft(
      placementParts(id, 0, pos, symmetric, 'preview'),
      artworkFrame.current,
    );
    if (radius !== undefined) radii.current.set(id, radius);
    placement.current = { id, mode };
    setPlacing(id);
  }
  function finishPlacement(pos: { x: number; y: number }, cancel = false) {
    const gesture = placement.current;
    if (!gesture) return;
    workspaceSuspended.current = false;
    marqueePending.current = false;
    placement.current = null;
    setPlacing(null);
    if (!cancel) {
      const added = acceptedPlacement(
        pendingPlacement(gesture.id, pos, `part-${Date.now()}-${nextPart.current++}`),
        classId,
        maxClass,
      );
      const parts = [...design.parts, ...added];
      artwork.current?.adoptDraft(added);
      artwork.current?.clearLayer('draft');
      commit({ ...design, parts });
      const lastType = designLive.current.parts.at(-1)?.type ?? 0;
      if (lastType >= 1500 && lastType <= 1600)
        artwork.current?.restartClusters(designLive.current.parts);
    }
  }
  function finishDrag(cancel = false, release = pointer.current) {
    const current = drag.current;
    if (!current) return;
    drag.current = null;
    if (cancel) {
      marqueePending.current = current.beforeMarquee;
      displayState.adopt(current.beforeDisplay);
      setDesign(current.before);
      setSelection(current.selection);
    } else if (current.moved && current.moving) {
      const final = current.session!;
      if (marqueePending.current) releaseMarquee(release);
      const selected = selectionLive.current;
      snapLocked.current = final.locked;
      const invalid = final.parts
        .filter((p) => selected.keys.includes(p.key) && !canPlacePart(p, classId, maxClass))
        .map((p) => p.key);
      const released = displayState.saveSelected(designLive.current.parts, selected.keys);
      const parts = removeParts(unlinkPartialSelection(released, selected), invalid);
      if (commit({ ...design, parts }))
        setSelection({
          keys: selected.keys.filter((k) => !invalid.includes(k)),
          ghosts: selected.ghosts.filter((k) => !invalid.includes(k)),
        });
      if (Math.abs(release.x) <= 175 && Math.abs(release.y) <= 175) marqueePending.current = false;
    } else if (current.moved) {
      releaseMarquee(release, { from: current.from, to: pointer.current });
    } else {
      if (marqueePending.current) releaseMarquee(release);
      else if (Math.abs(release.x) <= 175 && Math.abs(release.y) <= 175)
        setSelection(toggleSelection(design.parts, selectionLive.current, current.hit, symmetric));
      if (Math.abs(release.x) <= 175 && Math.abs(release.y) <= 175) marqueePending.current = false;
    }
    draw();
  }
  // The one exit request: the exit button and the browser's Back both call it, so they cannot
  // diverge. The save/discard dialog asks before anything is lost. While the guide, an alert or
  // a dialog has the editor inert, the request does nothing and says so (false).
  function requestExit(): boolean {
    if (saveDialog || sharing || entering || guideActive || alertActive) return false;
    setDetails(null);
    if (!endNudge()) return false;
    dialogOpener.current = document.activeElement as HTMLElement | null;
    const { tank, limit } = creatorFinalDesign(designLive.current, statsOf, {
      overGame,
      level,
      maxClass,
    });
    setSaveDialog({ kind: 'exit', tank, limitError: creatorLimitMessage(limit) });
    return true;
  }
  useEffect(() => {
    if (exitGuard) exitGuard.current = requestExit;
  });
  useEffect(
    () => () => {
      if (exitGuard) exitGuard.current = null;
    },
    [exitGuard],
  );
  /**
   * The build as SAVE or Share takes it, or nothing after saying why it cannot be taken. A run's
   * level limits hold what a save installs; a code installs nothing, so Share leaves them out.
   */
  function finishedTank(use: 'save' | 'share'): TankDesign | undefined {
    setDetails(null);
    // The saved design and the limit check come from the final geometry: a nudge still
    // running is ended first and the stats are asked without the held shortcut.
    if (!endNudge()) return;
    const { tank, limit } = creatorFinalDesign(designLive.current, statsOf, {
      overGame,
      level,
      maxClass,
    });
    const limited = limit && !(use === 'share' && overGame);
    const error =
      creatorSavePrerequisite(tank, use) ?? (limited ? CREATOR_EDIT_ERRORS[limit] : null);
    if (error) {
      showEditorAlert(error);
      return;
    }
    return tank;
  }
  // The Share button takes the focus back once the editor is no longer inert.
  const shareButton = useRef<HTMLButtonElement>(null),
    wasSharing = useRef(false);
  useEffect(() => {
    if (wasSharing.current && !sharing) shareButton.current?.focus({ preventScroll: true });
    wasSharing.current = !!sharing;
  }, [sharing]);
  // The same for the code window: the button takes the focus back when it closes.
  const codeButton = useRef<HTMLButtonElement>(null),
    wasEntering = useRef(false);
  useEffect(() => {
    if (wasEntering.current && !entering) codeButton.current?.focus({ preventScroll: true });
    wasEntering.current = entering;
  }, [entering]);
  const covered = !!saveDialog || !!sharing || entering || guideActive || alertActive;
  const editor = (
    <div
      ref={creatorBox}
      className={`creator stage-background ${overGame ? 'over-game' : ''}`}
      data-design={JSON.stringify(finalDesign)}
      data-displayed-design={JSON.stringify({ ...finalDesign, parts: displayedParts })}
      inert={covered}
      aria-hidden={covered || undefined}
      onPointerDownCapture={(event) => canceledPointers.current.delete(event.pointerId)}
      onPointerCancelCapture={(event) => canceledPointers.current.add(event.pointerId)}
      onLostPointerCaptureCapture={(event) => {
        if (event.buttons & 1) canceledPointers.current.add(event.pointerId);
      }}
      onPointerUpCapture={(event) => {
        if (canceledPointers.current.delete(event.pointerId))
          releasedEvents.current.add(event.nativeEvent);
      }}
      onPointerUp={stageSelectionRelease}
    >
      <CreatorButton
        name="SymmetricMode_mc"
        label="Symmetric Mode"
        checked={symmetric}
        onClick={() => {
          setSymmetric(!symmetric);
          setSelection(emptySelection());
        }}
      />
      <CreatorButton
        name="LoadTank_mc"
        label="Load a Tank..."
        onClick={() => {
          setDetails(null);
          onLoad({
            avatar: design.avatar,
            level,
            maxClass,
            gunPoints: budget,
            unlockedParts,
            profileMaxClass,
          });
        }}
      />
      <CreatorButton
        name="SaveExit_mc"
        label="SAVE"
        onClick={() => {
          const tank = finishedTank('save');
          if (!tank) return;
          setDesign(tank);
          dialogOpener.current = document.activeElement as HTMLElement | null;
          setSaveDialog({ kind: 'save', tank, limitError: '' });
        }}
      />
      <CreatorButton name="Exit_mc" label="Exit tank creator" onClick={() => void requestExit()} />
      <button
        type="button"
        ref={shareButton}
        className="creator-share finger-target"
        onClick={() => setSharing(finishedTank('share') ?? null)}
      >
        Share
      </button>
      <button
        type="button"
        ref={codeButton}
        className="creator-code finger-target"
        aria-label="Enter tank code"
        onClick={() => setEntering(true)}
      >
        Code
      </button>
      <div className="creator-meters">
        <div>
          Class {classId}
          <span className="creator-meter">
            <i style={{ width: `${(classId / maxClass) * 100}%` }} />
          </span>
          <small>Max Class: {maxClass}</small>
          <small>{toNextTier === null ? 'Largest class' : `Next class: +${toNextTier}`}</small>
        </div>
        <div>
          Complexity
          <span className={`creator-meter ${bp > 100 ? 'invalid' : ''}`}>
            <i style={{ width: `${Math.min(100, bp)}%` }} />
          </span>
          {usableFrom === undefined ? null : (
            <small>
              {usableFrom === null ? 'Usable at no level' : `Usable from level ${usableFrom}`}
            </small>
          )}
        </div>
        <div className={gp > budget ? 'invalid' : ''}>
          GP: {gp}
          <small>Max GP: {budget}</small>
        </div>
      </div>
      <div className="creator-workspace">
        <canvas
          ref={canvas}
          width="700"
          height="700"
          style={{
            left: CREATOR_CONTROLS.workspace.tx / 20 - 175,
            top: CREATOR_CONTROLS.workspace.ty / 20 - 175,
          }}
          aria-label="Tank design area. Choose a palette row, then drag its preview here. For keyboard placement, activate the preview, move with arrow keys and press Enter. Click parts to toggle selection. Drag empty space to select a group. Drag selected parts to move them."
          onPointerDown={(e) => {
            if (e.button !== 0) return;
            setAdvanced(false);
            const pos = point(e);
            pointer.current = pos;
            if (placement.current?.mode === 'keyboard') {
              finishPlacement(pos);
              return;
            }
            const hit = [...displayedParts].reverse().find((p) => hitPart(p, pos.x, pos.y));
            const moving = displayedParts.some(
              (p) => selection.keys.includes(p.key) && hitPart(p, pos.x, pos.y),
            );
            drag.current = {
              before: structuredClone(design),
              beforeDisplay: structuredClone(displayedParts),
              from: pos,
              hit: hit?.key,
              moving,
              moved: false,
              selection,
              beforeMarquee: marqueePending.current,
              session: null,
            };
            e.currentTarget.setPointerCapture(e.pointerId);
          }}
          onPointerMove={(e) => {
            const pos = point(e);
            pointer.current = pos;
            const current = drag.current;
            if (current) {
              // The drag begins on the first move event, including zero delta.
              // A delivered move suppresses the following click selection toggle.
              current.moved = true;
              if (current.moved && current.moving) {
                current.session = advanceSelectionDrag(
                  current.session ??
                    beginSelectionDrag(
                      current.beforeDisplay,
                      current.selection,
                      current.from,
                      symmetric,
                      snapLocked.current,
                      pos,
                    ),
                  pos,
                );
                displayState.adopt(current.session.parts);
                setDesign({
                  ...designLive.current,
                  parts: editorDisplayTopology(designLive.current.parts, current.session.parts),
                });
                setSelection(current.session.selection);
              } else {
                marqueePending.current = true;
                draw();
              }
            } else if (placing) draw();
          }}
          tabIndex={0}
          onKeyDown={(e) => {
            if (placement.current?.mode !== 'keyboard') return;
            const delta = {
              ArrowLeft: [-1, 0],
              ArrowRight: [1, 0],
              ArrowUp: [0, -1],
              ArrowDown: [0, 1],
            }[e.key];
            if (delta) {
              e.preventDefault();
              const step = e.shiftKey ? 5 : 1;
              pointer.current = {
                x: pointer.current.x + delta[0] * step,
                y: pointer.current.y + delta[1] * step,
              };
              draw();
            } else if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              finishPlacement(pointer.current);
              preview.current?.focus();
            } else if (e.key === 'Escape') {
              e.preventDefault();
              finishPlacement(pointer.current, true);
              preview.current?.focus();
            }
          }}
          onPointerUp={(event) => {
            if (event.button !== 0) return;
            releasedEvents.current.add(event.nativeEvent);
            finishDrag(false, point(event));
          }}
          onPointerCancel={() => finishDrag(true)}
        />
        {advanced ? (
          <CreatorStatsTab basic onClick={() => setAdvanced(false)} />
        ) : (
          <CreatorStats design={design} classId={classId} />
        )}
      </div>
      {!design.avatar ? (
        <CreatorEnemyStats
          values={{ life: stats.health, reward: stats.reward, speed: stats.speed }}
          open={advanced}
          onOpen={() => setAdvanced(true)}
        />
      ) : null}
      {/* Source hides these clips without removing their later CLICK listeners. */}
      <div hidden={!active}>
        <span className="sr-only" role="status">
          Selected parts ({selection.keys.length})
        </span>
        <CreatorButton
          name="DeleteButton_mc"
          label="Delete selected part"
          releaseAction
          onClick={() => {
            commit({
              ...designLive.current,
              parts: removeParts(designLive.current.parts, selectionLive.current.keys),
            });
            setSelection(emptySelection());
          }}
        />
        <CreatorButton
          name="BringFront_mc"
          label="To front"
          onClick={() =>
            commit({
              ...designLive.current,
              parts: orderSelection(designLive.current.parts, selectionLive.current, true),
            })
          }
        />
        <CreatorButton
          name="SendBack_mc"
          label="To back"
          onClick={() =>
            commit({
              ...designLive.current,
              parts: orderSelection(designLive.current.parts, selectionLive.current, false),
            })
          }
        />
        <CreatorButton
          name="AlignCenter_mc"
          label="Align to Center"
          onClick={() => {
            const selected = selectionLive.current;
            const next = centerSelection(displayState.present(designLive.current.parts), selected);
            displayState.center(selected.keys);
            const parts = next.parts.map((part) => {
              const saved = design.parts.find((p) => p.key === part.key)!;
              return {
                ...part,
                x: saved.x,
                y: selected.keys.includes(part.key) ? 0 : saved.y,
                rotation: saved.rotation,
                scale: saved.scale,
              };
            });
            if (commit({ ...design, parts })) setSelection(next.selection);
          }}
        />
        {([-1, 1] as const).map((direction) => (
          <CreatorButton
            key={direction}
            name={direction < 0 ? 'Left_mc' : 'Right_mc'}
            label={direction < 0 ? 'Move selection left' : 'Move selection right'}
            onClick={() => {
              const next = nudgedDesign(direction, selectionLive.current);
              setDesign(next);
            }}
            onKeyboardClick={() => commit(nudgedDesign(direction, selectionLive.current))}
            onHoldStart={() => beginNudge(direction)}
            onHoldEnd={endNudge}
          />
        ))}
        {CREATOR_CONTROLS.sliders.map((layout) => (
          <CreatorSlider
            key={layout.name}
            layout={layout}
            label={layout.name === 'Resize_mc' ? 'Part scale' : 'Part rotation'}
            value={layout.name === 'Resize_mc' ? transform.scale : transform.rotation}
            resetKey={selection}
            min={layout.name === 'Resize_mc' ? 0.5 : 0}
            max={layout.name === 'Resize_mc' ? 2 : 360}
            point={(event, handle) =>
              stageDisplayPoint(
                event,
                canvas.current!.closest('.creator')!,
                layout.matrix,
                displayMatrixProduct(layout.matrix, {
                  ...DISPLAY_IDENTITY,
                  tx: displayTwips(handle.x),
                  ty: displayTwips(handle.y),
                }),
              )
            }
            onChange={(value) =>
              changePart(layout.name === 'Resize_mc' ? { scale: value } : { rotation: value })
            }
            onBegin={() => beginControl(layout.name === 'Resize_mc' ? 'scale' : 'rotation')}
            onEnd={endControl}
            onRelease={(event, handle) =>
              stageSelectionRelease(
                event,
                stageDisplayPoint(
                  event,
                  canvas.current!.closest('.creator')!,
                  CREATOR_CONTROLS.workspace,
                  displayMatrixProduct(layout.matrix, {
                    ...DISPLAY_IDENTITY,
                    tx: displayTwips(handle.x),
                    ty: displayTwips(handle.y),
                  }),
                ),
              )
            }
          />
        ))}
      </div>
      <CreatorButton
        name="Undo_mc"
        label="Undo"
        disabled={history.length <= 1}
        onClick={() => {
          // A nudge still running ends without committing: undo replaces the build it moved.
          nudge.end();
          setNudging(false);
          const next = undoEditorSnapshot(historyLive.current),
            restored = { ...designLive.current, parts: acceptedEditorParts(next) };
          setSnapshots(next);
          displayState.reset(restored.parts);
          setDesign(restored);
          artwork.current?.clearLayer('design');
          setSelection(emptySelection());
          setMessage('');
        }}
      />
      {message ? (
        <p role="alert" className="creator-message">
          {message}
        </p>
      ) : null}
      <CreatorPaletteFrame />
      <button
        type="button"
        ref={preview}
        className="creator-part-preview"
        style={{
          left:
            CREATOR_PALETTE.origin.tx / 20 +
            CREATOR_PALETTE.library.matrix.tx / 20 +
            CREATOR_PALETTE.library.preview.x +
            CREATOR_PALETTE.library.preview.bounds.x,
          top:
            CREATOR_PALETTE.origin.ty / 20 +
            CREATOR_PALETTE.library.matrix.ty / 20 +
            CREATOR_PALETTE.library.preview.y +
            CREATOR_PALETTE.library.preview.bounds.y,
          width: CREATOR_PALETTE.library.preview.bounds.width,
          height: CREATOR_PALETTE.library.preview.bounds.height,
        }}
        disabled={chosen === null}
        aria-label={chosen ? `Drag ${partById(chosen)?.name} into design` : 'Choose a part'}
        onPointerDown={(e) => {
          if (e.button !== 0 || chosen === null) return;
          setAdvanced(false);
          beginPlacement(chosen, 'pointer', point(e));
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          if (placement.current?.mode === 'pointer') {
            pointer.current = point(e);
            draw();
          }
        }}
        onPointerUp={() => finishPlacement(pointer.current)}
        onPointerCancel={() => finishPlacement(pointer.current, true)}
        onClick={(e) => {
          if (e.detail !== 0 || chosen === null) return;
          beginPlacement(chosen, 'keyboard', { x: 0, y: 0 });
          canvas.current?.focus();
        }}
      >
        <canvas ref={previewCanvas} width={282} height={134} aria-hidden="true" />
      </button>
      <CreatorPaletteTabs
        avatar={design.avatar}
        category={category}
        onCategory={(id) => {
          setDetails(null);
          setAdvanced(false);
          setCategory(id);
          setChosen(
            firstAffordablePart(
              PARTS.filter((p) => Math.floor(p.id / 1000) === id),
              paletteContext,
            ),
          );
          placement.current = null;
          setPlacing(null);
        }}
      />
      <CreatorPaletteRows
        key={category}
        parts={palette}
        context={paletteContext}
        chosen={chosen}
        detailsId={details ? detailsId : undefined}
        onScrollStart={() => {
          workspaceSuspended.current = true;
        }}
        onScrollEnd={() => {
          workspaceSuspended.current = false;
          marqueePending.current = false;
        }}
        onDetails={(anchor) =>
          setDetails(anchor ? { ...anchor, instance: ++detailsCounter.current } : null)
        }
        onHeld={(id) =>
          setHeldPart(
            id !== null && creatorBox.current
              ? { id, place: heldStripPlace(creatorBox.current) }
              : null,
          )
        }
        onChoose={(id) => {
          if (details && chosen !== id)
            setDetails({ ...details, id, selected: true, instance: ++detailsCounter.current });
          setAdvanced(false);
          setChosen(id);
          placement.current = null;
          setPlacing(null);
          setMessage('');
        }}
      />
      <CreatorSelectionInfo icons={selectionIcons} />
      <CreatorPartDetails focus={details} canvas={detailCanvas} id={detailsId} />
      {heldPart ? <CreatorHeldStrip {...heldPart} /> : null}
    </div>
  );
  return (
    <>
      {editor}
      {guideActive ? (
        <CreatorGuide seen={false} onStart={onHelpStart} onClose={() => setGuideActive(false)} />
      ) : null}
      <CreatorAlert request={alertRequest} onActiveChange={setAlertActive} />
      {sharing ? <SharePanel tank={sharing} onClose={() => setSharing(null)} /> : null}
      {entering ? (
        <TankCodeDialog onImport={onImportCode} onClose={() => setEntering(false)} />
      ) : null}
      {saveDialog ? (
        <CreatorSaveDialog
          kind={saveDialog.kind}
          tank={saveDialog.tank}
          initialName={initialSaveName}
          opener={dialogOpener.current}
          limitError={saveDialog.limitError}
          onSave={onSave}
          onClose={() => setSaveDialog(null)}
          onExit={onExit}
        />
      ) : null}
    </>
  );
}
