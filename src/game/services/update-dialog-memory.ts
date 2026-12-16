export const KEY = 'soaptank.update-dialog.dismissed';

/** The version whose "update available" dialog the player dismissed, or null. */
export function readDismissedUpdate() {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

/** Remember that the dialog was dismissed for this version; nothing breaks where storage fails. */
export function rememberDismissedUpdate(version: string) {
  try {
    localStorage.setItem(KEY, version);
  } catch {
    // The dialog then shows again next time; the corner notice still offers the update.
  }
}
