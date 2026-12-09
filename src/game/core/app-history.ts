// The one owner of the app frame's history (docs/architecture.md, "App frame and addresses").
// Every history write and every traversal goes through `advance`: a pure step from the current
// state and one event to the next state and at most one command. The shell only feeds events and
// runs commands; it keeps no history flags of its own. No browser here.
//
// At any moment exactly one of these is in progress (`phase`):
//   idle      nothing; an in-app area change is turned into a pushed address
//   handling  a Back/Forward is being answered (the editor's exit request)
//   settling  waiting for the screen to settle: an area change that a traversal caused has not
//             been committed yet, or the moving menu keeps the next traversal waiting
//
// The frame never moves the browser through its history, and it rewrites an entry only once: an
// entry it did not write (the page's first, an older one) that names another tank than the one the
// frame shows, in the area the frame shows, is rewritten to the frame's own address. (A push would
// leave Back stopping on that entry, and the frame would push again at every stop.) It does
// not know where in the history the browser stands. When a Back/Forward lands on an address whose
// area the frame is not going to show (the editor was asked to exit and has not confirmed yet,
// the editor is inert, the traversal is refused), the address of the area it shows is pushed:
// the address bar reads right at once, and the entries that were ahead are dropped, as after any
// ordinary navigation. Confirming the editor's dialog is an ordinary area change in the app. An
// editor with no dialog (the new editor) answers by leaving at once: that is the traversal's own
// area change, and nothing is pushed.
//
// Only the browser's latest position matters. A traversal that arrives while the sequencer is
// busy replaces the one waiting (the browser already stands on it; the earlier ones are history),
// and it is judged from the area the frame shows when the sequencer is free again.

import {
  addressOf,
  popAction,
  type FrameAddress,
  type FrameScreen,
  type PopAction,
} from './app-frame';

/** What the shell shows right now, as far as traversals care. */
export interface FrameView {
  screen: FrameScreen;
  /** The screen the editor was opened from (null when no editor is open). */
  returnTo: FrameScreen | null;
  /** The run shown was started from the editor (quick play): Back to the editor's address leaves it. */
  editorRun?: boolean;
  /** A settings or run-sources dialog is open on the menu. */
  dialogOpen: boolean;
  /** The menu's own motion is still running. */
  busy: boolean;
  /**
   * The library tank the editor or the arena shows, which its address names (`?tank=local:<id>`);
   * absent or null when the screen shows no such tank (a new tank, the last-used one, any other
   * screen). In the workshop it is the tail of the address, the place in the area (`null`: the list
   * with no filters), and the sequencer treats it the same way: carried beside the address.
   */
  tank?: string | null;
  /**
   * The tank shown took the place of the one the entry names because of a Save in the editor: the
   * same editing place, so its address is rewritten, not pushed (Back leaves the editor at once
   * and does not stop on the tank the save started from). The same for the arena's opponent
   * changing by "Spawn enemy": what the address names changes, with no new place to come back to.
   */
  moved?: boolean;
}

type AppliedAction = 'open-menu' | 'open-library' | 'open-editor' | 'open-arena' | 'open-workshop';
type AskedAction = 'request-exit';

/** A traversal's landing place: the address, and the tank it names (absent: none). */
interface Pending {
  address: FrameAddress | null;
  tank?: string;
}

export interface FrameHistory {
  phase: 'idle' | 'handling' | 'settling';
  /** False until the start screen is done: before Play nothing is queued or applied. */
  started: boolean;
  /** The address the browser is on, as of the latest popstate or push (null: not a frame path). */
  browser: FrameAddress | null;
  /** The tank the browser's address names (`?tank=local:<id>`), null when it names none. */
  browserTank: string | null;
  /**
   * The entry the browser is on is the frame's own place: it wrote it (a push or a rewrite) or
   * has found it to show what the frame shows. False for a link or a traversal not answered yet.
   */
  written: boolean;
  /** The address of the area the frame shows. */
  frame: FrameAddress;
  /** The tank the frame shows, as far as its address names it. */
  frameTank: string | null;
  /** The address of the latest traversal that arrived while another step was in progress. */
  pending: Pending | null;
  /** The traversal being answered (phase `handling`). */
  current: (Pending & { action: AskedAction }) | null;
  /** `settling` only: a screen change was applied and its commit is awaited. */
  applied: boolean;
}

