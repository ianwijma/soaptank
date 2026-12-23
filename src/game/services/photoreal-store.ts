/**
 * The photoreal switch of this tab (`core/photoreal-switch.ts`): the address is read once, the
 * first time it is asked, and the answer is kept in `sessionStorage` so that in-app navigation and
 * a reload without the parameter keep it. Nothing here throws: a store that cannot be read or
 * written keeps nothing.
 */
import {
  PHOTOREAL_AUTO,
  PHOTOREAL_FAILED_KEY,
  PHOTOREAL_STORAGE_KEY,
  parsePhotoreal,
  photorealPicturesWanted,
  photorealWanted,
  type PhotorealSwitch,
} from '../core/photoreal-switch';
import type { Look } from '../core/types';

export function readPhotorealStored(): string | null {
  try {
    return sessionStorage.getItem(PHOTOREAL_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function writePhotorealStored(value: string | null): void {
  try {
    if (value === null) sessionStorage.removeItem(PHOTOREAL_STORAGE_KEY);
    else sessionStorage.setItem(PHOTOREAL_STORAGE_KEY, value);
  } catch {
    // No store: nothing to keep.
  }
}

let booted: PhotorealSwitch | null = null;

/** The switch, read once at boot (the first call). Off on the server and without a window. */
export function photorealSwitch(): PhotorealSwitch {
  if (booted) return booted;
  if (typeof window === 'undefined') return PHOTOREAL_AUTO;
  booted = parsePhotoreal(window.location.search, readPhotorealStored());
  // Written only when it differs, so a tab without the switch never touches its storage.
  if (booted.store !== readPhotorealStored()) writePhotorealStored(booted.store);
  return booted;
}

/** For tests: forget the boot answer and the failed mark. */
export function resetPhotorealSwitch(): void {
  booted = null;
  failedHere = false;
}

/** The failed mark's backup for a tab whose storage cannot be read or written. */
let failedHere = false;

/** Photoreal could not start (or broke) in this tab: drop-style New until the tab closes (decision 268). */
export function markPhotorealFailed(): void {
  failedHere = true;
  try {
    sessionStorage.setItem(PHOTOREAL_FAILED_KEY, '1');
  } catch {
    // No store: the module variable keeps the mark.
  }
}

export function photorealFailed(): boolean {
  if (failedHere) return true;
  try {
    return sessionStorage.getItem(PHOTOREAL_FAILED_KEY) === '1';
  } catch {
    return false;
  }
}

/** Whether photoreal is the picture for this look, in this tab. */
export function photorealIsWanted(look: Look): boolean {
  return photorealWanted(photorealSwitch().mode, look, photorealFailed());
}

/**
 * The look on the page for the tank pictures (`html[data-look]`, set by the shell from the
 * profile). Only an old look that is named is old: photoreal is the look (decision 275), also on a
 * page outside the game's shell, which has no `data-look` (`/moderation`).
 */
function lookNow(): Look {
  const look = typeof document === 'undefined' ? undefined : document.documentElement.dataset.look;
  return look === 'classic' ? 'classic' : 'new';
}

/**
 * Whether the tank pictures are photoreal now (`photorealPicturesWanted`): not changed by the
 * game's own failure.
 */
export function photorealPicturesWantedNow(): boolean {
  return photorealPicturesWanted(photorealSwitch().mode, lookNow());
}
