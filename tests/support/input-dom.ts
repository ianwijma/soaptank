// A small fake host, window and document for the input tests. It records the listeners the
// input code adds and lets a test dispatch the events it reads, without a browser.
type Listener = (event: never) => void;
export class FakeTarget {
  listeners = new Map<string, Set<Listener>>();
  addEventListener(type: string, listener: Listener, options?: { signal?: AbortSignal }) {
    const set = this.listeners.get(type) ?? new Set();
    set.add(listener);
    this.listeners.set(type, set);
    options?.signal?.addEventListener('abort', () => set.delete(listener));
  }
  /** Calls every listener; returns whether one of them called preventDefault. */
  emit(type: string, fields: object = {}) {
    let prevented = (fields as { defaultPrevented?: boolean }).defaultPrevented ?? false;
    const event = {
      preventDefault: () => (prevented = true),
      get defaultPrevented() {
        return prevented;
      },
      ...fields,
    };
    for (const listener of this.listeners.get(type) ?? []) listener(event as never);
    return prevented;
  }
  count(type: string) {
    return this.listeners.get(type)?.size ?? 0;
  }
}
export class FakeHost extends FakeTarget {
  focused: unknown[] = [];
  captured: number[] = [];
  /** The stage is drawn at twice its 550x450 size, offset by (100, 50). */
  rect = { left: 100, top: 50, width: 1100, height: 900 };
  closest = () => null;
  querySelector = () => null;
  contains = (node: unknown) => node === this;
  focus = (options: unknown) => void this.focused.push(options);
  setPointerCapture = (id: number) => void this.captured.push(id);
  getBoundingClientRect = () => this.rect;
}
export type FakeDocument = FakeTarget & { activeElement: unknown; hidden: boolean };

const names = ['window', 'document'] as const;
/** Installs the fake window and document as globals. Call `restore` when the test ends. */
export function installInputDom() {
  const saved = names.map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)]);
  const host = new FakeHost();
  const win = new FakeTarget();
  const body = {};
  const doc: FakeDocument = Object.assign(new FakeTarget(), {
    body,
    activeElement: body as unknown,
    hidden: false,
  });
  Object.defineProperty(globalThis, 'window', { configurable: true, value: win });
  Object.defineProperty(globalThis, 'document', { configurable: true, value: doc });
  const plain = { closest: () => null };
  return {
    host,
    win,
    doc,
    hostElement: host as unknown as HTMLElement,
    keydown: (code: string, fields: object = {}) =>
      win.emit('keydown', { code, repeat: false, target: plain, ...fields }),
    keyup: (code: string) => win.emit('keyup', { code }),
    blur: () => win.emit('blur'),
    visibility: (hidden: boolean) => {
      doc.hidden = hidden;
      doc.emit('visibilitychange');
    },
    pointermove: (clientX: number, clientY: number) =>
      host.emit('pointermove', { clientX, clientY }),
    pointerdown: (fields: object = {}) =>
      host.emit('pointerdown', { button: 0, target: plain, pointerId: 1, ...fields }),
    pointerup: (fields: object = {}) => host.emit('pointerup', fields),
    pointercancel: () => host.emit('pointercancel'),
    restore() {
      for (const [name, descriptor] of saved) {
        if (descriptor)
          Object.defineProperty(globalThis, name as string, descriptor as PropertyDescriptor);
        else Reflect.deleteProperty(globalThis, name as string);
      }
    },
  };
}
