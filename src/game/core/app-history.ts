// The one owner of the app frame's history (docs/architecture.md, "App frame and addresses").
// Every history write and every traversal goes through `advance`: a pure step from the current
// state and one event to the next state and at most one command. The shell only feeds events and
// runs commands; it keeps no history flags of its own. No browser here.
//
// At any moment exactly one of these is in progress (`phase`):
//   idle      nothing; an in-app area change is turned into a pushed address
//   handling  a Back/Forward is being answered (the editor's exit request, the picker's back)
//   settling  waiting for the screen to settle: an area change that a traversal caused has not
//             been committed yet, or the moving menu keeps the next traversal waiting
//   undoing   a `history.go` of our own is in flight; its popstate is matched by entry index
//
// Entries carry the frame's running index. An entry the frame never wrote (the page's first
// entry, one the user made by adding `#a`) is stamped when a popstate reaches it; a stamp is
// negative: "position unknown", so no travel distance is ever computed from it.

import {
  addressOf,
  popAction,
  undoDelta,
  type FrameAddress,
  type FrameScreen,
  type PopAction,
} from './app-frame';

/** What the shell shows right now, as far as traversals care. */
export interface FrameView {
  screen: FrameScreen;
  /** The screen the editor was opened from (null when no editor is open). */
  returnTo: FrameScreen | null;
  /** A settings or run-sources dialog is open on the menu. */
  dialogOpen: boolean;
  /** The menu's own motion is still running. */
  busy: boolean;
}

/** A Back or Forward that reached an entry. `index` is never null here: unknown ones are stamped. */
export interface Traversal {
  address: FrameAddress | null;
  index: number;
}

type AppliedAction = 'open-menu' | 'open-library' | 'open-editor';
type AskedAction = 'request-exit' | 'close-picker';

export interface FrameHistory {
  phase: 'idle' | 'handling' | 'settling' | 'undoing';
  /** False until the start screen is done: before Play nothing is queued or applied. */
  started: boolean;
  /** Index of the entry whose address the frame shows. */
  shown: number;
  /** Index of the newest entry the frame wrote. */
  top: number;
  /** The lowest stamp handed out to an entry the frame did not write (stamps count down). */
  low: number;
  /** The address the browser is on, as of the latest popstate or push. */
  browser: FrameAddress | null;
  /** The address of the area the frame shows. */
  frame: FrameAddress;
  /** Traversals that arrived while another was being handled, in arrival order. */
  queue: Traversal[];
  /** The traversal being answered (phase `handling`). */
  current: (Traversal & { action: AskedAction }) | null;
  /** `settling` only: a screen change was applied and its commit is awaited. */
  applied: boolean;
  /** `undoing` only: the entry our own `history.go` lands on. */
  expect: number | null;
  /** The editor's dialog is open on behalf of the Back that reached this entry. */
  exit: Traversal | null;
}

export type FrameEvent =
  /** The header link before Play: only the address moves. */
  | { type: 'navigate'; address: FrameAddress }
  /** Play was pressed: show the area the address names now. */
  | { type: 'start' }
  /** React committed a screen: the frame now shows `view.screen`. */
  | { type: 'screen' }
  /** The browser moved to another entry (`index` null: an entry the frame never wrote). */
  | { type: 'pop'; address: FrameAddress | null; index: number | null }
  /** Time passed (a push, a stage step): see whether a waiting traversal can go on. */
  | { type: 'settled' }
  /** The shell answered `ask-exit` (did the editor take the request?) or `close-picker`. */
  | { type: 'answered'; accepted: boolean }
  /** The editor's dialog was cancelled. */
  | { type: 'declined' };

export type FrameCommand =
  | { type: 'push'; address: FrameAddress; index: number }
  | { type: 'go'; delta: number }
  | { type: 'apply'; action: AppliedAction }
  | { type: 'ask-exit' }
  | { type: 'close-picker' };

export interface FrameStep {
  state: FrameHistory;
  command: FrameCommand | null;
  /** Stamp the entry the popstate is about with this index (state only, the address stays). */
  stamp: number | null;
}

/** The state of a page that has just loaded on `address` at entry `index`. */
export function createHistory(address: FrameAddress | null, index: number): FrameHistory {
  return {
    phase: 'idle',
    started: false,
    shown: index,
    top: index,
    low: 0,
    browser: address,
    frame: '/',
    queue: [],
    current: null,
    applied: false,
    expect: null,
    exit: null,
  };
}

/** A menu that is still moving keeps its buttons from acting; a traversal waits for it too. */
function ready(view: FrameView): boolean {
  return !(view.screen === 'menu' && !view.dialogOpen && view.busy);
}

/** What Back/Forward does to this view: a dialog on the menu keeps the menu's buttons from acting. */
export function resolveTraversal(view: FrameView, address: FrameAddress | null): PopAction {
  const action = popAction(view.screen, view.returnTo, address);
  return action !== 'none' && view.screen === 'menu' && view.dialogOpen ? 'refuse' : action;
}

function step(state: FrameHistory, command: FrameCommand | null = null): FrameStep {
  return { state, command, stamp: null };
}

/** The state once a command is done and nothing else is in flight. */
function calm(state: FrameHistory): FrameHistory {
  return {
    ...state,
    phase: state.queue.length > 0 ? 'settling' : 'idle',
    applied: false,
    expect: null,
    current: null,
  };
}

