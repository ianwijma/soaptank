// The words of the terms and privacy pages and of the publisher statement. Pure data, no markup.
//
// PLACEHOLDER (decision 13 of step 9, docs/v2-plan.md "Moderation and removal"): publishing opens
// with placeholder terms. Everything here only restates what the plan already fixes. Nothing here
// is a legal promise, and no contact, company or date appears: those are not decided. The real
// terms replace this file before the public launch (docs/v2-plan.md, section 8, step 11).

/** The mark shown on every page and on the statement, as long as the text is a placeholder. */
export const PLACEHOLDER_MARK = 'Placeholder, not final';

/** One short paragraph, or a list of short points. */
export type LegalBlock = { text: string } | { points: readonly string[] };

export type LegalSection = { heading: string; blocks: readonly LegalBlock[] };

/**
 * What a publisher agrees to, shown at publish and again on the terms page. The first point is the
 * one the plan names ("publishing is permanent", docs/v2-plan.md, "Publishing and versions").
 */
export const PUBLISHER_STATEMENT: LegalSection = {
  heading: 'What publishing means',
  blocks: [
    {
      points: [
        'Publishing cannot be undone. Nothing reaches the workshop until you press Publish, and then it stays.',
        'A published version never changes. Older versions stay listed on the tank page.',
        'A tank a moderator has removed is hidden, not erased: it stays on the server, and copies already on devices are dropped the next time the game is online.',
        'Deleting your account erases your personal details. Your published tanks stay, shown under "deleted user".',
        'A ban stops publishing and reporting. It does not stop playing or browsing. Appeals go through the Soap Tank Discord server.',
      ],
    },
  ],
};

export const TERMS: readonly LegalSection[] = [
  {
    heading: 'Publishing',
    blocks: [
      { text: 'A tank you build in the editor is a private draft. Publishing is your own choice.' },
      {
        points: [
          'Publishing adds a version (v1, v2, v3) to one tank entry. Each version can carry a short note on what changed.',
          'A tank is listed under the tier worked out from its latest version. No publisher can set a tier.',
          'A limit on new versions per tank per day applies.',
        ],
      },
    ],
  },
  PUBLISHER_STATEMENT,
  {
    heading: 'Reports and removal',
    blocks: [
      {
        points: [
          'Every tank has a report button. A report alone removes nothing: a moderator confirms it first.',
          'A removed tank disappears from listings, packs and link caches. Only the owner of the workshop can reach it.',
          'Every moderator action is logged, and the owner can undo it.',
          'A name filter is applied.',
        ],
      },
    ],
  },
];

export const PRIVACY: readonly LegalSection[] = [
  {
    heading: 'What is stored',
    blocks: [
      {
        points: [
          'Users: a Discord id and a handle. As little Discord data as possible is stored.',
          'Published tank versions.',
          'Reports.',
          'Use counters: how often a tank is used.',
          'Weekly packs.',
        ],
      },
    ],
  },
  {
    heading: 'When you need an account',
    blocks: [
      { text: 'Publishing and reporting need a login. Browsing, subscribing and playing do not.' },
      { text: 'Saves of a run in progress live on your device.' },
      {
        text: 'Without a login your library lives on your device. With a login it is tied to your account and follows you to other devices.',
      },
    ],
  },
  {
    heading: 'Deleting your account',
    blocks: [
      {
        text: 'You can delete your account. Your personal details are erased for good. Your published tanks stay, shown under "deleted user". This is the one case where something is truly erased.',
      },
    ],
  },
];

/** The two pages: what the address, the heading and the sections are. */
export const LEGAL_PAGES = {
  terms: { path: '/terms', title: 'Terms', sections: TERMS },
  privacy: { path: '/privacy', title: 'Privacy', sections: PRIVACY },
} as const;
