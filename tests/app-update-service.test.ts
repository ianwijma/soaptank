import { afterEach, expect, test } from 'bun:test';
import { AppUpdate } from '../src/game/services/service-worker';

// The browser side of the updates, with stand-ins for the page and its workers.

const OWN = '2026-12-24T10:00:00.000Z';
const NEWER = '2026-12-24T12:00:00.000Z';

const globals = ['navigator', 'window', 'document'] as const;
const before = globals.map((name) => Object.getOwnPropertyDescriptor(globalThis, name));
const env = { mode: process.env.NODE_ENV, build: process.env.NEXT_PUBLIC_BUILD_TIME };
afterEach(() => {
  globals.forEach((name, i) => {
    if (before[i]) Object.defineProperty(globalThis, name, before[i]);
    else delete (globalThis as Record<string, unknown>)[name];
  });
  (process.env as Record<string, string | undefined>).NODE_ENV = env.mode;
  if (env.build === undefined) delete process.env.NEXT_PUBLIC_BUILD_TIME;
  else process.env.NEXT_PUBLIC_BUILD_TIME = env.build;
});

const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/** The window outlives a reload; so does its name. */
interface Tab {
  name: string;
  reloads: number;
}

/** A page of the build `OWN` in `tab`, with a worker of `build` in charge when its code starts. */
async function openPage(tab: Tab, build: string | undefined, version = 'v2') {
  (process.env as Record<string, string | undefined>).NODE_ENV = 'production';
  process.env.NEXT_PUBLIC_BUILD_TIME = OWN;
  const container = new EventTarget() as EventTarget & Record<string, unknown>;
  const worker = {
    postMessage(message: unknown) {
      if (message !== 'version') return;
      const event = new Event('message');
      // (A worker of before the build was in its answer gives only the version.)
      Object.assign(event, { data: build === undefined ? { version } : { version, build } });
      Object.defineProperty(event, 'source', { value: worker });
      queueMicrotask(() => container.dispatchEvent(event));
    },
  };
  container.controller = worker;
  const registration = Object.assign(new EventTarget(), {
    active: worker,
    waiting: null,
    installing: null,
    update: async () => {},
  });
  container.register = async () => registration;
  const window = {
    get name() {
      return tab.name;
    },
    set name(name: string) {
      tab.name = name;
    },
    setInterval: () => 0,
    clearInterval: () => {},
    location: { reload: () => void tab.reloads++ },
  };
  const set = (name: string, value: unknown) =>
    Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
  set('navigator', { serviceWorker: container });
  set('window', window);
  set('document', Object.assign(new EventTarget(), { visibilityState: 'visible' }));
  const update = new AppUpdate();
  const stop = update.start();
  await settle();
  return { update, stop };
}

test('a worker that took over before the page listened is noticed by its build', async () => {
  const tab = { name: '', reloads: 0 };
  const { update, stop } = await openPage(tab, NEWER);
  expect([update.ready, update.version]).toEqual([true, 'v2']);
  update.apply();
  expect(tab.reloads).toBe(1);
  stop();
});

test('a worker of the same build, or one that does not say its build, is no update', async () => {
  for (const build of [OWN, undefined, '']) {
    const { update, stop } = await openPage({ name: '', reloads: 0 }, build);
    expect(update.ready).toBe(false);
    stop();
  }
});

test('a page that still differs after its reload is not loaded again for that version', async () => {
  // No storage anywhere: the window's name is all that is left of the page before.
  const tab = { name: '', reloads: 0 };
  for (let load = 0; load < 4; load++) {
    const { update, stop } = await openPage(tab, NEWER);
    if (update.ready) update.apply();
    stop();
  }
  expect(tab.reloads).toBe(1);
  // Another version is another reason.
  const { update, stop } = await openPage(tab, NEWER, 'v3');
  expect(update.ready).toBe(true);
  stop();
});
