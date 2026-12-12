// The words of the terms and privacy pages and of the publisher statement. Pure data, no markup.
//
// TERMS: real text, drafted by Claude from the recorded facts and approved by the maintainer. It has
// had no legal review (decision 91), and says so on the page. The terms stay minimal (decision 94):
// a content licence for published tanks is a separate, later decision. Each published version
// stores the terms version its publisher saw (`TERMS_VERSION`, decision 95): change the version
// whenever the terms change in a way a publisher must see again.
//
// PRIVACY: still a placeholder until step 11's privacy PR (docs/v2-plan.md, section 8, step 11).
// It only restates what the plan already fixes, including the security decisions of 2026-12-07
// (docs/v2-plan.md, section 2, "Decided on 2026-12-07, for step 9 (security)"): account deletion,
// erasure, IP addresses and bans. Nothing there is a legal promise, and no contact, company or date
// appears: those are not decided.

/** The version of the terms text. Sent with every publish and stored with the version (decision 95). */
export const TERMS_VERSION = '1';

/** The mark shown on a page, as long as its text is a placeholder (the privacy page). */
export const PLACEHOLDER_MARK = 'Placeholder, not final';

/** One short paragraph, or a list of short points. */
export type LegalBlock = { text: string } | { points: readonly string[] };

export type LegalSection = { heading: string; blocks: readonly LegalBlock[] };

/**
 * What a publisher agrees to, shown at publish and again on the terms page, word for word. It names
 * what the plan fixes: a published tank can be hidden, so publishing is not permanent (decision
 * 124, docs/v2-plan.md, "Publishing and versions").
 */
export const PUBLISHER_STATEMENT: LegalSection = {
  heading: 'What you agree to when you publish',
  blocks: [
    {
      points: [
        'Nothing reaches the workshop until you press Publish.',
        'You can hide a published tank, unless you are banned. A hidden tank is left out of Browse, search and your publisher page, but its link still works, people who subscribed keep it, and it can still appear in weekly packs. Publishing is not permanent.',
        'A published version never changes. Older versions stay listed on the tank page.',
        'A moderator can remove a tank after a report. A removed tank is hidden, not erased: it stays on the server, and players who subscribed keep the copy they already have, as their own tank. You can ask to have it restored.',
        'Others can copy a published tank, change it and publish it as a remix that shows "Remix of" your tank.',
        'Deleting your account is a soft delete: your username is freed and your published tanks are shown under "deleted user". You can return to the account later. Your published tanks stay, even after full erasure.',
        'A ban stops publishing and reporting. It does not stop playing or browsing. It survives deleting your account and full erasure. Appeals go through the Soap Tank Discord server.',
        'Soap Tank, the workshop and everything published in it are provided as they are, without any warranty. They can change, be hidden or stop at any time.',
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
          'A daily limit applies to your account. First publishes and new versions count together.',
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
        text: 'You can delete your account. A deletion is a soft delete, in case you want to return. It is not an erasure.',
      },
      {
        points: [
          'Your username is freed at once. It is no longer shown, and anybody else may take it.',
          'Your account is kept, with your private library.',
          'Your published tanks stay, shown under "deleted user".',
          'If you log in again with the same Discord account, you get the account back: your old username if it is still free (otherwise you pick a new one), your private library, and your name back on the tanks you published.',
        ],
      },
    ],
  },
  {
    heading: 'Full erasure on request',
    blocks: [
      {
        text: 'To request full erasure, ask in the Soap Tank Discord server. The owner then wipes your Discord id, and you can no longer return to that account.',
      },
      {
        points: [
          'Erasure removes your Discord id and your private library. The one exception is a banned account, below.',
          'Your published tanks stay, shown under "deleted user". The reports you filed stay, without a name.',
          'A ban survives erasure. If your account has a ban on it when it is erased, your Discord id is kept as it is, so that the ban still holds when you log in again and a new account with that Discord id starts banned. No other erased account keeps its Discord id.',
        ],
      },
    ],
  },
  {
    heading: 'IP addresses',
    blocks: [
      {
        text: "Soap Tank's own server does not keep IP addresses: not in logs and not in the database. To slow down abuse, it counts requests per address in its memory only. These counts are never written anywhere and are lost when the server restarts.",
      },
    ],
  },
];

/**
 * The two pages: the address, the heading and the sections, whether the text is still a
 * placeholder (shows `PLACEHOLDER_MARK`), and for the terms the version line and the note that the
 * text has had no legal review.
 */
export const LEGAL_PAGES = {
  terms: {
    path: '/terms',
    title: 'Terms',
    sections: TERMS,
    placeholder: false,
    versionLine: `version ${TERMS_VERSION}`,
    note: 'This text has had no legal review.',
  },
  privacy: {
    path: '/privacy',
    title: 'Privacy',
    sections: PRIVACY,
    placeholder: true,
    versionLine: null,
    note: null,
  },
} as const;
