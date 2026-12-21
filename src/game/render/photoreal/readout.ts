// The photoreal test's readout (docs/photoreal-test-spec.md, section 7): a small DOM box over the
// canvas, at the left edge half way down, outside the HUD. It is for the person testing, so it is
// hidden from assistive technology and only its fps line (a tap folds the rest away) and its depth
// buttons take the pointer.

import { PHOTOREAL_DEPTHS, type PhotorealDepth } from '../../core/photoreal-switch';

/** Frame times of the last few seconds: the fps over one second and the worst frame over five. */
export class FrameStats {
  private frames: { at: number; ms: number }[] = [];

  push(now: number, ms: number) {
    this.frames.push({ at: now, ms });
    const keep = now - 5000;
    let drop = 0;
    while (drop < this.frames.length && this.frames[drop].at < keep) drop++;
    if (drop > 0) this.frames.splice(0, drop);
  }

  /** The frames in the last second. */
  fps(now: number): number {
    let count = 0;
    for (let i = this.frames.length - 1; i >= 0 && this.frames[i].at > now - 1000; i--) count++;
    return count;
  }

  /** The longest frame time in the last five seconds, in milliseconds. */
  worst(now: number): number {
    let worst = 0;
    for (const { at, ms } of this.frames) if (at > now - 5000 && ms > worst) worst = ms;
    return worst;
  }
}

export interface ReadoutValues {
  fps: number;
  worstMs: number;
  drawCalls: number;
  bubbles: number;
  route: 'A' | 'B';
  /** Why route A was taken (shown after it); route B needs no reason. */
  reason?: string;
  depth: number;
  /** The estimated graphics memory in MB (reef, film, atlas, guns), when known. */
  memoryMb?: number;
  /** How the guns are drawn (`live`, `sprite`, `ring`) and the triangles they drew last frame. */
  guns?: { mode: string; triangles: number; instances?: number; warmMs?: number };
}

export function readoutText(v: ReadoutValues): string {
  return [
    `fps ${v.fps}`,
    `worst ${v.worstMs.toFixed(1)} ms`,
    `draws ${v.drawCalls.toFixed(1)}`,
    `bubbles ${v.bubbles}`,
    `route ${v.route}${v.route === 'A' && v.reason ? ` (${v.reason})` : ''}`,
    `depth ${v.depth}`,
    ...(v.memoryMb === undefined ? [] : [`gfx ~${v.memoryMb.toFixed(1)} MB`]),
    ...(v.guns
      ? [
          `guns ${v.guns.mode} ${v.guns.triangles} tri` +
            (v.guns.instances === undefined ? '' : ` ${v.guns.instances} inst`),
          ...(v.guns.warmMs ? [`gun upload ${v.guns.warmMs.toFixed(1)} ms worst`] : []),
        ]
      : []),
  ].join('\n');
}

/** The parts of the estimated graphics memory, in bytes. */
export interface MemoryParts {
  reef: number;
  film: number;
  atlas: number;
  guns: number;
}

/** The estimate in MB: the sum of the parts. It is a count of what was made, not a GPU reading. */
export function memoryMegabytes(parts: MemoryParts): number {
  return (parts.reef + parts.film + parts.atlas + parts.guns) / (1024 * 1024);
}

export class Readout {
  readonly root = document.createElement('div');
  private readonly head = document.createElement('button');
  private readonly body = document.createElement('div');
  private readonly text = document.createElement('pre');
  private readonly buttons = new Map<PhotorealDepth, HTMLButtonElement>();
  private collapsed = false;

  constructor(
    host: HTMLElement,
    private readonly onDepth: (depth: PhotorealDepth) => void,
  ) {
    const { root, text, head, body } = this;
    root.setAttribute('aria-hidden', 'true');
    root.dataset.photorealReadout = '';
    // At the left edge, half way down: the HUD keeps the corners (the compact map top left, the
    // weapons top right, the bars and pause button at the bottom) and the touch sticks are drawn
    // where a thumb lands. It is hidden while the large map is open (`hide`).
    Object.assign(root.style, {
      position: 'absolute',
      left: 'calc(var(--view-left, 0px) * -1 + env(safe-area-inset-left, 0px) + 4px)',
      top: 'calc(var(--view-top, 0px) * -1 + var(--view-height, 100%) / 2)',
      transform: 'translateY(-50%)',
      zIndex: '3',
      pointerEvents: 'none',
      padding: '4px 6px',
      borderRadius: '4px',
      background: 'rgba(8, 23, 30, 0.72)',
      color: '#e1f5f7',
      font: '11px/1.3 ui-monospace, Menlo, Consolas, monospace',
      userSelect: 'none',
    });
    Object.assign(text.style, { margin: '0 0 4px', font: 'inherit', whiteSpace: 'pre' });
    // The fps line is the one control that folds the rest away: a tap on it.
    head.type = 'button';
    head.dataset.photorealToggle = '';
    Object.assign(head.style, {
      pointerEvents: 'auto',
      display: 'block',
      width: '100%',
      minHeight: '30px',
      padding: '0 2px',
      margin: '0 0 2px',
      font: 'inherit',
      textAlign: 'left',
      color: 'inherit',
      background: 'transparent',
      border: '0',
      cursor: 'pointer',
    });
    for (const type of ['pointerdown', 'mousedown', 'touchstart', 'pointerup', 'touchend'])
      head.addEventListener(type, (event) => event.stopPropagation());
    head.addEventListener('click', (event) => {
      event.stopPropagation();
      this.collapsed = !this.collapsed;
      body.style.display = this.collapsed ? 'none' : 'block';
    });
    body.append(text);
    root.append(head, body);
    const row = document.createElement('div');
    row.style.display = 'flex';
    row.style.gap = '4px';
    for (const depth of PHOTOREAL_DEPTHS) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = String(depth);
      button.dataset.depth = String(depth);
      Object.assign(button.style, {
        pointerEvents: 'auto',
        font: 'inherit',
        minWidth: '30px',
        minHeight: '30px',
        border: '1px solid #b5e8f588',
        borderRadius: '4px',
        background: 'rgba(181, 232, 245, 0.18)',
        color: 'inherit',
        cursor: 'pointer',
      });
      // The run underneath listens on the host: a press on a button is not a shot or a stick.
      for (const type of ['pointerdown', 'mousedown', 'touchstart', 'pointerup', 'touchend'])
        button.addEventListener(type, (event) => event.stopPropagation());
      button.addEventListener('click', (event) => {
        event.stopPropagation();
        this.onDepth(depth);
      });
      this.buttons.set(depth, button);
      row.append(button);
    }
    body.append(row);
    host.append(root);
  }

  /** Out of the way while something of the HUD needs the place (the large map). */
  hide(hidden: boolean) {
    this.large = hidden;
    this.paint();
  }

  /** Held out of sight until the game's first photoreal frame (`hold(false)` shows it). */
  hold(held: boolean) {
    this.held = held;
    this.paint();
  }

  private large = false;
  private held = false;

  private paint() {
    this.root.style.visibility = this.large || this.held ? 'hidden' : 'visible';
  }

  show(values: ReadoutValues) {
    const [first, ...rest] = readoutText(values).split('\n');
    this.head.textContent = first;
    this.text.textContent = rest.join('\n');
    for (const [depth, button] of this.buttons)
      button.style.background =
        depth === values.depth ? 'rgba(181, 232, 245, 0.5)' : 'rgba(181, 232, 245, 0.18)';
  }

  destroy() {
    this.root.remove();
  }
}
