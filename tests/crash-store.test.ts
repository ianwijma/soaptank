import { describe, expect, test } from 'bun:test';
import { CRASH_GROUP_MAX_BYTES } from '../src/game/core/crash-report';
import { createCrashStore, runSaving, type CrashShell } from '../src/game/services/crash';
import {
  installGameLog,
  logLine,
  logLines,
  resetGameLogForTests,
} from '../src/game/services/game-log';
import { createRunSaves, RunKeeper } from '../src/game/services/run-saves';
import { StageRuntime } from '../src/game/services/stage-runtime';
import { emptyInput, World } from '../src/game/simulation/world';

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

function fixture() {
  const world = new World([], [], 17);
  const writes: unknown[] = [];
  const saves = createRunSaves({
    write: async (_, save) => (writes.push(save), true),
    read: async () => ({ status: 'none' }),
    expire: async () => false,
    remove: async () => true,
  });
  const keeper = new RunKeeper(world, 0, 'profile', saves);
  const state = { stepRunning: false, resumed: 0, frozen: 0 };
  const shell: CrashShell = {
    stepRunning: () => state.stepRunning,
    ...runSaving(() => keeper),
    facts: () => ({ details: { build: { version: '2.0.0' } }, randomState: 5 }),
    files: async () => ({ files: {}, leftOut: [] }),
  };
  const store = createCrashStore(
    () => 1000,
    () => true,
  );
  store.shell(shell);
  store.viewport({
    freeze: () => void state.frozen++,
    repairLog: () => ({ tries: [], lost: [], restored: [], losses: 2 }),
    chip: () => 'Chip',
  });
  const resume = () => void state.resumed++;
  return { world, keeper, writes, state, store, resume };
}

describe('the crash pop-up', () => {
  test('saves at once, says so once the store took it, and lets go only at Continue', async () => {
    const f = fixture();
    f.store.report({ kind: 'repair', goOn: f.resume });
    expect(f.store.get()).toMatchObject({ kind: 'repair', save: 'none', recovered: false });
    expect(f.store.get()!.details).toMatchObject({
      graphics: { renderer: 'Chip', contextLostCount: 2 },
      crash: { kind: 'repair', randomState: 5 },
    });
    await settle();
    expect(f.store.get()!.save).toBe('saved');
    expect(f.writes).toHaveLength(1);
    expect(f.state.frozen).toBe(1);
    // Not while it is still broken.
    f.store.continue();
    expect(f.state.resumed).toBe(0);
    const { details, files } = f.store.get()!;
    f.store.healthy();
    expect(f.store.get()!.recovered).toBe(true);
    // Broken again while "works again" showed: no Continue into it.
    f.store.broke();
    expect(f.store.get()!.recovered).toBe(false);
    f.store.continue();
    expect(f.state.resumed).toBe(0);
    f.store.healthy();
    expect(f.store.get()!.details).toBe(details);
    expect(f.store.get()!.files).toBe(files);
    f.store.continue();
    expect([f.store.get(), f.state.resumed]).toEqual([null, 1]);
    // A new crash counts from here.
    f.store.report({ kind: 'repair', goOn: f.resume });
    expect(f.store.get()!.id).toBe(2);
    f.store.gone();
    expect([f.store.get(), f.state.resumed]).toEqual([null, 2]);
  });

  test('a later fault adds to the log only; without a loop there is no repair to wait for', () => {
    const f = fixture();
    f.store.report({ kind: 'repair', goOn: f.resume });
    const details = f.store.get()!.details;
    f.store.report({ kind: 'repair' });
    f.store.report({ kind: 'loop', error: new Error('again') });
    expect(f.store.get()).toMatchObject({ id: 1, kind: 'loop' });
    expect(f.store.get()!.details).toBe(details);
    f.store.healthy();
    f.store.gone();
    expect(f.store.get()).toMatchObject({ kind: 'loop', recovered: false });
    expect(logLines().join('\n')).toContain('crash: loop');
  });

  test('a rule step that threw: nothing is saved, not on leaving either', async () => {
    const f = fixture();
    f.keeper.holdSave();
    await settle();
    f.world.step(emptyInput());
    const stage = new StageRuntime();
    expect(() =>
      stage.rule(() => {
        throw new Error('half a step');
      }),
    ).toThrow();
    expect(stage.inRule).toBe(true);
    f.state.stepRunning = stage.inRule;
    f.store.report({ kind: 'loop', error: new Error('half a step') });
    expect(f.store.get()!.save).toBe('earlier');
    f.keeper.tabExit();
    f.keeper.holdSave();
    await settle();
    expect(f.writes).toHaveLength(1);
    const after = new StageRuntime();
    after.rule(() => {});
    expect(after.inRule).toBe(false);
  });

  test('a component stack that comes later still leaves the group within its limit', () => {
    resetGameLogForTests();
    for (let n = 0; n < 50; n++) logLine(`${n} ${'l'.repeat(200)}`, n);
    const store = createCrashStore(
      () => 0,
      () => true,
    );
    const error = new Error('down');
    error.stack = 's'.repeat(4000);
    store.report({ kind: 'page', error });
    const { details } = store.get()!;
    store.componentStack('c'.repeat(9000));
    expect(store.get()!.details).toBe(details);
    expect(new TextEncoder().encode(JSON.stringify(details.crash)).length).toBeLessThanOrEqual(
      CRASH_GROUP_MAX_BYTES,
    );
    expect(details.crash!.componentStack!.length).toBeGreaterThan(200);
    resetGameLogForTests();
  });

  test('opens also when a part of the report cannot be made', () => {
    const store = createCrashStore(
      () => 0,
      () => true,
    );
    store.shell({
      stepRunning: () => false,
      saveRun: () => () => 'none',
      disableSaving: () => () => 'none',
      facts: () => {
        throw new Error('no facts');
      },
      files: () => {
        throw new Error('no files');
      },
    });
    store.report({ kind: 'page', error: new Error('down') });
    store.componentStack('in Shell');
    expect(store.get()!.details.crash).toMatchObject({
      name: 'Error',
      message: 'down',
      componentStack: 'in Shell',
    });
  });
});

describe('the log of what happened', () => {
  test('keeps 50 lines in memory and notes warnings, hide and show', () => {
    resetGameLogForTests();
    let listener = () => {};
    const page = {
      visibilityState: 'hidden' as DocumentVisibilityState,
      addEventListener: (_: string, run: unknown) => void (listener = run as () => void),
    };
    const said: unknown[] = [];
    const sink = { warn: (...values: unknown[]) => void said.push(values) };
    installGameLog(page as never, sink);
    installGameLog(page as never, sink);
    for (let n = 0; n < 60; n++) logLine(`line ${n}`, n * 1000);
    listener();
    sink.warn('odd', 'thing');
    const lines = logLines();
    expect(lines).toHaveLength(50);
    expect(lines.at(-2)).toContain('page hidden');
    expect(lines.at(-1)).toContain('warning: odd thing');
    expect(said).toHaveLength(1);
    resetGameLogForTests();
  });
});