export type FrameEvent =
  /** The header link before Play: only the address moves. */
  | { type: 'navigate'; address: FrameAddress }
  /** Play was pressed: show the area the address names now. */
  | { type: 'start' }
  /** React committed a screen: the frame now shows `view.screen`. */
  | { type: 'screen' }
  /** The browser moved to another entry (`address` null: a path the frame has no area for). */
  | { type: 'pop'; address: FrameAddress | null; tank?: string | null }
  /** Time passed (a push, a stage step): see whether a waiting traversal can go on. */
  | { type: 'settled' }
  /**
   * The shell ran `ask-exit`: the editor has answered, whatever it said.
   * `left`: the editor to exit has already left, with no dialog to ask first (the new editor); the
   * screen it returned to is not committed yet.
   */
  | { type: 'answered'; left?: boolean };

/**
 * `tank` is the library tank an address names: written after the path in a push, and the tank to
 * open in an apply of the editor or the arena. Absent when there is none.
 */
export type FrameCommand =
  | { type: 'push'; address: FrameAddress; tank?: string }
  /** The same address and tank as a push, written over the entry the browser is on. */
  | { type: 'replace'; address: FrameAddress; tank?: string }
  | { type: 'apply'; action: AppliedAction; tank?: string }
  | { type: 'ask-exit' };

export interface FrameStep {
  state: FrameHistory;
  command: FrameCommand | null;
}

/** The state of a page that has just loaded on `address`, naming `tank` (`?tank=local:<id>`). */
export function createHistory(
  address: FrameAddress | null,
  tank: string | null = null,
): FrameHistory {
  return {
    phase: 'idle',
    started: false,
    browser: address,
    browserTank: tank,
    written: false,
    frame: '/',
    frameTank: null,
    pending: null,
    current: null,
    applied: false,
  };
}

/** A menu that is still moving keeps its buttons from acting; a traversal waits for it too. */
function ready(view: FrameView): boolean {
  return !(view.screen === 'menu' && !view.dialogOpen && view.busy);
}

/** What Back/Forward does to this view: a dialog on the menu keeps the menu's buttons from acting. */
export function resolveTraversal(
  view: FrameView,
  address: FrameAddress | null,
  tank: string | null = null,
): PopAction {
  const action = popAction(view.screen, view.returnTo, address, view.editorRun);
  // Inside the workshop a traversal moves between places of the one area (the list, a tank, a
  // publisher): the tail of the address says which, so the same area with another tail is a
  // change of place, not "nothing to do". (For the editor and the arena the same area with another
  // tank changes nothing and only rewrites the entry.)
  if (action === 'none' && view.screen === 'workshop' && address === '/workshop')
    return (view.tank ?? null) === tank ? 'none' : 'open-workshop';
  return action !== 'none' && view.screen === 'menu' && view.dialogOpen ? 'refuse' : action;
}

function step(state: FrameHistory, command: FrameCommand | null = null): FrameStep {
  return { state, command };
}

/** A new entry for `address` (naming `tank`, if any): the only place a push is decided. */
function push(state: FrameHistory, address: FrameAddress, tank: string | null = null): FrameStep {
  return step(
    {
      ...state,
      phase: state.pending ? 'settling' : 'idle',
      applied: false,
      current: null,
      browser: address,
      browserTank: tank,
      written: true,
    },
    { type: 'push', address, tank: tank ?? undefined },
  );
}

/** The entry the browser is on gets the address of what is shown: no new entry. */
function rewrite(state: FrameHistory, address: FrameAddress, tank: string | null): FrameStep {
  return step(
    {
      ...state,
      phase: state.pending ? 'settling' : 'idle',
      applied: false,
      current: null,
      browser: address,
      browserTank: tank,
      written: true,
    },
    { type: 'replace', address, tank: tank ?? undefined },
  );
}

/**
 * Idle with nothing pending: an area, or a tank, the address does not show yet gets its address
 * pushed. A tank the frame could not open (it is not in the library) is never in the address the
 * frame writes, so a link to a missing tank is rewritten to the address of what is shown (and not
 * pushed on top: Back would stop on the link, and the frame would push again). The same holds for
 * any entry the frame did not write, in the area it shows. An entry the frame wrote that the
 * shown tank has left (another tank was opened in the area) is a new place: it is pushed, unless
 * the tank only moved by a Save (`moved`): the same editing place, so the entry is rewritten.
 */
