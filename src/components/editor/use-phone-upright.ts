import { useSyncExternalStore } from 'react';

/**
 * The phone upright layout (decision 20) is for a narrow window held upright. A landscape phone
 * (and a window that is wide enough) keeps the desktop docks, as the spec says.
 */
export const PHONE_UPRIGHT_QUERY = '(max-width: 899px) and (orientation: portrait)';

const subscribe = (notify: () => void) => {
  const query = window.matchMedia(PHONE_UPRIGHT_QUERY);
  query.addEventListener('change', notify);
  return () => query.removeEventListener('change', notify);
};

/** Whether the editor is in the phone upright layout now; it follows a turn of the device. */
export function usePhoneUpright(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia(PHONE_UPRIGHT_QUERY).matches,
    () => false,
  );
}
