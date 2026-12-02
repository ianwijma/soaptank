import { exportSlot, type SlotExpectation } from './profile-slots';

/**
 * Hands a slot's `.soapprofile` file to the browser as a download (the way `exportDesign` does for
 * a tank), but only the record the caller named (the one on the list it was rendered from).
 * `changed` when the slot holds something else now (or nothing to export); `failed` when the
 * browser would not start the download.
 */
export function downloadSlot(slot: number, expected: SlotExpectation): 'ok' | 'changed' | 'failed' {
  try {
    const file = exportSlot(slot, expected);
    if (!file) return 'changed';
    const url = URL.createObjectURL(new Blob([file.text], { type: 'text/plain' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = file.filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return 'ok';
  } catch {
    return 'failed';
  }
}
