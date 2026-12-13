# Decisions

Append only. Feedback items refer to `docs/feedback-plan.md` section 12.

| #   | Decision                                                                                                                                         | Written into                           |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------- |
| 1   | Feedback route waits for the backend (step 9); no route in the game container.                                                                   | docs/feedback-plan.md, docs/v2-plan.md |
| 2   | GitHub credential: fine-grained token, limited to `soaptank-feedback`.                                                                           | docs/feedback-plan.md                  |
| 3   | Feedback button only in menus and the pause panel, never over the game.                                                                          | docs/feedback-plan.md                  |
| 4   | Attachments live on an `attachments` branch in `soaptank-feedback` and show inline in the issue.                                                 | docs/feedback-plan.md                  |
| 5   | Outside a run, screenshot whatever canvas is on screen.                                                                                          | docs/feedback-plan.md                  |
| 6   | Attachments are always sent; no tick boxes.                                                                                                      | docs/feedback-plan.md                  |
| 7   | Triage agent is run by hand.                                                                                                                     | docs/feedback-plan.md                  |
| 8   | Triage handles every issue without a `triaged` label; no fixed schedule.                                                                         | docs/feedback-plan.md                  |
| 9   | Preview deploys send reports to a separate test repository.                                                                                      | docs/feedback-plan.md                  |
| 10  | Anti-spam: Turnstile plus rate limit.                                                                                                            | docs/feedback-plan.md                  |
| 11  | Optional free-text contact field, with a note on how it is used.                                                                                 | docs/feedback-plan.md                  |
| 12  | Opening the dialog pauses a run (screenshot first); it stays paused after sending.                                                               | docs/feedback-plan.md                  |
| 13  | Recording (L4) comes later, after L3.                                                                                                            | docs/feedback-plan.md                  |
| 14  | A GitHub Action in `soaptank` updates linked feedback issues when an issue closes.                                                               | docs/feedback-plan.md                  |
| 15  | Add workstream L to `docs/v2-plan.md`; L starts after 9.5 and is needed before step 11.                                                          | docs/v2-plan.md                        |
| 16  | `soaptank-feedback` made private on 2026-12-06.                                                                                                  | docs/feedback-plan.md                  |
| 17  | Replaces #9: previews send to `soaptank-feedback` too, with a `preview` label and a link to the preview's PR. One token, one repo (#2 stands).   | docs/feedback-plan.md                  |
| 18  | Replaces #11: no contact field. Reports hold the message and game details only (list in plan section 5).                                         | docs/feedback-plan.md                  |
| 19  | No retention rule: reports and attachments are kept; revisit if the repo nears 1 GB.                                                             | docs/feedback-plan.md                  |
| 20  | No age line in the privacy text.                                                                                                                 | docs/feedback-plan.md                  |
| 21  | Rate limit: 2 reports per hour per IP, 20 per day in total.                                                                                      | docs/feedback-plan.md                  |
| 22  | Caps: screenshot 250 KB, each save 500 KB zipped, text 2,000 characters.                                                                         | docs/feedback-plan.md                  |
| 23  | Feedback token has no expiry.                                                                                                                    | docs/feedback-plan.md                  |
| 24  | Tier 7 unlocks when the first boss is beaten, tier 8 one level later.                                                                            | docs/v2-plan.md                        |
| 25  | Tier 7 and 8 stat values are the tier 6 progression scaled up by formula.                                                                        | docs/v2-plan.md                        |
| 26  | Tier 7 and 8 point caps move from step 12 into step 10.                                                                                          | docs/v2-plan.md                        |
| 27  | Spike and repulsor force formulas extend to tiers 7 and 8.                                                                                       | docs/v2-plan.md                        |
| 28  | Tier 7 and 8 tanks can be published in step 10.                                                                                                  | docs/v2-plan.md                        |
| 29  | Editor fits a tier 8 tank and the zoom slider gets a wider range.                                                                                | docs/v2-plan.md                        |
| 30  | Tier 7 and 8 enemies: new built-in tanks plus community tanks.                                                                                   | docs/v2-plan.md                        |
| 31  | Larger weapons: Claude designs new tier 7 and 8 worthy weapons, based on the lower tier weapons. Designs are proposed to Ian before building.    | docs/v2-plan.md                        |
| 32  | Fields get larger the further they are from the middle, and hold more higher tier, larger enemies.                                               | docs/v2-plan.md                        |
| 33  | Wave arena: one kind with fixed waves. The design is proposed to Ian before building.                                                            | docs/v2-plan.md                        |
| 34  | Save format changes need a schema proposal, a review and Ian's confirmation before any code.                                                     | docs/v2-plan.md                        |
| 35  | No saving in the middle of a wave arena.                                                                                                         | docs/v2-plan.md                        |
| 36  | After level 6, with a tier 7 or 8 tank, bosses appear more and more often, and more the further out you go. Mini bosses also become more common. | docs/v2-plan.md                        |
| 37  | Second boss: design is proposed to Ian; beating it shows a win screen with Continue.                                                             | docs/v2-plan.md                        |
| 38  | Phone performance of tier 8 and larger fields is logged as not verified; it does not block step 10.                                              | docs/v2-plan.md                        |
| 39  | Detail of #24: the boss win opens tier 7 at level 6; level 7 opens tier 8; level 8 gives more gun points and unlocks, no new tier.               | docs/v2-plan.md                        |
| 40  | Gun points: a new level is the previous level x1.25, a new tier is +3. Tier 7: 28/35/44 (levels 6/7/8), tier 8: 38/48 (levels 7/8).              | docs/v2-plan.md                        |
| 41  | Enemy gun budgets follow level 8 for all tiers, so all enemies get stronger.                                                                     | docs/v2-plan.md                        |
| 42  | Build point caps: tiers 1 to 6 keep 100, tier 7 gets 150, tier 8 gets 200.                                                                       | docs/v2-plan.md                        |
| 43  | New weapons, all five: Cluster Barrage (3018), Rail Driver (2023), Prism Beam (2024), Gunship Bay (3019) at level 7; Singularity (3020) at 8.    | docs/v2-plan.md                        |
| 44  | Detail of #32: fields grow steadily from distance 0, for everyone. The tier 7/8 enemy mix by distance is as proposed (20-29, 30-44, 45+).        | docs/v2-plan.md                        |
| 45  | Detail of #36: boss and mini boss chance per new field rises with distance and tank tier only; no saved counter. Caps 25% and 40%.               | docs/v2-plan.md                        |
| 46  | Wave arena: 6 fixed waves as proposed; exits locked until wave 6 is cleared; dying resets the arena.                                             | docs/v2-plan.md                        |
| 47  | Second boss "Hive Mother" as proposed: tier 8, 2500 life, circles the centre, escorts at 66% and 33% life.                                       | docs/v2-plan.md                        |
| 48  | Saved runs go to format v2 without conversion: an old run in progress restarts once from the profile. Profile goes to v12.                       | docs/v2-plan.md                        |
| 49  | Tier 6 gets a size limit; existing tanks above it become tier 7 or 8.                                                                            | docs/v2-plan.md                        |
| 50  | Spike force keeps shrinking gently: tier 7 gets 1.5, tier 8 gets 1.1.                                                                            | docs/v2-plan.md                        |
| 51  | Repulsor force keeps shrinking gently: tier 7 gets 2.1, tier 8 gets 1.5.                                                                         | docs/v2-plan.md                        |
| 52  | Player health factor for tiers 7 and 8 is the tier 6 value (2.61).                                                                               | docs/v2-plan.md                        |
| 53  | Maximum health rises from 1000 to 2500 for all tiers.                                                                                            | docs/v2-plan.md                        |
| 54  | A saved tank that now counts as tier 7 or 8, for a player who has not beaten the boss, is kept. New tier 7/8 builds still need the boss win.     | docs/v2-plan.md                        |
| 55  | Replaces the growth detail of #44: field growth is 1 + distance/60, capped at 3x (reached at distance 120).                                      | docs/v2-plan.md                        |
| 56  | Arena waves and Hive Mother escorts use tier 5 enemies where tier 6 was named, because no built-in tier 6 enemy exists.                          | docs/v2-plan.md                        |
| 57  | Arena reward is 1000 bubbles plus the Arena Badge.                                                                                               | docs/v2-plan.md                        |
| 58  | Built-in tier 7 and 8 player tanks are added and offered on level-up at levels 7 and 8.                                                          | docs/v2-plan.md                        |
| 59  | Cluster Barrage bursts into its seekers on the first enemy it hits, or after 40 frames.                                                          | docs/v2-plan.md                        |
| 60  | The failing "Subscribed" test in e2e/upgrade-screen.spec.ts is disabled; issue #396 tracks the fix.                                              | e2e/upgrade-screen.spec.ts             |
| 61  | At levels 7 and 8, Suggested shows the 2 new built-in tanks plus up to 2 favourites; the "at least 1 random" rule does not apply there.          | docs/v2-plan.md                        |
| 62  | The six built-in tier 7/8 player tanks are replaced by eight: Manta, Scorpion, Trident (tier 7); Starship, Maelstrom, Kraken, Crab Fortress, Dragon (tier 8). | docs/v2-plan.md, src/game/data/tanks.json |
| 63  | New built-in tanks follow the house style of tiers 1 to 6: loose bubbles of mixed sizes that overlap only at the edges; animated parts used sparingly. | tools/tank-design/README.md            |
| 64  | Level-up offers any built-in tier 7/8 tank whose gun points are at or under the level's budget, picked at random; exact match is no longer needed for these. | docs/v2-plan.md                        |
| 65  | The "make a tank from an image" skill for AI agents lives in this repo, next to the tank design tools. The in-app AI tank chat stays for after the first release. | tools/tank-design, project skill       |
| 66  | Manta and Trident are trimmed to 35 gun points and Kraken to 38, so level 7 offers three tier 7 tanks and one tier 8 tank. Shapes stay the same. | src/game/data/tanks.json               |
| 67  | The eight new tanks take fresh ids A10000078 to A10000085; A10000070 to A10000077 are retired and never reused, so saved favourites cannot turn into another tank. A built-in offer is never the tank being driven while another is eligible. | src/game/data/tanks.json, src/game/core/upgrade-offers.ts |
| 68  | Normal waves use only tanks of the chosen enemy sources: a wave no chosen tank fits takes the chosen tank that fits best, never a built-in one unless built-in tanks are chosen. Replaces the section H gap rule (user, 2026-12-12). Wave arenas and Hive Mother escorts stay built-in (decisions 46, 47, 56; user, 2026-12-12). | docs/v2-plan.md |
| 69  | A "Remix a built-in" button in My tanks opens a picker with all built-in tanks (player, enemy and boss) in a grid; bosses are shown but cannot be remixed until they are editable. | docs/v2-plan.md                        |
| 70  | Remix opens the editor on an unsaved draft; the tank joins My tanks only on Save and never changes the built-in.                                 | docs/v2-plan.md                        |
| 71  | A remixed tank keeps track of its original tank; this lineage also applies to and shows in the Workshop.                                         | docs/v2-plan.md                        |
| 72  | Cards of a remixed tank show "Remix of <tank name>"; the name links to the original's Workshop page when the original is a Workshop tank.        | docs/v2-plan.md                        |
| 73  | A remix's name is prefilled as "<Name> Remix" and can be changed before saving.                                                                  | docs/v2-plan.md                        |
| 74  | Built-in tank cards show the author as "by Soap Tank".                                                                                           | docs/v2-plan.md                        |
| 75  | The remix picker uses the same tank card as the My tanks overview, with all its information.                                                     | docs/v2-plan.md                        |
| 76  | Remix of built-ins and remix lineage for Workshop tanks are built in one go.                                                                     | docs/v2-plan.md                        |
| 77  | Cards in the remix picker have one full-width Remix button and no Try button.                                                                    | docs/v2-plan.md                        |
| 78  | Remix lineage storage: an optional remix mark on own tanks, 4 nullable columns on `library_tanks` and 3 on the Workshop `tanks` table; old data is not backfilled. | docs/v2-plan.md                        |
| 79  | A remix records its direct parent only, not the whole chain.                                                                                     | docs/v2-plan.md                        |
| 80  | When the original Workshop tank is removed, the card keeps "Remix of <name>" as plain text without a link.                                       | docs/v2-plan.md                        |
| 81  | The "Remix of" link opens the exact version of the Workshop tank that was remixed.                                                               | docs/v2-plan.md                        |
| 82  | The remix mark does not survive export or import, by JSON file or tank code.                                                                     | docs/v2-plan.md                        |
| 83  | Every way of copying a Workshop tank records "Remix of": Copy to library, Open in editor plus Save, and a pasted Workshop link. Replaces "no link back" for copies. | docs/v2-plan.md                        |
| 84  | A player cannot remove the remix mark from their own tank.                                                                                       | docs/v2-plan.md                        |
| 85  | Built-in tier 7 and 8 tanks can be remixed before the boss win; the editor's tier limit is lifted for that draft.                                | docs/v2-plan.md                        |
| 86  | The feedback rate limit counts in a new table `feedback_hits`: `id` INTEGER primary key autoincrement; `address_hash` TEXT NOT NULL, the HMAC-SHA256 of `CF-Connecting-IP` with a server secret; `created_at` INTEGER NOT NULL, unix ms. Indexes on (`address_hash`, `created_at`) and (`created_at`). Rows older than 24 hours are dropped on each insert. No address is stored (user, 2026-12-12). | docs/feedback-plan.md |
| 87  | The backend still starts when the feedback secrets (GitHub token, Turnstile secret) are missing; feedback can then not be submitted to GitHub (user, 2026-12-12). | docs/feedback-plan.md |
| 88  | The Feedback dialog is a new screen and gets two mockups before it is built (user, 2026-12-12). | docs/feedback-plan.md |
| 89  | The consent wording proposed in `docs/feedback-plan.md` is used as is, with a link to the privacy page (user, 2026-12-12). | docs/feedback-plan.md |
| 90  | The privacy page names a GitHub or Discord channel for contact and deletion requests, not an email address (user, 2026-12-12). Which channel is still open. | docs/v2-plan.md |
| 91  | Claude drafts the privacy and terms text from the recorded facts, marked as having had no legal review; the user approves it before it merges (user, 2026-12-12). | docs/v2-plan.md |
| 92  | The retention periods in the privacy text (request log, backups, Cloudflare logs) are read from the homelab config and confirmed by the user (user, 2026-12-12). | docs/v2-plan.md |
| 93  | The privacy page names GitHub, Discord and Cloudflare as services that handle personal data (user, 2026-12-12). | docs/v2-plan.md |
| 94  | The publishing terms stay minimal: published tanks can be hidden or removed, and no warranty. A content licence for published tanks is a separate, later decision (user, 2026-12-12). | docs/v2-plan.md |
| 95  | The terms version a publisher saw is stored: a `terms_version` TEXT column on the publish or version row (user, 2026-12-12). | docs/v2-plan.md |
| 96  | The public launch keeps the stand-in art. The artwork overhaul is still wanted and moves to a separate thread the user starts; it does not hold up the launch (user, 2026-12-12). | docs/v2-plan.md |
| 97  | When the artwork is made, Claude proposes shape and color data per part family, in batches, each with before and after images for approval (user, 2026-12-12). | docs/v2-plan.md |
| 98  | The public launch ships with the placeholder tones; own music comes later (user, 2026-12-12). | docs/v2-plan.md |
| 99  | The synthesized sound effects do not count as own sound. Own sound moves to a separate thread the user starts; it does not hold up the launch (user, 2026-12-12). | docs/v2-plan.md |
| 100 | Launch gate for the stable release on `soaptank.wijma.cloud`: the privacy text, the publishing terms and feedback L1 and L2. Art and music follow after launch (user, 2026-12-12). | docs/v2-plan.md |
| 101 | Original-game content still in the game (part names, texts, built-in tanks) stays at launch (user, 2026-12-12). | docs/v2-plan.md |
| 102 | The channel of decision 90 is the Discord server already used for ban appeals, `https://discord.gg/TVqJdFJNE9`; the privacy page names it for contact and deletion requests (user, 2026-12-12). | docs/v2-plan.md |
| 103 | The homelab config sets no retention for the backend request log. The privacy text says the request log is not kept centrally: it lives only in the container's own rotating log on the server and is stored nowhere else; the exact rotation limit is looked up and shown to the user before the text merges (user, 2026-12-12). | docs/v2-plan.md |
| 104 | The privacy text says backups are kept for about 14 days: a nightly backup, 14 kept, nothing off-site (user, 2026-12-12). | docs/v2-plan.md |
| 105 | The privacy text says Cloudflare handles requests under its own privacy policy and retention; we keep no Cloudflare logs ourselves (user, 2026-12-12). | docs/v2-plan.md |
| 106 | The Feedback dialog is built from mockup B: a wide panel in two columns, the message on the left and a larger preview with the list of what is sent (screenshot, save, game details) on the right (user, 2026-12-12). | docs/feedback-plan.md |
| 107 | The optional feedback categories are Bug, Idea and Other; none has to be picked (user, 2026-12-12). | docs/feedback-plan.md |
| 108 | End-state wording of the Feedback dialog. Sent: "Thank you. Your report was sent.", the report number, "Quote this number to ask us to delete your report.", Close. Error: "Your report was not sent. Something went wrong. Your message is still here. You can try again.", Cancel and Try again. Unavailable: "Feedback cannot be sent right now. The game cannot reach the feedback service. You can copy your message and send it later.", Close and Copy text (user, 2026-12-12). | docs/feedback-plan.md |
| 109 | The publishing terms text, version 1, is approved, including: the remix line; the line "This text has had no legal review." shown on the live page; the account-deletion and ban points kept in the terms; and the three sentences reworded after review so they match the game (removed tanks: subscribers keep their copy; hidden tanks: left out of Browse, search and the publisher page, link works, can still appear in weekly packs, banned publishers cannot hide; daily limit: per account, first publishes and new versions together) (user, 2026-12-12). | docs/v2-plan.md |
| 110 | Preview builds support feedback and get the feedback token: previews are shared for testing, also in public (user, 2026-12-12; confirms decision 17). | docs/feedback-plan.md |
| 111 | The feedback rate limit is 10 reports per hour per address and 50 per day in total. Replaces 2 per hour and 20 per day (user, 2026-12-12). | docs/feedback-plan.md |
| 112 | Each instance counts on its own: the release and every preview have their own counter. In a preview all players share one counter, with the same numbers as the release (user, 2026-12-12). | docs/feedback-plan.md |
| 113 | Feedback issues carry labels so reports can be filtered by release: `from-game`; the kind, `release` or `preview`; the version (for example `v2.0.1`, or `pr-412` for a preview); and the category, `bug`, `idea` or `other`, when one was picked (user, 2026-12-12). | docs/feedback-plan.md |
| 114 | Preview API pods get outbound access to GitHub's API and Cloudflare Turnstile only, so previews can send feedback. The plan for this cluster change is shown to the user before anything is applied (user, 2026-12-12). | docs/feedback-plan.md, docs/deployment.md |
| 115 | Preview outbound access (decision 114) is done with a small egress proxy in the cluster that lets through only GitHub's API and Cloudflare Turnstile; preview API pods may reach only DNS and that proxy. The cluster's network rules match IP ranges only, so they cannot name hosts (user, 2026-12-12). | docs/deployment.md |
| 116 | The public launch goes first: the release ships with working feedback, and previews show "Feedback cannot be sent right now" until the egress proxy is in. Preview outbound access follows after the launch and does not hold it up (user, 2026-12-12). | docs/feedback-plan.md, docs/deployment.md |
| 117 | Previews use the same feedback secrets as the release (GitHub token, Turnstile secret, hash secret) (user, 2026-12-12). | docs/deployment.md |
| 118 | The Turnstile site key is an environment variable set on the deployment, read at run time, not baked into the image at build time. With no key set the Feedback dialog shows its Unavailable state (user, 2026-12-12). | docs/feedback-plan.md |
| 119 | The feedback repository is an environment variable too (user, 2026-12-12). | docs/feedback-plan.md |
| 120 | The optional contact field of decision 11 is dropped: the Feedback dialog has no contact field (user, 2026-12-12). | docs/feedback-plan.md |
| 121 | If storing the attachment files fails but the text report can be sent, the report is still sent: the issue says the files could not be stored (user, 2026-12-12). | docs/feedback-plan.md |
| 122 | Attachment files of a report live in a folder named after its GitHub issue number on the `attachments` branch (user, 2026-12-12). | docs/feedback-plan.md |
| 123 | The backend tries a write to the `attachments` branch at most 3 times when GitHub refuses it because of a concurrent write (user, 2026-12-12). | docs/feedback-plan.md |
| 124 | A feedback screenshot has no side limit in pixels; only the file size limit applies (user, 2026-12-12). | docs/feedback-plan.md, docs/deployment.md |
| 125 | The privacy text does not promise a fixed deletion time for the feedback address codes or the hourly device counts; it says they are removed when the next report arrives. No code change (user, 2026-12-12). | src/components/legal-text.ts |
| 126 | The Feedback dialog's new rows keep the wording as built: "Screenshot" with the picture under it, and "Save" with "Profile" or "Profile, run" (user, 2026-12-12). | docs/feedback-plan.md |
| 127 | When a report is sent but its files could not be stored, the player is not told: the dialog shows the normal Sent screen; the issue itself says the files could not be stored (user, 2026-12-12). | docs/feedback-plan.md |
| 128 | On phones (upright, narrow) the screenshot shows as a small thumbnail beside the row title, so Send stays in view without scrolling (user, 2026-12-12). | docs/feedback-plan.md |
| 129 | On the menu the screenshot stays as decision 5 says: whatever canvas is on screen (the particle background) (user, 2026-12-12). | docs/feedback-plan.md |
| 130 | The game details always list which files were left out of a report and why, also when no file is sent at all (user, 2026-12-12). | docs/feedback-plan.md |
| 131 | On phones the 40 px screenshot thumbnail stays; the small scroll needed to reach Send on short phones (about 28 px at 390 x 844) is accepted (user, 2026-12-12). | docs/feedback-plan.md |
| 132 | Each captured error message is cut at 500 characters; the oldest errors are still dropped while the game details are over the backend's limit (user, 2026-12-12). | docs/feedback-plan.md |
| 133 | Captured error messages are not scrubbed: they go as they are (user, 2026-12-12). | docs/feedback-plan.md |
| 134 | A report with files waits up to 60 seconds for the answer; a text-only report stays at 20 seconds (user, 2026-12-12). | docs/feedback-plan.md |
| 135 | The Turnstile bot check starts when the Feedback dialog opens and, when it asks for a click, shows on the form screen above the Cancel and Send buttons. A send that waits for that click does not time out (user, 2026-12-13). | docs/feedback-plan.md |
| 136 | While a report is being sent, the Send button is disabled and shows a circular loader in place of its text (user, 2026-12-13). | docs/feedback-plan.md |
