import { isNewAccount, loginReturnPath, takeLoginName } from '../core/account-login';
import type { AccountInfo } from '../core/account-api';
import { AccountError, type AccountClient } from './account-client';

/**
 * Who is logged in, as the game knows it (plan, workstream G, "Library"; docs/backend-security.md,
 * section 1). One object per page, with no screen in it, so the whole login can be tested with a
 * fake API and a fake page:
 *
 * - **Never asks by itself for a player who never logged in.** The game remembers on this device
 *   that a login was made (`HINT_KEY`); without it, and without a login just started, `start`
 *   makes no request at all, so a game that never logs in, or whose API is down, plays as before.
 * - **Login** sends the page to the API's start address with the area it is in. The area comes
 *   back with the login (decision, plan "Login return"), so the player returns to what they left.
 *   Before leaving, it notes (for 15 minutes, in this tab only) that a login was started.
 * - **The return** carries the Discord display name in the address fragment (decision 78). It is
 *   taken only when this tab started a login a moment ago (anyone can write that fragment into a
 *   link by hand), kept for the import offer and never stored, and removed from the address.
 * - **Log out** ends the session on the server first; only when that works is the player logged
 *   out here too, so nobody believes they are out while the cookie lives.
 */

/** On this device (`localStorage`): "a login was made here", so the game asks who it is. */
export const HINT_KEY = 'soaptank.account.v1';
/** In this tab (`sessionStorage`): when a login was started, so a return can be trusted. */
export const STARTED_KEY = 'soaptank.account.login-started';
/** How long a started login can still come back: the server's own limit for a login is 10 minutes. */
export const LOGIN_STARTED_MS = 15 * 60 * 1000;

export type AccountState =
  /** Nothing asked yet (or nothing to ask: no login was ever made here). */
  | { status: 'out' }
  /** The API is being asked who is logged in. */
  | { status: 'checking' }
  | { status: 'in'; account: AccountInfo }
  /** A login was made here, but the API cannot be reached now: nothing is known. */
  | { status: 'unreachable' };

/** What the page gives the session: no browser global is read anywhere else. */
export interface AccountPage {
  pathname(): string;
  hash(): string;
  /** Writes the address fragment back without adding a history entry. */
  replaceHash(hash: string): void;
  /** Goes to another address (the login's start). */
  go(url: string): void;
}

export interface AccountStorage {
  get(area: 'device' | 'tab', key: string): string | null;
  set(area: 'device' | 'tab', key: string, value: string): void;
  remove(area: 'device' | 'tab', key: string): void;
}

export interface AccountSessionOptions {
  client: AccountClient;
  page: AccountPage;
  storage: AccountStorage;
  now?: () => number;
}

/** What a login that has just come back says, handed to the import offer once. */
export interface FreshLogin {
  account: AccountInfo;
  /** The Discord display name, for the placeholder names; null when Discord gave none. */
  name: string | null;
  /** This login made the account (the import is offered then). */
  created: boolean;
}

export class AccountSession {
  state: AccountState = { status: 'out' };
  /** The reason the last log out or delete did not work, for the panel to show. */
  error = '';
  private fresh: FreshLogin | null = null;
  private pendingName: string | null = null;
  private readonly listeners = new Set<() => void>();
  private readonly client: AccountClient;
  private readonly page: AccountPage;
  private readonly storage: AccountStorage;
  private readonly now: () => number;
  private starting: Promise<void> | null = null;

