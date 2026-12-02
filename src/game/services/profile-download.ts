import { exportSlot } from './profile-slots';

/**
 * Hands a slot's `.soapprofile` file to the browser as a download (the way `exportDesign` does for
 * a tank). False when the slot has nothing to export or the browser would not start the download.
 */
export function downloadSlot(slot: number): boolean {
  try {
    const file = exportSlot(slot);
    if (!file) return false;
    const url = URL.createObjectURL(new Blob([file.text], { type: 'text/plain' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = file.filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return true;
  } catch {
    return false;
  }
}
