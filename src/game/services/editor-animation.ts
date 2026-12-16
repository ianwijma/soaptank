export const KEY = 'soaptank.editor-animation';

/**
 * Whether the editor's canvas plays the tank's animation (decision 156). Off unless the player
 * switched it on, on this device: the choice is not part of a profile.
 */
export function readEditorAnimation(): boolean {
  try {
    return localStorage.getItem(KEY) === 'on';
  } catch {
    return false;
  }
}

/** Remembers the choice on this device; nothing breaks where storage fails (it is off next time). */
export function rememberEditorAnimation(on: boolean) {
  try {
    localStorage.setItem(KEY, on ? 'on' : 'off');
  } catch {
    // The choice then holds for this session only.
  }
}
