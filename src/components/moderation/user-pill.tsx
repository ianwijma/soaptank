'use client';
import { createContext, useContext } from 'react';
import { personName, type Person } from '@/game/core/moderation-queue';

/** Opens one user's page (decision 117: the user is clearly something that can be pressed). */
export const OpenUserContext = createContext<((userId: string) => void) | null>(null);

/**
 * A person's name as a button that opens their page: a round letter before and an arrow after
 * (both drawn by the style, so the text is only the name), so it reads as pressable. Outside a page
 * that can open users (no provider) it is plain text.
 */
export function UserPill({ person }: { person: Person }) {
  const open = useContext(OpenUserContext);
  const name = personName(person);
  if (!open) return <span>{name}</span>;
  return (
    <button
      type="button"
      className="mod-user"
      data-testid="user-pill"
      data-user-id={person.id}
      data-letter={Array.from(name)[0]?.toUpperCase() ?? '?'}
      title="Open this user's page"
      onClick={() => open(person.id)}
    >
      {name}
    </button>
  );
}
