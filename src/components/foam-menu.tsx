'use client';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';
import type { MainMenuMotion } from '@/game/core/main-menu';
import type { TankDesign } from '@/game/core/types';
import {
  Foam,
  foamLayer,
  homeLayout,
  homeSeats,
  restingAt,
  restingPlaces,
  type FoamTouch,
} from '@/game/render/menu-foam';
import type { StageRuntime } from '@/game/services/stage-runtime';
import './foam-menu.css';
import { LegalLinks } from './legal-links';
import { TankPreview } from './tank-preview';
import { Icon } from './ui';
import { buildVersionLabel } from './version-label';

/** The buttons in the order the keyboard walks them. `word`: what stands on the bubble. */
const BUTTONS = [
  { id: 'play_btn', label: 'Play', word: 'Play', icon: 'play' },
  // (Two short lines and no glyph: its bubble is small, and the plus is Build's.)
  { id: 'newGame_btn', label: 'New game', word: 'New\ngame', icon: null },
  { id: 'partsPacks_btn', label: 'My tanks', word: 'My tanks', icon: 'library' },
  { id: 'enemyCreator_btn', label: 'Enemy tank creator', word: 'Build', icon: 'plus' },
  { id: 'sources_btn', label: 'Enemy sources', word: 'Enemies', icon: 'sliders' },
  { id: 'arena_btn', label: 'Test arena', word: 'Arena', icon: 'target' },
  { id: 'workshop_btn', label: 'Workshop', word: 'Workshop', icon: 'workshop' },
  { id: 'settings_btn', label: 'Settings', word: 'Settings', icon: 'settings' },
] as const satisfies readonly {
  id: string;
  label: string;
  word: string;
  icon: string | null;
}[];

export type MenuAction = (typeof BUTTONS)[number]['id'];

/** The card's size of the tank's picture: a card shows a small tank small, whatever its own size. */
const TANK_SIZE = 96;

/** What lies over the menu takes no input while the menu moves, and has the focus after that. */
function presentMenuOverlay(
  root: HTMLFieldSetElement | null,
  motion: MainMenuMotion,
  covered: boolean,
) {
  if (!root) return;
  const wasBlocked = root.disabled;
  root.disabled = motion.busy;
  root.dataset.menuBusy = String(motion.busy);
  if (wasBlocked && !motion.busy && covered && !root.contains(document.activeElement))
    root.querySelector<HTMLElement>('[role="dialog"]')?.focus();
}

/**
 * Home (decision 293): one lump of foam, with a button on each large bubble, the player's tank inside
 * Play, and small bubbles between them to pop. The foam is drawn with the reef behind it
 * (`foamLayer`, `MenuReef`); without a live reef every button shows a plain bubble of its own. The
 * menu's fades and guards are `MainMenuMotion`'s.
 */