function settleIdle(state: FrameHistory, moved = false): FrameStep {
  const idle = { ...state, phase: 'idle' as const, applied: false };
  // The entry shows what the frame shows: from now on it is the frame's own place.
  if (idle.frame === idle.browser && idle.frameTank === idle.browserTank)
    return step({ ...idle, written: true });
  return (!idle.written || moved) && idle.frame === idle.browser
    ? rewrite(idle, idle.frame, idle.frameTank)
    : push(idle, idle.frame, idle.frameTank);
}

/** Handle the waiting traversal, judged from the area the frame shows now. */
function drain(state: FrameHistory, view: FrameView): FrameStep {
  const next = state.pending;
  if (!next) return settleIdle(state);
  if (!ready(view)) return step({ ...state, phase: 'settling', applied: false });
  const s = { ...state, pending: null };
  const action = resolveTraversal(view, next.address, next.tank ?? null);
  if (action === 'none') return settleIdle(s);
  if (action === 'request-exit')
    return step(
      { ...s, phase: 'handling', current: { address: next.address, action } },
      { type: 'ask-exit' },
    );
  // Refused: the area the frame shows gets its address back.
  if (action === 'refuse') return push(s, addressOf(view.screen), view.tank ?? null);
  return step(
    { ...s, phase: 'settling', applied: true },
    {
      type: 'apply',
      action,
      tank:
        action === 'open-editor' || action === 'open-arena' || action === 'open-workshop'
          ? next.tank
          : undefined,
    },
  );
}

function answered(state: FrameHistory, view: FrameView, left: boolean): FrameStep {
  if (state.phase !== 'handling' || !state.current) return step(state);
  const done = { ...state, current: null };
  // The editor had no dialog to ask first and left at once (the new editor): the screen it goes
  // to is committed next, and the browser already stands on that place, as for any traversal's
  // area change. Nothing is pushed: the shown view is still the editor's, and its address on top
  // would be an entry of the editor that Back returns to (and would cut off what Forward goes to).
  // A traversal that overtook this one waits for the commit.
  if (left) return step({ ...done, phase: 'settling', applied: true });
  // A later traversal overtook the one that was answered: the browser stands there now, and
  // that one is handled from the area the frame shows.
  if (done.pending) return drain({ ...done, phase: 'idle' }, view);
  // The frame stays in the area it shows (the editor with its dialog open, or inert behind its
  // guide or dialog): its address goes back on top.
  return push(done, addressOf(view.screen), view.tank ?? null);
}

function pop(
  state: FrameHistory,
  address: FrameAddress | null,
  tank: string | null,
  view: FrameView,
): FrameStep {
  const base = { ...state, browser: address, browserTank: tank, written: false };
  // Before Play there is no queue: the address moves and nothing else.
  if (!state.started) return step(base);
  // The latest position wins: a traversal still waiting is history now.
  const queued = { ...base, pending: { address, tank: tank ?? undefined } };
  const waiting = state.phase === 'settling' && !state.applied;
  return state.phase === 'idle' || waiting ? drain(queued, view) : step(queued);
}

/** The next state and at most one command for `event`. `view` is what the shell shows right now. */
export function advance(state: FrameHistory, event: FrameEvent, view: FrameView): FrameStep {
  switch (event.type) {
    case 'navigate':
      return state.started || state.browser === event.address
        ? step(state)
        : push(state, event.address, null);
    case 'start': {
      if (state.started) return step(state);
      // The menu's address, or a path with no area, shows the menu.
      const area = popAction('menu', null, state.browser);
      const action: AppliedAction =
        area === 'open-editor' ||
        area === 'open-library' ||
        area === 'open-arena' ||
        area === 'open-workshop'
          ? area
          : 'open-menu';
      return step(
        { ...state, started: true, phase: 'settling', applied: true },
        {
          type: 'apply',
          action,
          tank: action === 'open-menu' ? undefined : (state.browserTank ?? undefined),
        },
      );
    }
    case 'screen': {
      if (!state.started) return step(state);
      const shown = { ...state, frame: addressOf(view.screen), frameTank: view.tank ?? null };
      // The commit of a traversal's area change: the browser already moved, nothing is pushed.
      if (shown.phase === 'settling' && shown.applied)
        return drain({ ...shown, phase: 'idle', applied: false }, view);
      if (shown.phase === 'idle') return settleIdle(shown, view.moved === true);
      return step(shown); // another step is in flight; it settles the address when it ends
    }
    case 'pop':
      return pop(state, event.address, event.tank ?? null, view);
    case 'settled':
      return state.phase === 'settling' && !state.applied ? drain(state, view) : step(state);
    case 'answered':
      return answered(state, view, event.left === true);
  }
}
