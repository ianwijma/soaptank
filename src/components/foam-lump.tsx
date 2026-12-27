'use client';
import {
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
} from 'react';
import { DROPLET_SECONDS, LooseBubbles, RING_SECONDS } from '@/game/render/loose-bubbles';
import {
  Foam,
  restingAt,
  restingPlaces,
  type FoamSeat,
  type FoamTouch,
} from '@/game/render/menu-foam';
import { menuReefPixelRatio } from '@/game/render/sharpness';
import type { StageRuntime } from '@/game/services/stage-runtime';
import './foam-menu.css';
import './foam-lump.css';
import { paintFoam } from './kit/skins';
import { Icon } from './ui';

export interface LumpButton<Id extends string> {
  /** The seat it lies on. */
  id: Id;
  word: string;
  /** Its name in full, where the word on it is shorter. */
  name?: string;
  icon: ComponentProps<typeof Icon>['name'];
}
/** Where a lump lies in the view, CSS pixels: its middle, and the picture it is painted in. */
export interface LumpLayout {
  seats: readonly FoamSeat[];
  scale: number;
  x: number;
  y: number;
  picture: { left: number; top: number; width: number; height: number };
}

/** A place in the picture of the foam, for what bursts on it. */
interface Burst {
  x: number;
  y: number;
  r: number;
}

/**
 * The buttons of a screen over the dimmed game as one lump of foam, as at home (decision 308): the
 * pause screen and the win screen. The painter of the UI kit draws it on a canvas, so it needs no
 * graphics context of its own. It lies still unless it is touched: a screen that is left alone paints
 * nothing and holds no context (decision 297). Where it cannot be painted every button shows a plain
 * bubble.
 */
