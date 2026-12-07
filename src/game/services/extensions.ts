import type { TankDesign } from '../core/types';
import { decodeTankCode } from './tank-code';
import { workshop, type WorkshopClient } from './workshop-client';

// Online features stay behind explicit interfaces. No hidden network requests or indefinitely pending
// server searches are used by the offline game: a call happens only when something asks for it, ends
// within the client's time limit, and fails as `ServiceUnavailable`, which the caller shows as text.
export interface CommunityTanks {
  /**
   * The latest tanks of a tier, newest first, as designs. The workshop lists by tier only (the
   * tier filter is required, plan workstream G), so a search without a `classId` is not a search
   * it can answer. There is no rating call: use is the rating (plan, "Popularity").
   */
  search(query: { avatar: boolean; classId?: number }): Promise<TankDesign[]>;
  /** Publishing needs a login and the publish route (plan rows BE5, G2, G3): not connected yet. */
  publish(tank: TankDesign): Promise<{ id: string }>;
}
export class ServiceUnavailable extends Error {
  constructor(service: string) {
    super(`${service} is not connected.`);
    this.name = 'ServiceUnavailable';
  }
}

/** `CommunityTanks` over a workshop client. The client is a parameter so a test hands in its own. */
export function communityTanks(client: () => WorkshopClient): CommunityTanks {
  return {
    search: async ({ avatar, classId }) => {
      if (classId === undefined) throw new ServiceUnavailable('Community tank search');
      let cards;
      try {
        cards = (await client().list({ tier: classId, type: avatar ? 'player' : 'enemy' })).items;
      } catch {
        // Every failure of the workshop is the same to the game: it is not connected.
        throw new ServiceUnavailable('Community tank search');
      }
      const designs = await Promise.allSettled(
        cards.map(async (card) => ({
          ...(await decodeTankCode(card.code)),
          name: card.name,
          author: card.publisher.handle ?? 'deleted user',
        })),
      );
      // A tank the game cannot read is left out of the list, not an error for the rest.
      return designs.flatMap((result) => (result.status === 'fulfilled' ? [result.value] : []));
    },
    publish: async () => {
      throw new ServiceUnavailable('Community tank sharing');
    },
  };
}

export const community: CommunityTanks = communityTanks(workshop);
