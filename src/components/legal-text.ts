// The words of the terms and privacy pages and of the publisher statement. Pure data, no markup.
//
// TERMS: real text, drafted by Claude from the recorded facts and approved by the maintainer. It has
// had no legal review (decision 91), and says so on the page. The terms stay minimal (decision 94):
// a content licence for published tanks is a separate, later decision. Each published version
// stores the terms version its publisher saw (`TERMS_VERSION`, decision 95): change the version
// whenever the terms change in a way a publisher must see again.
//
// PRIVACY: real text, drafted by Claude from the recorded facts (step 11; decisions 90 to 93,
// 102 to 105 and the feedback decisions in docs/feedback-plan.md) and checked against what the
// server and the game really do. It has had no legal review (decision 91), says so on the page, and
// is approved by the maintainer before it merges. It names the Discord server as the one contact
// (decisions 90, 102) and no company, email address, date, legal basis or retention period that is
// not recorded.

/** The version of the terms text. Sent with every publish and stored with the version (decision 95). */
export const TERMS_VERSION = '1';

/** The mark shown on a page, as long as its text is a placeholder (no page is one now). */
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

/** The one contact of the privacy page (decisions 90, 102): the Soap Tank Discord server. */
export const PRIVACY_CONTACT = 'https://discord.gg/TVqJdFJNE9';

export const PRIVACY: readonly LegalSection[] = [
  {
    heading: 'Questions and requests',
    blocks: [
      {
        text: `Contact us through the Soap Tank Discord server: ${PRIVACY_CONTACT}. This is the place for questions about your data, for deleting a feedback report and for full erasure of your account. There is no email address.`,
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
    heading: 'Logging in with Discord',
    blocks: [
      {
        points: [
          'You log in with Discord. Soap Tank asks Discord only who you are: no email address and no servers.',
          'Soap Tank stores your Discord id and the username you choose. Discord also tells whether two-step login is on for your account; this is stored with your login.',
          'Discord also gives your display name. The game uses it once, to name tanks it offers to bring in from this device. The server does not store it, except in those tank names if you keep them.',
          'A login lasts 30 days after you last used it. The server keeps only a scrambled form (a hash) of each login, never the login itself.',
        ],
      },
    ],
  },
  {
    heading: 'What is stored with your account',
    blocks: [
      {
        points: [
          'Your Discord id and your username.',
          'Your private library: the tanks you keep there and the workshop tanks you subscribed to.',
          'The tanks you publish: their name, each version, its change note, when it was published and which version of the terms you saw.',
          'The reports you file: the tank and your reason.',
          'Moderation: bans, with their reason, and every moderator action, with who did it and when.',
        ],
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
          'Erasure removes your Discord id, your kept old username and your private library. The one exception is a banned account, below.',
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
      {
        text: 'Feedback has one exception. To limit how many reports one address can send, the server stores a code made from the address with a secret key, and the time. Codes older than 24 hours are deleted when a later report gets through this limit. It never stores the address itself. To check that a person sent the report, the server passes the address on to Cloudflare Turnstile.',
      },
    ],
  },
  {
    heading: 'Feedback',
    blocks: [
      {
        text: 'The Feedback button sends a report: your message, the category you picked (if any), a picture of the game, your save and the run in progress, details about the game and your device (browser, screen, settings) and the last errors the game caught. The error texts are sent as they are, so they can hold web addresses, file names or something private. A report about loading or a crash also holds the name of your graphics chip, what the game was doing just before, and technical details of the fault.',
      },
      {
        points: [
          'In a report about loading or a crash you can see all details before you send it. Nothing is sent until you press Send.',
          'The report is stored as an issue in a private GitHub repository. GitHub stores it for us.',
          'We do not ask for your name or email, and there is no field for contact details. Do not write personal details in the message.',
          'The report is labelled with where it came from (the release or a test build), the game version and the category.',
          'Reports have no set end date. After sending you see a report number: quote it in the Discord server to have your report and its files deleted.',
          'Before a report is sent, Cloudflare Turnstile, a check that usually stays invisible, makes sure a person sent it and not a bot.',
        ],
      },
    ],
  },
  {
    heading: 'Counting uses',
    blocks: [
      {
        text: 'When you play with a workshop tank, the game tells the server, so tanks can be ranked. It sends the tank and its version, whether it came in a pack, when the run started, a random id for the run and a random id for your device. The server keeps the counts per tank and day. For up to 8 days it also keeps the run id with the tank, its version and whether it came in a pack, so a run is not counted twice; after that only the counts remain. Of the device id it keeps only a hash, with hourly counts; counts older than a day are deleted when the next use report arrives.',
      },
    ],
  },
  {
    heading: 'On your device',
    blocks: [
      {
        points: [
          "Soap Tank's server sets two cookies: one that keeps you logged in, and one that lasts 10 minutes while you log in.",
          "The game keeps your saves, settings, editor drafts, library, the random device id and uses not yet sent in your browser's storage. A run in progress is kept there too. These stay on your device until you clear them.",
        ],
      },
    ],
  },
  {
    heading: 'Server logs and backups',
    blocks: [
      {
        points: [
          "For each request the server logs the method, the address within Soap Tank, the result, how long it took and, when you are logged in, your internal account number. When you subscribe to or unsubscribe from a tank, that address holds the tank's id. No IP address, browser details or Discord id.",
          "This log is not kept centrally. It lives only in the server container's own rotating log and is stored nowhere else. Erasure does not reach this log: its lines go only as the log rotates.",
          'The database is backed up once a night. 14 backups are kept, so the oldest is about 14 days old. Nothing is copied off-site. A backup holds the whole database, so a deletion or erasure stays in older backups until they are replaced.',
        ],
      },
    ],
  },
  {
    heading: 'Services that handle your data',
    blocks: [
      {
        points: [
          'GitHub stores feedback reports in a private repository.',
          'Discord handles the login.',
          'Cloudflare delivers the site, runs the bot check (Turnstile), which usually stays invisible, and carries traffic to the server through a tunnel. Cloudflare handles requests under its own privacy policy and retention. We keep no Cloudflare logs ourselves.',
        ],
      },
    ],
  },
];

/**
 * The two pages: the address, the heading and the sections, whether the text is still a
 * placeholder (shows `PLACEHOLDER_MARK`), for the terms the version line, and for both the note that
 * the text has had no legal review.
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
    placeholder: false,
    versionLine: null,
    note: 'This text has had no legal review.',
  },
} as const;