export function FoamLump<Id extends string, Layout extends LumpLayout>({
  stage,
  shut,
  wait = false,
  layoutOf,
  buttons: list,
  className,
  children,
  onPop,
  onAction,
}: {
  stage: StageRuntime;
  /** Something is over it, or it is going: it takes no presses. */
  shut: boolean;
  /** It is not blown yet: nothing is painted. */
  wait?: boolean;
  /**
   * The layout for a view of this size. The same function, and the same list of seats in what it
   * gives, for as long as the lump is the same: a new one puts every bubble back at once.
   */
  layoutOf: (width: number, height: number) => Layout;
  /** In the order the keyboard walks them; one whose seat is not there is left out. */
  buttons: readonly LumpButton<Id>[];
  className: string;
  /** What else lies on the screen, over the foam. */
  children?: (layout: Layout) => ReactNode;
  /** Something of this radius (CSS pixels) burst: its sound. */
  onPop?: (radius: number) => void;
  onAction: (action: Id) => void;
}) {
  const root = useRef<HTMLDivElement>(null),
    canvas = useRef<HTMLCanvasElement>(null),
    buttons = useRef(new Map<string, HTMLButtonElement>()),
    [foam] = useState(() => new Foam([], false)),
    [spray] = useState(() => new LooseBubbles()),
    // The size of the view in CSS pixels, and of one of the stage's pixels.
    [view, setView] = useState({ width: 0, height: 0, unit: 1 }),
    layout = useMemo(() => layoutOf(view.width, view.height), [layoutOf, view.width, view.height]),
    { seats, picture } = layout,
    places = useMemo(() => restingPlaces(layout.seats, layout.scale), [layout]),
    now = useRef({ shut, wait, layout, places, onPop });
  useLayoutEffect(() => {
    now.current = { shut, wait, layout, places, onPop };
  });
  useLayoutEffect(() => {
    const box = root.current!,
      measure = () => {
        const { width, height } = box.getBoundingClientRect();
        if (width) setView({ width, height, unit: width / box.offsetWidth });
      };
    measure();
    const sizes = new ResizeObserver(measure);
    sizes.observe(box);
    return () => sizes.disconnect();
  }, []);
  // Anew in every picture: another size, or another set of buttons.
  const stale = useRef(true);
  useLayoutEffect(() => {
    foam.seat(seats);
    foam.scale = layout.scale;
    foam.settle();
    stale.current = true;
  }, [foam, seats, layout.scale, picture.width, picture.height]);

  useLayoutEffect(() => {
    const box = root.current!,
      quiet = () =>
        stage.background.efficient || document.documentElement.dataset.reducedMotion === 'on';
    let last = 0,
      grown = false,
      // How sharp it was painted; a zoom, or another screen, asks for it anew.
      sharpness = 0,
      pointer: { x: number; y: number } | null = null;
    const touch = (id: string): FoamTouch => {
      const node = buttons.current.get(id);
      if (!node || now.current.shut) return undefined;
      if (node.matches(':active')) return 'pressed';
      return node.matches(':hover, :focus-visible') ? 'lit' : undefined;
    };
    const draw = () => {
      const { layout, places, shut, wait } = now.current;
      // (Not measured yet.)
      if (!canvas.current || wait) return;
      // It is blown when the screen begins, bubble by bubble.
      if (!grown) {
        grown = true;
        if (!quiet()) {
          foam.clear();
          foam.grow();
        }
      }
      const time = performance.now() / 1000,
        seconds = last ? time - last : 0,
        moved = foam.step(seconds, time, shut ? null : pointer, quiet(), touch),
        sprayed = spray.step(seconds, time, null, false);
      last = time;
      if (moved || sprayed || stale.current || sharpness !== menuReefPixelRatio()) paint(layout);
      for (const cell of foam.cells) {
        const node = buttons.current.get(cell.seat.id),
          place = places.get(cell.seat.id);
        if (!node || !place) continue;
        // The button stays where it is, so that it is easy to hit; what stands on it moves along.
        const size = cell.r / (cell.seat.r * foam.scale),
          at = foam.middle(cell),
          face = node.firstElementChild as HTMLElement;
        face.style.visibility = size < 0.4 ? 'hidden' : 'visible';
        face.style.transform = `translate(${(at.x - place.x).toFixed(1)}px, ${(at.y - place.y).toFixed(1)}px) scale(${size.toFixed(3)})`;
      }
    };
    const paint = ({ x, y, picture }: LumpLayout) => {
      const { width, height } = picture,
        middle = { x: x - picture.left, y: y - picture.top },
        drawn = paintFoam(canvas.current!, foam, { width, height, ...middle });
      // Not now: the next frame tries again.
      stale.current = !drawn;
      if (!drawn) return;
      sharpness = menuReefPixelRatio();
      box.dataset.painted = 'true';
      const { context: c, ratio } = drawn;
      c.lineWidth = 1.4 * ratio;
      for (const { x, y, r, age } of spray.rings) {
        const k = age / RING_SECONDS;
        c.strokeStyle = `rgb(235 252 255 / ${0.75 * (1 - k)})`;
        c.beginPath();
        c.arc(x * ratio, y * ratio, r * (1 + k * 0.35) * ratio, 0, 7);
        c.stroke();
      }
      c.strokeStyle = 'rgb(224 246 252 / 0.9)';
      c.fillStyle = 'rgb(160 210 224 / 0.35)';
      for (const { x, y, r, age } of spray.droplets) {
        const k = age / DROPLET_SECONDS;
        c.beginPath();
        c.arc(x * ratio, y * ratio, (r * (1 - k * k) + 0.4) * ratio, 0, 7);
        c.fill();
        c.stroke();
      }
    };
    draw();
    const unsubscribe = stage.subscribe({ draw });
    /** From the lump's own middle, CSS pixels. */
    const from = (event: PointerEvent) => {
      const { left, top } = box.getBoundingClientRect(),
        { layout } = now.current;
      return { x: event.clientX - left - layout.x, y: event.clientY - top - layout.y };
    };
    const poppable = (event: PointerEvent) => {
      if (now.current.shut || (event.target as Element).closest('button')) return undefined;
      const { x, y } = from(event),
        cell = foam.at(x, y);
      return cell && !cell.seat.button ? cell : undefined;
    };
    const move = (event: PointerEvent) => {
      pointer = event.pointerType === 'touch' ? null : from(event);
      box.style.cursor = poppable(event) ? 'pointer' : '';
    };
    const leave = () => (pointer = null);
    const down = (event: PointerEvent) => {
      const cell = poppable(event);
      if (!cell) return;
      const { layout, onPop } = now.current,
        at: Burst = {
          x: layout.x - layout.picture.left + cell.x,
          y: layout.y - layout.picture.top + cell.y,
          r: cell.r,
        };
      // Droplets are movement: without it a bubble is simply gone.
      if (!quiet()) spray.burst(at);
      onPop?.(cell.r);
      foam.pop(cell, 2.5 + Math.random() * 2);
      stale.current = true;
    };
    box.addEventListener('pointermove', move);
    box.addEventListener('pointerleave', leave);
    box.addEventListener('pointerdown', down);
    return () => {
      unsubscribe();
      box.removeEventListener('pointermove', move);
      box.removeEventListener('pointerleave', leave);
      box.removeEventListener('pointerdown', down);
    };
  }, [stage, foam, spray]);

  const press = (id: Id, event: { detail: number; clientX: number; clientY: number }) => {
    let action = id;
    // The buttons lie a little over each other, where the bubbles share a wall: a press there is for
    // the bubble on whose side of the wall it is.
    if (event.detail) {
      const { left, top } = root.current!.getBoundingClientRect(),
        x = event.clientX - left - layout.x,
        y = event.clientY - top - layout.y,
        owner = restingAt(seats, layout.scale, x, y);
      action = list.find((button) => button.id === owner?.id)?.id ?? id;
    }
    onPop?.(seats.find((seat) => seat.id === action)!.r * layout.scale);
    onAction(action);
  };
  return (
    <div ref={root} className={`foam-lump ${className}`} inert={shut} aria-hidden={shut}>
      {view.width ? (
        <div className="foam-lump-space" style={{ transform: `scale(${1 / view.unit})` }}>
          <canvas
            ref={canvas}
            aria-hidden="true"
            style={{
              left: picture.left,
              top: picture.top,
              width: picture.width,
              height: picture.height,
            }}
          />
          {children?.(layout)}
          {list.map(({ id, word, name, icon }) => {
            const place = places.get(id),
              seat = seats.find((seat) => seat.id === id);
            if (!place || !seat) return null;
            const d = 2 * layout.scale * seat.r;
            return (
              <button
                key={id}
                type="button"
                ref={(node) => {
                  if (node) buttons.current.set(id, node);
                  else buttons.current.delete(id);
                }}
                className={`foam-button${seat.warm ? ' foam-main' : ''}`}
                // (The word on it is hidden while its bubble is still small.)
                aria-label={name ?? word}
                data-foam-action={id}
                style={{
                  left: layout.x + place.x - d / 2,
                  top: layout.y + place.y - d / 2,
                  width: d,
                  height: d,
                  fontSize: Math.max(11, d * 0.125),
                }}
                onClick={(event) => press(id, event)}
              >
                <span className="foam-face">
                  <Icon name={icon} size={Math.round(d * 0.27)} />
                  <span className="foam-word">{word}</span>
                </span>
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
