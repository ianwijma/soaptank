import { account } from './account-client';
import { AccountSession, type AccountPage, type AccountStorage } from './account-session';

/** The browser side of `AccountSession`: the address, and the two kinds of storage. */

export const browserPage: AccountPage = {
  pathname: () => window.location.pathname,
  hash: () => window.location.hash,
  replaceHash: (hash) => {
    // The path and the query stay; only the fragment is written. No new history entry.
    const { pathname, search } = window.location;
    window.history.replaceState(window.history.state, '', `${pathname}${search}${hash}`);
  },
  go: (url) => window.location.assign(url),
};

function area(name: 'device' | 'tab'): Storage | null {
  try {
    return name === 'device' ? window.localStorage : window.sessionStorage;
  } catch {
    return null;
  }
}

/** Every access is guarded: a blocked storage reads as empty and writes nothing. */
export const browserStorage: AccountStorage = {
  get: (name, key) => {
    try {
      return area(name)?.getItem(key) ?? null;
    } catch {
      return null;
    }
  },
  set: (name, key, value) => {
    try {
      area(name)?.setItem(key, value);
    } catch {
      /* a full or blocked storage: the hint is a convenience */
    }
  },
  remove: (name, key) => {
    try {
      area(name)?.removeItem(key);
    } catch {
      /* as above */
    }
  },
};

/** The page's one session, made on first use so reading this module does nothing. */
let shared: AccountSession | undefined;
export function accountSession(): AccountSession {
  return (shared ??= new AccountSession({
    client: account(),
    page: browserPage,
    storage: browserStorage,
  }));
}
