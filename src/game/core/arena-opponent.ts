// The arena's pasted opponent beside a driven tank, kept across a reload (docs/v2-plan.md,
// workstream D, "Enter tank code": "A tank entered from a code is held on the device as a draft, so
// reloading the editor or the arena keeps it").
//
// The arena's address names one tank (`tank=`), so when a tank is driven by name the pasted
// opponent has no name of its own there, and the address must not hold a code. The opponent's draft
// is on the device already (`editor-session.ts`); this record, kept for the tab alone (it is for
// reloading, not for later visits), says which draft stands as the opponent of which driven tank.
// It is pure text; `services/arena-opponent.ts` keeps it.

interface OpponentRecord {
  version: 1;
  /** The profile whose draft it is: another profile in this tab reads nothing. */
  profileId: string;
  /** What the address named as the driven tank (its key), or null when it named none. */
  driven: string | null;
  /** The key of the opponent's draft (`editorDraftKey`). */
  draft: string;
}

export function encodeArenaOpponent(
  profileId: string,
  driven: string | null,
  draft: string,
): string {
  return JSON.stringify({ version: 1, profileId, driven, draft } satisfies OpponentRecord);
}

/**
 * The key of the draft that stood as the opponent of the tank the address names now (`driven`),
 * or null: nothing was kept, it is another profile's, another tank is driven, or the text is
 * damaged.
 */
export function decodeArenaOpponent(
  text: string | null,
  profileId: string | undefined,
  driven: string | null,
): string | null {
  if (!text || !profileId) return null;
  try {
    const record: unknown = JSON.parse(text);
    if (!record || typeof record !== 'object') return null;
    const kept = record as Partial<OpponentRecord>;
    if (kept.version !== 1 || kept.profileId !== profileId) return null;
    if (kept.driven !== driven) return null;
    return typeof kept.draft === 'string' && kept.draft.length > 0 ? kept.draft : null;
  } catch {
    return null;
  }
}