export function FoamMenu({
  stage,
  motion,
  covered,
  main,
  replaceable,
  workshopNew,
  tank,
  overlayRoot,
  onAction,
}: {
  stage: StageRuntime;
  motion: MainMenuMotion;
  covered: boolean;
  /**
   * What the main button does. `continue`: there is a run to go on with, and New game has its own
   * bubble. `loading`: the saved run is still being looked for, and the button takes no press.
   */
  main: 'loading' | 'play' | 'continue';
  /** There is a saved run that cannot be continued: New game is there too. */
  replaceable: boolean;
  /** A weekly pack the player has not opened is out: the Workshop button wears a "NEW" tag. */
  workshopNew: boolean;
  /** The tank the main button starts with. */
  tank: TankDesign;
  overlayRoot: RefObject<HTMLFieldSetElement | null>;
  onAction: (name: MenuAction) => void;
}) {
  const root = useRef<HTMLDivElement>(null),
    buttons = useRef(new Map<string, HTMLButtonElement>()),
    offersNew = main === 'continue' || replaceable,
    [foam] = useState(() => new Foam(homeSeats(offersNew))),
    [size, setSize] = useState(() => ({ width: window.innerWidth, height: window.innerHeight })),
    // Play's bubble has been there at its full size.
    [grown, setGrown] = useState(false),
    layout = homeLayout(size.width, size.height),
    places = useMemo(
      () => restingPlaces(homeSeats(offersNew), layout.scale),
      [offersNew, layout.scale],
    ),
    now = useRef({ covered, layout, places });
  useEffect(() => {
    const resize = () => setSize({ width: window.innerWidth, height: window.innerHeight });
    resize();
    window.addEventListener('resize', resize);
    return () => window.removeEventListener('resize', resize);
  }, []);
  useLayoutEffect(() => {
    now.current = { covered, layout, places };
  });
  useLayoutEffect(() => {
    foam.seat(homeSeats(offersNew));
    // Found while the menu is still away: New game waits for the others.
    if (motion.parked) foam.clear();
  }, [foam, motion, offersNew]);
  useLayoutEffect(() => {
    foam.scale = layout.scale;
    if (motion.parked) foam.clear();
    else foam.settle();
  }, [foam, motion, layout.scale]);

  useLayoutEffect(() => {
    const box = root.current!;
    let last = 0,
      parked = motion.parked,
      pointer: { x: number; y: number } | null = null;
    const touch = (id: string): FoamTouch => {
      const node = buttons.current.get(id);
      if (!node || node.matches('[aria-disabled="true"]')) return undefined;
      if (node.matches(':active')) return 'pressed';
      return node.matches(':hover, :focus-visible') ? 'lit' : undefined;
    };
    const draw = () => {
      const { covered, layout, places } = now.current,
        time = performance.now() / 1000,
        shut = motion.parked || covered,
        calm =
          foamLayer.still ||
          stage.background.efficient ||
          document.documentElement.dataset.reducedMotion === 'on';
      if (motion.parked !== parked) {
        parked = motion.parked;
        if (parked) foam.clear();
        else if (calm) foam.settle();
        else foam.grow();
        foamLayer.version++;
      }
      const alpha = Math.max(0, Math.min(1, motion.controlAlpha)),
        // Plain bubbles do not sway: on a device without a graphics chip every frame that moves
        // anything over the reef's picture is a slow one.
        still = calm || !foamLayer.painted,
        moved = foam.step(last ? time - last : 0, time, shut ? null : pointer, still, touch);
      last = time;
      const shown = { foam, x: layout.x, y: layout.y, alpha },
        was = foamLayer.shown;
      if (moved || was?.alpha !== alpha || was.x !== layout.x || was.y !== layout.y)
        foamLayer.version++;
      foamLayer.shown = shown;
      box.dataset.menuAge = String(motion.age);
      box.dataset.menuParked = String(motion.parked);
      box.dataset.menuBusy = String(motion.busy);
      box.dataset.painted = String(foamLayer.painted);
      const controls = box.querySelector<HTMLElement>('.main-menu-controls')!;
      controls.inert = shut;
      controls.style.opacity = String(alpha);
      box.querySelector<HTMLElement>('.foam-title')!.style.opacity = String(
        Math.max(0, Math.min(1, motion.titleAlpha)),
      );
      for (const cell of foam.cells) {
        const node = buttons.current.get(cell.seat.id),
          place = places.get(cell.seat.id);
        if (!node || !place) continue;
        // The button stays where it is, so that it is easy to hit; what stands on it moves along.
        const size = cell.r / (cell.seat.r * foam.scale),
          at = foam.middle(cell),
          face = node.firstElementChild as HTMLElement;
        if (size > 0.9 && cell.seat.id === 'play_btn') setGrown(true);
        // Only what stands on it: the button is there from the menu's first moment.
        face.style.visibility = size < 0.4 ? 'hidden' : 'visible';
        face.style.transform = `translate(${(at.x - place.x).toFixed(1)}px, ${(at.y - place.y).toFixed(1)}px) scale(${size.toFixed(3)})`;
      }
      presentMenuOverlay(overlayRoot.current, motion, covered);
    };
    draw();
    const unsubscribe = stage.subscribe({ beforeStep: () => motion.advance(), draw });
    /** The small bubble at this place of the window: only drawn foam has any to pop. */
    const sudsAt = (event: PointerEvent) => {
      const { layout, covered } = now.current;
      if (covered || motion.parked || !foamLayer.painted) return;
      if ((event.target as Element).closest('button, a')) return;
      const cell = foam.at(event.clientX - layout.x, event.clientY - layout.y);
      return cell?.seat.button ? undefined : cell;
    };
    const move = (event: PointerEvent) => {
      const { layout } = now.current;
      pointer =
        event.pointerType === 'touch'
          ? null
          : { x: event.clientX - layout.x, y: event.clientY - layout.y };
      box.style.cursor = sudsAt(event) ? 'pointer' : '';
    };
    const leave = () => (pointer = null);
    const down = (event: PointerEvent) => {
      const cell = sudsAt(event);
      if (cell) foam.pop(cell, 2.5 + Math.random() * 2);
    };
    box.addEventListener('pointermove', move);
    box.addEventListener('pointerleave', leave);
    box.addEventListener('pointerdown', down);
    return () => {
      unsubscribe();
      box.removeEventListener('pointermove', move);
      box.removeEventListener('pointerleave', leave);
      box.removeEventListener('pointerdown', down);
      foamLayer.shown = null;
      foamLayer.version++;
    };
  }, [stage, motion, foam, overlayRoot]);

  const act = (id: MenuAction) => {
    if (motion.busy || motion.parked || now.current.covered) return;
    // (Enemy sources waits as well: it must know whether there is a save to ask about.)
    if (main === 'loading' && (id === 'play_btn' || id === 'sources_btn')) return;
    onAction(id);
  };
  /**
   * The buttons are round and lie a little over each other, where the bubbles share a wall: a press
   * there is for the bubble on whose side of the wall it is.
   */
  const pressed = (event: { clientX: number; clientY: number }, id: MenuAction): MenuAction => {
    // (At rest, as the buttons are, also while the bubbles still grow.)
    const owner = restingAt(
      homeSeats(offersNew),
      layout.scale,
      event.clientX - layout.x,
      event.clientY - layout.y,
    );
    return BUTTONS.find((button) => owner?.id === button.id)?.id ?? id;
  };
  const waits = main === 'loading';
  return (
    <>
      <div ref={root} className="main-menu foam-menu">
        <div className="foam-space">
          <h1
            className="foam-title"
            style={{ top: layout.title.y, fontSize: layout.title.width * 0.212 }}
          >
            soap tank
          </h1>
          <div className="main-menu-controls" inert>
            {BUTTONS.map(({ id, label, word, icon }) => {
              if (id === 'newGame_btn' && !offersNew) return null;
              const place = places.get(id)!,
                d = 2 * layout.scale * homeSeats(offersNew).find((seat) => seat.id === id)!.r,
                play = id === 'play_btn',
                resumes = play && main === 'continue',
                tagged = id === 'workshop_btn' && workshopNew,
                waiting = waits && (play || id === 'sources_btn');
              return (
                <button
                  key={id}
                  type="button"
                  ref={(node) => {
                    if (node) buttons.current.set(id, node);
                    else buttons.current.delete(id);
                  }}
                  className={`foam-button${play ? ' foam-play' : ''}`}
                  data-menu-control={id}
                  aria-label={
                    resumes ? 'Continue' : play && waits ? 'Looking for a saved run' : label
                  }
                  aria-disabled={waiting || undefined}
                  aria-describedby={tagged ? 'menu-workshop-new' : undefined}
                  style={{
                    left: layout.x + place.x - d / 2,
                    top: layout.y + place.y - d / 2,
                    width: d,
                    height: d,
                    fontSize: Math.max(11, d * 0.125),
                  }}
                  onClick={(event) => act(event.detail ? pressed(event, id) : id)}
                >
                  <span className="foam-face">
                    {play ? (
                      <span
                        className="foam-tank"
                        aria-hidden="true"
                        style={{ scale: (d * 0.62) / TANK_SIZE }}
                      >
                        {/* It takes its sharpness from the size it first has on the screen. */}
                        {grown ? (
                          <TankPreview
                            key={layout.scale}
                            tank={tank}
                            size={TANK_SIZE}
                            tapPlays={false}
                          />
                        ) : null}
                      </span>
                    ) : icon ? (
                      <Icon name={icon} size={Math.round(d * 0.27)} />
                    ) : null}
                    <span className="foam-word" aria-hidden="true">
                      {resumes ? 'Continue' : play && waits ? '' : word}
                    </span>
                    {tagged ? (
                      <>
                        <span
                          className="menu-new-tag"
                          aria-hidden="true"
                          data-testid="menu-new-tag"
                        >
                          NEW
                        </span>
                        <span id="menu-workshop-new" className="sr-only">
                          A new weekly pack is out
                        </span>
                      </>
                    ) : null}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>
      {/* Outside the menu's box: they stay in the window's corner. */}
      <span className="menu-version">{buildVersionLabel()}</span>
      <LegalLinks inert={covered} />
    </>
  );
}
