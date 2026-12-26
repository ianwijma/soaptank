'use client';
import { useLayoutEffect, useRef } from 'react';
import { importMenuReef } from '@/game/render/look';
import { foamLayer } from '@/game/render/menu-foam';
import { menuReefSway, reefTooSlow, softwareGraphics, TIMED_FRAMES } from '@/game/render/menu-reef';
import { menuReefPixelRatio } from '@/game/render/sharpness';
import type { MenuReef as Reef } from '@/game/render/photoreal/menu-reef-view';
import type { StageRuntime } from '@/game/services/stage-runtime';
import { deviceRead } from '@/game/services/start-failure';
import { LOADING_REEF_UPRIGHT, LOADING_REEF_WIDE } from './loading-pictures';

/** After a reef that could not be made or was lost: this long (ms) until the next try, and how many. */
const RETRY_MS = 3000,
  TRIES = 3;
/** This device is too slow for a moving reef: it stays still until the page is loaded again. */
let tooSlow = false;

/**
 * The reef behind the menus: the loading screen's still picture, and over it the same reef live, with
 * its moving light, a slow drift and a lean toward the pointer. The live one is made while `live`,
 * and gives its graphics context back in the very step that `live` ends, before a game asks for one
 * (decision 297), and while the page is hidden. Whatever goes wrong with it, the picture is left.
 *
 * It stands still with reduced motion, in Efficiency Mode, and on a device that is too slow for it. A
 * device without a graphics chip keeps the picture.
 */
export function MenuReef({ stage, live }: { stage: StageRuntime; live: boolean }) {
  const host = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    // (The device check has read the name before any menu shows.)
    if (!live || softwareGraphics(deviceRead.facts?.renderer ?? '')) return;
    const box = host.current!;
    let reef: Reef | null = null,
      making: AbortController | null = null,
      retry: ReturnType<typeof setTimeout> | undefined,
      failures = 0,
      drawn = '',
      foamVersion = -1,
      seconds = 0,
      last = 0,
      gaps: number[] = [];
    const pointer = { x: 0, y: 0 },
      lean = { x: 0, y: 0 };
    const drop = () => {
      clearTimeout(retry);
      making?.abort();
      making = null;
      reef?.release();
      reef = null;
      foamLayer.painted = foamLayer.still = false;
    };
    const failed = () => {
      drop();
      if (++failures < TRIES) retry = setTimeout(make, RETRY_MS);
    };
    function make() {
      if (making || reef || document.visibilityState === 'hidden') return;
      const mine = (making = new AbortController());
      importMenuReef(mine.signal).then(
        (made) => {
          if (making !== mine) return made?.release();
          making = null;
          // (The test build has none.)
          if (!made) return;
          reef = made;
          drawn = '';
          seconds = last = 0;
          gaps = [];
          try {
            draw();
          } catch {
            return failed();
          }
          box.appendChild(made.canvas);
        },
        () => {
          if (making === mine) failed();
        },
      );
    }
    const show = () => {
      foamVersion = foamLayer.version;
      reef!.show(foamLayer.shown, seconds);
      foamLayer.painted = true;
    };
    const draw = () => {
      if (!reef) return;
      if (reef.lost) return failed();
      const efficient = stage.background.efficient,
        why = efficient
          ? 'efficiency'
          : document.documentElement.dataset.reducedMotion === 'on'
            ? 'reduced-motion'
            : tooSlow
              ? 'slow'
              : '',
        still = why !== '',
        size = {
          width: window.innerWidth,
          height: window.innerHeight,
          pixelRatio: menuReefPixelRatio(),
        },
        // A still reef is drawn again only when something about the picture changes.
        key = still ? `${size.width} ${size.height} ${size.pixelRatio} ${efficient}` : '',
        now = performance.now();
      foamLayer.still = still;
      if (still && key === drawn) {
        // The foam over it may move: a touched or popped bubble.
        if (foamLayer.version !== foamVersion) show();
        return;
      }
      const gap = last ? now - last : 0;
      last = now;
      if (!still) {
        if (gap > 0 && !tooSlow && gaps.length < TIMED_FRAMES) {
          gaps.push(gap);
          tooSlow = reefTooSlow(gaps) ?? false;
        }
        const step = Math.min(gap, 100) / 1000,
          follow = 1 - Math.exp(-3 * step);
        seconds += step;
        lean.x += (pointer.x - lean.x) * follow;
        lean.y += (pointer.y - lean.y) * follow;
      }
      reef.draw(size, menuReefSway(seconds, lean), still, efficient);
      show();
      drawn = key;
      // Why it stands still, for the tests and for a look with the browser's tools.
      if (reef.canvas.dataset.still !== why) reef.canvas.dataset.still = why;
    };
    const move = (event: PointerEvent) => {
      // A finger is not a pointer that hovers: the reef would jump with every tap.
      if (event.pointerType === 'touch') return;
      pointer.x = (event.clientX / window.innerWidth) * 2 - 1;
      pointer.y = (event.clientY / window.innerHeight) * 2 - 1;
    };
    const visibility = () => {
      if (document.visibilityState === 'hidden') drop();
      else {
        failures = 0;
        make();
      }
    };
    make();
    const unsubscribe = stage.subscribe({ backdrop: draw });
    window.addEventListener('pointermove', move);
    document.addEventListener('visibilitychange', visibility);
    return () => {
      unsubscribe();
      window.removeEventListener('pointermove', move);
      document.removeEventListener('visibilitychange', visibility);
      drop();
    };
  }, [stage, live]);
  return (
    <div ref={host} className="menu-reef" aria-hidden="true">
      <div className="loading-reef">
        <div className="loading-reef-small" />
        <picture>
          <source media="(min-aspect-ratio: 1/1)" srcSet={LOADING_REEF_WIDE} />
          <img
            className="loading-reef-sharp"
            data-ready="true"
            src={LOADING_REEF_UPRIGHT}
            alt=""
            decoding="sync"
          />
        </picture>
      </div>
    </div>
  );
}
