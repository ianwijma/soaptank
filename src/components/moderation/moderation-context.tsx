'use client';
import { createContext, useContext } from 'react';
import type { ModerationClient, ModerationError } from '@/game/services/moderation-client';

/**
 * What every part of the moderation page needs: the client, and the one way to say that the server
 * stopped letting this account in (a call answered 401, or 403 `powers_paused` or `banned`: the
 * session ended, the 7 days ran out). The shell then asks who the account is again and shows the
 * door that fits, so no part of the page keeps working on rights the server took back.
 */
export interface ModerationContextValue {
  client: ModerationClient;
  /** Hand over a failed call's error; true when it was a loss of access, which the shell handles. */
  lost(error: unknown): error is ModerationError;
}

export const ModerationContext = createContext<ModerationContextValue | null>(null);

export function useModeration(): ModerationContextValue {
  const value = useContext(ModerationContext);
  if (!value) throw new Error('useModeration needs the moderation page around it.');
  return value;
}
