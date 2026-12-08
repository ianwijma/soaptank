import { useEffect, useState } from 'react';
import type { TankDesign } from '@/game/core/types';
import { decodeTankCode } from '@/game/services/tank-code';

/**
 * The tank a workshop code holds, for drawing a card. A code is read once and the answer kept:
 * a list that is scrolled back, filtered and shown again does not read the same codes again. The
 * cache holds the newest `LIMIT` codes. `null` is a code that cannot be read (the card still shows
 * its facts, and says it cannot draw the tank).
 */
const LIMIT = 300;
const known = new Map<string, Promise<TankDesign | null>>();

function designOf(code: string): Promise<TankDesign | null> {
  let found = known.get(code);
  if (found) {
    // Asked for now: it moves to the end of the order.
    known.delete(code);
  } else {
    found = decodeTankCode(code).then(
      (design) => design,
      () => null,
    );
  }
  known.set(code, found);
  while (known.size > LIMIT) known.delete(known.keys().next().value!);
  return found;
}

/**
 * The design of a code: `undefined` while it is being read, `null` when it cannot be read.
 * A card given another code shows nothing, not the old tank, until the new one is read.
 */
export function useCardDesign(code: string | null): TankDesign | null | undefined {
  const [read, setRead] = useState<{ code: string; design: TankDesign | null } | null>(null);
  useEffect(() => {
    // No code: the caller already holds the design (a tank of the library), nothing is read.
    if (code === null) return;
    let current = true;
    designOf(code).then((design) => {
      if (current) setRead({ code, design });
    });
    return () => {
      current = false;
    };
  }, [code]);
  return read?.code === code ? read.design : undefined;
}
