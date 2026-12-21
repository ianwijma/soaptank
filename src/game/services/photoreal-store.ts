/**
 * The photoreal switch of this tab (`core/photoreal-switch.ts`): the address is read once, the
 * first time it is asked, and the answer is kept in `sessionStorage` so that in-app navigation and
 * a reload without the parameter keep it. Nothing here throws: a store that cannot be read or
 * written keeps nothing.
 */
import {
  PHOTOREAL_OFF,
  PHOTOREAL_STORAGE_KEY,
  parsePhotoreal,
  type PhotorealSwitch,
} from '../core/photoreal-switch';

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
  if (typeof window === 'undefined') return PHOTOREAL_OFF;
  booted = parsePhotoreal(window.location.search, readPhotorealStored());
  // Written only when it differs, so a tab without the switch never touches its storage.
  if (booted.store !== readPhotorealStored()) writePhotorealStored(booted.store);
  return booted;
}

/** For tests: forget the boot answer. */
export function resetPhotorealSwitch(): void {
  booted = null;
}