/** A new entry for `address`: the only place a push is decided. */
function push(state: FrameHistory, address: FrameAddress): FrameStep {
  const index = (state.shown >= 0 ? state.shown : state.top) + 1;
  return step(calm({ ...state, shown: index, top: index, browser: address }), {
    type: 'push',
    address,
    index,
  });
}

/** Idle with nothing queued: an in-app area change the address does not show yet is pushed. */
function settleIdle(state: FrameHistory): FrameStep {
  const idle = { ...state, phase: 'idle' as const, applied: false };
  if (idle.frame === idle.browser) return step(idle);
  // The editor was left after the browser's Back asked first: finish that Back, add nothing.
  if (idle.exit && idle.exit.address === idle.frame) {
    const { exit } = idle;
    return step(
      {
        ...idle,
        phase: 'undoing',
        expect: exit.index,
        shown: exit.index,
        browser: exit.address,
        exit: null,
      },
      { type: 'go', delta: exit.index - idle.shown },
    );
  }
  return push({ ...idle, exit: null }, idle.frame);
}

/** Put the browser back on the entry the frame shows, or push when that distance is unknown. */
function undo(state: FrameHistory, reached: Traversal, view: FrameView): FrameStep {
  if (state.shown < 0 || reached.index < 0) {
    // The direction is unknown (an entry the frame never wrote): the current area's address
    // goes on top instead, so the address reads what the frame shows.
    return push({ ...state, exit: null }, state.frame);
  }
  const delta = undoDelta(state.shown, reached.index);
  if (delta === 0) return drain(state, view);
  return step(
    { ...state, phase: 'undoing', expect: state.shown, current: null },
    { type: 'go', delta },
  );
}

/** Handle the queued traversals one at a time, in arrival order. */
function drain(state: FrameHistory, view: FrameView): FrameStep {
  let s = state;
  while (s.queue.length > 0) {
    if (!ready(view)) return step({ ...s, phase: 'settling', applied: false });
    const [next, ...rest] = s.queue;
    s = { ...s, queue: rest };
    const action = resolveTraversal(view, next.address);
    if (action === 'none') {
      s = { ...s, shown: next.index };
      continue;
    }
    if (action === 'open-menu' || action === 'open-library' || action === 'open-editor')
      return step(
        { ...s, shown: next.index, phase: 'settling', applied: true },
        { type: 'apply', action },
      );
    if (action === 'request-exit' || action === 'close-picker')
      return step(
        { ...s, phase: 'handling', current: { ...next, action } },
        { type: action === 'request-exit' ? 'ask-exit' : 'close-picker' },
      );
    return undo(s, next, view); // refuse
  }
  return settleIdle(s);
}

function pop(
  state: FrameHistory,
  event: { address: FrameAddress | null; index: number | null },
  view: FrameView,
): FrameStep {
  let { index } = event;
  let stamp: number | null = null;
  let low = state.low;
  if (index === null) {
    low -= 1;
    index = low;
    stamp = index;
  }
  const traversal = { address: event.address, index };
  const base = { ...state, low, browser: event.address };
  let result: FrameStep;
  if (!state.started) {
    // Before Play there is no queue: the address moves and nothing else.
    result = step({ ...base, shown: index });
  } else if (state.phase === 'undoing') {
    // Only the landing of our own undo (the entry we expect) is not a request. Any other popstate
    // overtakes it: the undo is over and this traversal is handled like any other.
    const landed = index === state.expect;
    result = drain(
      {
        ...base,
        phase: 'idle',
        expect: null,
        queue: landed ? state.queue : [...state.queue, traversal],
      },
      view,
    );
  } else {
    const queued = { ...base, queue: [...state.queue, traversal] };
    const waiting = state.phase === 'settling' && !state.applied;
    result = state.phase === 'idle' || waiting ? drain(queued, view) : step(queued);
  }
  return { ...result, stamp };
}

function answered(state: FrameHistory, accepted: boolean, view: FrameView): FrameStep {
  const asked = state.current;
  if (state.phase !== 'handling' || !asked) return step(state);
  const known = state.shown >= 0 && asked.index >= 0;
  const exit =
    accepted && asked.action === 'request-exit' && known
      ? { address: asked.address, index: asked.index }
      : state.exit;
  return undo({ ...state, current: null, exit }, asked, view);
}

/** The next state and at most one command for `event`. `view` is what the shell shows right now. */
export function advance(state: FrameHistory, event: FrameEvent, view: FrameView): FrameStep {
  switch (event.type) {
    case 'navigate':
      return state.started || state.browser === event.address
        ? step(state)
        : push(state, event.address);
    case 'start': {
      if (state.started) return step(state);
      const action: AppliedAction =
        state.browser === '/editor'
          ? 'open-editor'
          : state.browser === '/library'
            ? 'open-library'
            : 'open-menu';
      return step(
        { ...state, started: true, phase: 'settling', applied: true },
        { type: 'apply', action },
      );
    }
    case 'screen': {
      if (!state.started) return step(state);
      const shown = { ...state, frame: addressOf(view.screen) };
      // The commit of a traversal's area change: the browser already moved, nothing is pushed.
      if (shown.phase === 'settling' && shown.applied)
        return drain({ ...shown, phase: 'idle', applied: false }, view);
      if (shown.phase === 'idle') return settleIdle(shown);
      return step(shown); // another step is in flight; it settles the address when it ends
    }
    case 'pop':
      return pop(state, event, view);
    case 'settled':
      return state.phase === 'settling' && !state.applied ? drain(state, view) : step(state);
    case 'answered':
      return answered(state, event.accepted, view);
    case 'declined':
      return step({ ...state, exit: null });
  }
}