  constructor(options: AccountSessionOptions) {
    this.client = options.client;
    this.page = options.page;
    this.storage = options.storage;
    this.now = options.now ?? Date.now;
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  private set(state: AccountState, error = '') {
    // A new object each time, so a screen that watches `state` redraws for a changed message too.
    this.state = { ...state };
    this.error = error;
    for (const listener of [...this.listeners]) listener();
  }

  /** True while a login started in this tab can still come back. */
  private loginWasStarted(): boolean {
    const at = Number(this.storage.get('tab', STARTED_KEY));
    return (
      Number.isFinite(at) && at > 0 && this.now() - at >= 0 && this.now() - at <= LOGIN_STARTED_MS
    );
  }

  /**
   * Looks at the address and, if a login was made on this device, asks who is logged in. Once per
   * page: a second call does nothing. Never throws.
   */
  start(): Promise<void> {
    // The same promise for a second call (React's strict mode runs an effect twice in `next dev`):
    // whoever asks waits for the one look, and finds its result.
    this.starting ??= this.look();
    return this.starting;
  }

  private async look(): Promise<void> {
    const returning = this.loginWasStarted();
    // The fragment of a return is always taken off the address; its name counts only after a
    // login this tab started.
    const { name, rest } = takeLoginName(this.page.hash());
    if (rest !== this.page.hash()) this.page.replaceHash(rest);
    // Kept across a "Try again": the fragment is gone from the address after the first look.
    if (returning && name !== null) this.pendingName = name;
    const trusted = returning ? this.pendingName : null;
    const remembered = this.storage.get('device', HINT_KEY) !== null;
    if (!returning && !remembered) return;
    this.set({ status: 'checking' });
    let account: AccountInfo | null;
    try {
      account = await this.client.me();
    } catch {
      // Asking failed (no network, the API down): nothing is known, and nothing is forgotten.
      this.set({ status: 'unreachable' });
      return;
    }
    if (returning) this.storage.remove('tab', STARTED_KEY);
    if (!account) {
      // A session that ended (or a login that was refused): the device forgets it was logged in.
      this.storage.remove('device', HINT_KEY);
      this.set({ status: 'out' });
      return;
    }
    this.storage.set('device', HINT_KEY, '1');
    if (returning)
      this.fresh = { account, name: trusted, created: isNewAccount(account, this.now()) };
    this.set({ status: 'in', account });
  }

  /** Asks again after the API could not be reached (the panel's "Try again"). */
  async retry(): Promise<void> {
    this.starting = null;
    await this.start();
  }

  /** The login that just came back, once; null for a page load that was not a return. */
  takeFresh(): FreshLogin | null {
    const fresh = this.fresh;
    this.fresh = null;
    return fresh;
  }

  /** Sends the page to Discord's login through the API, to come back to this area. */
  login(): boolean {
    const url = this.client.loginUrl(loginReturnPath(this.page.pathname()));
    if (url === null) return false;
    this.storage.set('tab', STARTED_KEY, String(this.now()));
    // The return may open in another tab (a phone's Discord app hands the link to its default
    // browser): the device remembers a login was started, so that page asks who is logged in.
    // A login that never finished costs one answer of "nobody", which clears the hint again.
    this.storage.set('device', HINT_KEY, '1');
    this.page.go(url);
    return true;
  }

  /** Whether this build can start a login at all (the API's address is set). */
  canLogin(): boolean {
    return this.client.loginUrl('/') !== null;
  }

  /** Forgets a message left by an earlier try, for a dialog opened again. */
  clearError() {
    if (this.error !== '') this.set(this.state);
  }

  /** Ends the session. Resolves true when the player is logged out. */
  async logout(): Promise<boolean> {
    try {
      await this.client.logout();
    } catch (error) {
      // A session that had already ended: the player is out, whatever the page believed.
      if (error instanceof AccountError && error.kind === 'not-logged-in') {
        this.storage.remove('device', HINT_KEY);
        this.set({ status: 'out' });
        return true;
      }
      this.set(this.state, reasonOf(error, 'You are still logged in.'));
      return false;
    }
    this.storage.remove('device', HINT_KEY);
    this.set({ status: 'out' });
    return true;
  }

  /** A soft delete of the account (decision 73); the session ends with it. */
  async deleteAccount(): Promise<boolean> {
    try {
      await this.client.deleteAccount();
    } catch (error) {
      // "Already deleted" means there is nothing left to delete: the player is out.
      if (error instanceof AccountError && error.kind === 'not-logged-in') {
        // The session had ended: nothing was deleted, and the player is out.
        this.storage.remove('device', HINT_KEY);
        this.set({ status: 'out' });
        return false;
      }
      // The owner's account and a moderator's cannot be deleted (decision 220): the server says
      // why, in words the player can read as they are.
      if (
        error instanceof AccountError &&
        (error.code === 'owner_cannot_delete' || error.code === 'moderator_cannot_delete')
      ) {
        this.set(this.state, DELETE_BLOCKED[error.code]);
        return false;
      }
      if (!(error instanceof AccountError && error.status === 409)) {
        // An answer that never came may still have been acted on: "as far as the game can tell".
        this.set(
          this.state,
          reasonOf(error, 'As far as the game can tell, your account was not deleted.'),
        );
        return false;
      }
    }
    this.storage.remove('device', HINT_KEY);
    this.set({ status: 'out' });
    return true;
  }
}

/** What the account window says when the server refuses the delete for the account's role. */
const DELETE_BLOCKED = {
  owner_cannot_delete: 'The owner account cannot be deleted from the game.',
  moderator_cannot_delete:
    'A moderator account cannot be deleted. Ask the owner to remove you as a moderator first.',
} as const;

function reasonOf(error: unknown, outcome: string): string {
  if (error instanceof AccountError) {
    if (error.kind === 'unreachable' || error.kind === 'off' || error.kind === 'server')
      return `The workshop cannot be reached right now. ${outcome}`;
    if (error.kind === 'not-logged-in') return 'You were already logged out.';
    return `${error.message} ${outcome}`;
  }
  return outcome;
}
