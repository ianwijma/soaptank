# Decisions

Append only. Feedback items refer to `docs/feedback-plan.md` section 12.

| #   | Decision                                                                                                                                       | Written into                           |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------- |
| 1   | Feedback route waits for the backend (step 9); no route in the game container.                                                                    | docs/feedback-plan.md, docs/v2-plan.md |
| 2   | GitHub credential: fine-grained token, limited to `soaptank-feedback`.                                                                         | docs/feedback-plan.md                  |
| 3   | Feedback button only in menus and the pause panel, never over the game.                                                                        | docs/feedback-plan.md                  |
| 4   | Attachments live on an `attachments` branch in `soaptank-feedback` and show inline in the issue.                                               | docs/feedback-plan.md                  |
| 5   | Outside a run, screenshot whatever canvas is on screen.                                                                                        | docs/feedback-plan.md                  |
| 6   | Attachments are always sent; no tick boxes.                                                                                                    | docs/feedback-plan.md                  |
| 7   | Triage agent is run by hand.                                                                                                                   | docs/feedback-plan.md                  |
| 8   | Triage handles every issue without a `triaged` label; no fixed schedule.                                                                       | docs/feedback-plan.md                  |
| 9   | Preview deploys send reports to a separate test repository.                                                                                    | docs/feedback-plan.md                  |
| 10  | Anti-spam: Turnstile plus rate limit.                                                                                                          | docs/feedback-plan.md                  |
| 11  | Optional free-text contact field, with a note on how it is used.                                                                               | docs/feedback-plan.md                  |
| 12  | Opening the dialog pauses a run (screenshot first); it stays paused after sending.                                                             | docs/feedback-plan.md                  |
| 13  | Recording (L4) comes later, after L3.                                                                                                          | docs/feedback-plan.md                  |
| 14  | A GitHub Action in `soaptank` updates linked feedback issues when an issue closes.                                                             | docs/feedback-plan.md                  |
| 15  | Add workstream L to `docs/v2-plan.md`; L starts after 9.5 and is needed before step 11.                                                        | docs/v2-plan.md                        |
| 16  | `soaptank-feedback` made private on 2026-12-06.                                                                                                | docs/feedback-plan.md                  |
| 17  | Replaces #9: previews send to `soaptank-feedback` too, with a `preview` label and a link to the preview's PR. One token, one repo (#2 stands). | docs/feedback-plan.md                  |
| 18  | Replaces #11: no contact field. Reports hold the message and game details only (list in plan section 5).                                       | docs/feedback-plan.md                  |
| 19  | No retention rule: reports and attachments are kept; revisit if the repo nears 1 GB.                                                           | docs/feedback-plan.md                  |
| 20  | No age line in the privacy text.                                                                                                               | docs/feedback-plan.md                  |
| 21  | Rate limit: 2 reports per hour per IP, 20 per day in total.                                                                                    | docs/feedback-plan.md                  |
| 22  | Caps: screenshot 250 KB, each save 500 KB zipped, text 2,000 characters.                                                                       | docs/feedback-plan.md                  |
| 23  | Feedback token has no expiry.                                                                                                                  | docs/feedback-plan.md                  |
