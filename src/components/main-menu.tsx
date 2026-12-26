'use client';
import { useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { MAIN_MENU, type MainMenuMotion } from '@/game/core/main-menu';
import type { StageRuntime } from '@/game/services/stage-runtime';
import { LegalLinks } from './legal-links';
import { BubbleText, Icon } from './ui';
import { buildVersionLabel } from './version-label';
import { menuTarget, SAVED_MENU_CONTROLS, type MenuTarget } from '@/game/core/menu-hit';
import { MenuPointer } from '@/game/services/menu-pointer';
import { holdHint } from '@/game/services/press-hold';

const controls = [
  { name: 'play_btn', label: 'Play', hint: 'Play / Tutorial', css: 'play', icon: 'play', size: 78 },
  {
    name: 'settings_btn',
    label: 'Settings',
    hint: 'Settings',
    css: 'settings',
    icon: 'settings',
    size: 21,
  },
  {
    name: 'partsPacks_btn',
    label: 'My tanks',
    hint: 'My tanks',
    css: 'library',
    icon: 'plus',
    size: 28,
  },
  {
    name: 'enemyCreator_btn',
    label: 'Enemy tank creator',
    hint: 'Enemy Tank Creator',
    css: 'create',
    icon: 'library',
    size: 26,
  },
  // Added in step 8: the test arena, under Play, between Settings and the Workshop. A stand-in
  // glyph (a practice target).
  {
    name: 'arena_btn',
    label: 'Test arena',
    hint: 'Test Arena',
    css: 'arena',
    icon: 'target',
    size: 22,
  },
  // Added in step 9 (decision 150): the workshop, in the row of Settings, where it mirrors Settings
  // across Play: the spot the Profiles button had until decision 170 took it out (UNCONFIRMED
  // place; the maintainer decided the button, not where it stands). A stand-in glyph (a workbench).
  {
    name: 'workshop_btn',
    label: 'Workshop',
    hint: 'Workshop',
    css: 'workshop',
    icon: 'workshop',
    size: 22,
  },
  // Added in step 9 (workstream F, "Quick play"; decided 2026-12-06): Play starts a run at once
  // with the enemy sources used last, and this opens the sources screen. It stands above the Enemy
  // tank creator, on the right of Play (UNCONFIRMED place: the plan names the button, not where it
  // stands). A stand-in glyph (sliders).
  {
    name: 'sources_btn',
    label: 'Enemy sources',
    hint: 'Enemy sources',
    css: 'sources',
    icon: 'sliders',
    size: 22,
  },
  // Only with Continue, under it. Words instead of a glyph: it replaces the saved run.
  { name: 'newGame_btn', label: 'New game', hint: 'New game', css: 'new-game' },
] as const;

export type MenuAction = (typeof controls)[number]['name'];

/** What lies over the menu takes no input while the menu moves, and has the focus after that. */
export function presentMenuOverlay(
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

/** The classic look's menu (`FoamMenu` is the photoreal one's). */
export function MainMenu({
  stage,
  motion,
  covered,
  main = 'play',
  replaceable = false,
  workshopNew = false,
  overlayRoot,
  onAction,
}: {
  /** A weekly pack the player has not opened is out: the Workshop button wears a "NEW" tag. */
  workshopNew?: boolean;
  stage: StageRuntime;
  motion: MainMenuMotion;
  covered: boolean;
  /**
   * What the main button does. `continue`: there is a run to go on with, and New game stands under
   * it. `loading`: the saved run is still being looked for, and the button takes no press.
   */
  main?: 'loading' | 'play' | 'continue';
  /** There is a saved run that cannot be continued: New game stands under Play too. */
  replaceable?: boolean;
  overlayRoot: RefObject<HTMLFieldSetElement | null>;
  onAction: (name: MenuAction) => void;
}) {
  const root = useRef<HTMLDivElement>(null),
    buttons = useRef<HTMLDivElement>(null),
    title = useRef<HTMLDivElement>(null),
    isCovered = useRef(covered),
    mainNow = useRef(main);
  const hasSave = main === 'continue',
    offersNew = hasSave || replaceable,
    offersNewNow = useRef(offersNew);
  /** A control's name and caption as they read now. */
  const shown = (control: (typeof controls)[number]) => {
    if (control.name !== 'play_btn' || mainNow.current === 'play') return control;
    return mainNow.current === 'continue'
      ? { ...control, label: 'Continue', hint: 'Continue' }
      : { ...control, label: 'Looking for a saved run', hint: '' };
  };
  const redraw = useRef<() => void>(() => {});
  const pointer = useRef<MenuPointer | null>(null),
    callbacks = useRef({ onAction });
  const [message, setMessage] = useState('');
  const [error, setError] = useState(false);
  useLayoutEffect(() => {
    isCovered.current = covered;
  }, [covered]);
  useLayoutEffect(() => {
    callbacks.current = { onAction };
  }, [onAction]);
  useLayoutEffect(() => {
    mainNow.current = main;
    offersNewNow.current = offersNew;
    redraw.current();
  }, [main, offersNew]);
  const activate = (target: MenuTarget) => {
    // A press on any registered target clears the message before the busy guard runs.
    setMessage('');
    if (motion.busy || motion.parked || isCovered.current) return;
    // (Enemy sources waits as well: it must know whether there is a save to ask about.)
    if (
      (target.name === 'play_btn' || target.name === 'sources_btn') &&
      mainNow.current === 'loading'
    )
      return;
    const control = controls.find((c) => c.name === target.name);
    if (control) callbacks.current.onAction(control.name);
  };
  useLayoutEffect(() => {
    let cancelled = false,
      dispose: (() => void) | undefined;
    const release = () => {
      const cleanup = dispose;
      dispose = undefined;
      cleanup?.();
    };
    const input = new MenuPointer(root.current!, {
      enabled: () => !motion.parked && !isCovered.current,
      pick: (point) => menuTarget(point, offersNewNow.current ? SAVED_MENU_CONTROLS : undefined),
      hover: (target) => {
        const control = target && controls.find((c) => c.name === target.name);
        setMessage(control ? shown(control).hint : '');
      },
      release: activate,
      paint: () => redraw.current(),
    });
    pointer.current = input;
    const present = () => {
      if (!root.current || !buttons.current) return;
      root.current.dataset.menuAge = String(motion.age);
      root.current.dataset.menuParked = String(motion.parked);
      root.current.dataset.menuBusy = String(motion.busy);
      root.current.dataset.controlAlpha = String(motion.controlAlpha);
      root.current.dataset.titleAlpha = String(motion.titleAlpha);
      buttons.current.inert = motion.parked || isCovered.current;
      for (const [index, piece] of SAVED_MENU_CONTROLS.entries()) {
        // Without a save there is no New game button, the last place.
        const node = buttons.current.children[index] as HTMLElement | undefined,
          m = piece.matrix;
        if (!node) continue;
        node.style.left = `${(motion.parked ? -100 : m.tx / 20) + piece.bounds.x * m.a}px`;
        node.style.top = `${(motion.parked ? -100 : m.ty / 20) + piece.bounds.y * m.d}px`;
        node.style.opacity = String(Math.max(0, Math.min(1, motion.controlAlpha)));
        node.dataset.menuHovered = String(input.target?.name === piece.name);
      }
      if (title.current)
        title.current.style.opacity = String(Math.max(0, Math.min(1, motion.titleAlpha)));
      presentMenuOverlay(overlayRoot.current, motion, isCovered.current);
    };
    async function start() {
      const draw = () => {
        input.refresh();
        present();
      };
      redraw.current = draw;
      draw();
      const unsubscribe = stage.subscribe({ beforeStep: () => motion.advance(), draw });
      dispose = () => {
        unsubscribe();
        redraw.current = () => {};
      };
    }
    void start().catch(() => {
      release();
      input.dispose();
      if (pointer.current === input) pointer.current = null;
      if (!cancelled) setError(true);
    });
    return () => {
      cancelled = true;
      input.dispose();
      if (pointer.current === input) pointer.current = null;
      release();
    };
  }, [stage, motion, overlayRoot]);
  // The caption is plain text: default tracking and an opaque color.
  const caption = MAIN_MENU.rollover,
    captionFont = caption.font;
  return (
    <>
      <div ref={root} className="main-menu stage-background">
        <div ref={title} className="menu-title">
          <BubbleText size={57}>soap tank</BubbleText>
        </div>
        <div ref={buttons} className="main-menu-controls" inert>
          {controls.map((control, index) => {
            // New game, the last one, is there only with a saved run.
            if (control.name === 'newGame_btn' && !offersNew) return null;
            const piece = SAVED_MENU_CONTROLS[index];
            const resumes = control.name === 'play_btn' && hasSave;
            const waits = control.name === 'play_btn' && main === 'loading';
            const sourcesWait = control.name === 'sources_btn' && main === 'loading';
            const state = resumes ? ' menu-continue' : waits || sourcesWait ? ' menu-waiting' : '';
            const tagged = control.name === 'workshop_btn' && workshopNew;
            return (
              <button
                key={control.name}
                className={`menu-orb menu-${control.css}${state}`}
                aria-label={
                  resumes ? 'Continue' : waits ? 'Looking for a saved run' : control.label
                }
                aria-disabled={waits || sourcesWait || undefined}
                aria-describedby={tagged ? 'menu-workshop-new' : undefined}
                data-menu-control={control.name}
                // A held finger shows the caption the way the keyboard's focus does.
                ref={holdHint(
                  () => pointer.current?.focus({ name: control.name }),
                  () => pointer.current?.blur(),
                )}
                style={{
                  left: -100,
                  top: -100,
                  opacity: 0,
                  width: piece.bounds.width * piece.matrix.a,
                  height: piece.bounds.height * piece.matrix.d,
                }}
                onFocus={(event) => {
                  if (event.currentTarget.matches(':focus-visible'))
                    pointer.current?.focus({ name: control.name });
                }}
                onBlur={() => pointer.current?.blur()}
                onClick={(event) => {
                  if (event.detail === 0) activate({ name: control.name });
                }}
              >
                {'icon' in control ? (
                  <Icon name={control.icon} size={resumes ? 48 : control.size} />
                ) : (
                  <span aria-hidden="true">NEW GAME</span>
                )}
                {resumes ? (
                  <span className="menu-word" aria-hidden="true">
                    CONTINUE
                  </span>
                ) : null}
                {tagged ? (
                  <>
                    <span className="menu-new-tag" aria-hidden="true" data-testid="menu-new-tag">
                      NEW
                    </span>
                    <span id="menu-workshop-new" className="sr-only">
                      A new weekly pack is out
                    </span>
                  </>
                ) : null}
              </button>
            );
          })}
        </div>
        <p
          className="menu-rollover-caption"
          role="status"
          style={{
            left: caption.matrix.tx / 20 + caption.bounds.x,
            top:
              caption.matrix.ty / 20 +
              caption.bounds.y +
              2 +
              captionFont.size * (captionFont.ascent / 1024 - 1),
            width: caption.bounds.width,
            height: caption.bounds.height,
            fontSize: captionFont.size,
            letterSpacing: 0,
          }}
        >
          <span className="sr-only">{message}</span>
          <span aria-hidden="true">{message}</span>
        </p>
        {error ? <span role="alert">Menu artwork could not start.</span> : null}
      </div>
      {/* Outside the menu's box: it stays in the window's corner when the box is scaled. */}
      <span className="menu-version">{buildVersionLabel()}</span>
      <LegalLinks inert={covered} />
    </>
  );
}
