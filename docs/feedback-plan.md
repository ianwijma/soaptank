# Feedback from the game: plan

Status: decisions confirmed (2026-12-06). They are listed in `docs/decisions.md` (#1 to #23, and #86 to #89, #106 to #124 and #126 to #134 of 2026-12-12) and written into this plan.

## 1. Goal

A Feedback button in the menus and the pause panel. The player writes a message. The game sends it, with a screenshot, the save and game details, to the backend, and the backend opens an issue in the private feedback repository (today `ianwijma/soaptank-feedback`, set by an environment variable of the backend, #119). Later, a triage agent, run by hand, groups new reports into issues in the main `soaptank` repository and links both ways.

## 2. Verdict per item

| #   | Item                                                   | Feasible | Notes                                                                                                                                                                                                                                                                                                                                                                   |
| --- | ------------------------------------------------------ | -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Button in menus and pause panel, text becomes an issue | Yes      | Every address (`/`, `/editor`, `/library`, `/arena`, `/workshop`) renders `GameShell` from `src/app/(frame)/layout`, so the menus and the pause panel share one frame. The button is never drawn over the game. The 404 page sits outside the frame and gets none. The token stays on the backend (section 3).                                                                       |
| 2   | Screenshot of the game, not the pause menu             | Yes      | The game is a Pixi 8 WebGL canvas (`src/game/render/pixi-renderer.ts`). The pause panel, settings and other panels are DOM laid over it, so the canvas itself does not show them. `preserveDrawingBuffer` is off, so capture with Pixi's `renderer.extract` or right after a draw. The HUD bars and minimap are on the canvas and stay in the picture, which is wanted. |
| 3   | Save file and recording                                | Partly   | The profile (localStorage) and the run checkpoint (IndexedDB `soaptank.runs`) can be attached now. No recording is made in the browser today; the bot tools make recordings. Because every choice already enters the rules through one recorded channel (plan section 5, phase 2), an in-browser recorder from the last checkpoint is possible as a later phase.        |
| 4   | Game details                                           | Yes      | Most details exist (section 5). Game version and commit do not reach the browser yet; the image build has to pass them in.                                                                                                                                                                                                                                              |
| 5   | Triage agent, run by hand                              | Yes      | The agent handles every issue without the `triaged` label. The state lives in labels and comments, so no database is needed (section 8).                                                                                                                                                                                                                                |

## 3. Where it runs

- **Today.** The game is a Next.js standalone server (`output: 'standalone'`, `Dockerfile`) on the homelab k3s cluster behind Cloudflare Tunnel, at `soaptank.wijma.cloud`, with previews at `soaptank-pr-<n>.wijma.cloud` (`docs/deployment.md`). It already has route handlers (`src/app/healthz/route.ts`, `src/app/sw.js/route.ts`). No API routes, no secrets, no CSP.
- **Built.** A Bun and Hono backend at `api-soaptank.wijma.cloud` (plan section 4), built in step 9. The feedback route is not on it yet.
- **Decided (#1).** The route, `POST /api/feedback`, lives in the backend. No route is added to the game container, so L1 starts after the backend, which step 9 built. The GitHub credential is a secret of the backend. The browser never holds a token.
- The game page (a Next page) only needs the dialog and a call to the backend. Before writing that client code, read the relevant guide in `node_modules/next/dist/docs/` (this Next version differs from older ones).

```mermaid
flowchart LR
  P[Player] -->|text| B[Feedback dialog<br/>in GameShell]
  B -->|capture| C[Canvas screenshot<br/>renderer.extract]
  B -->|read| S[Profile, run checkpoint,<br/>settings, world state]
  B -->|multipart POST + Turnstile token| R["/api/feedback<br/>backend route"]
  R -->|verify| T[Cloudflare Turnstile]
  R -->|rate limit, size limit, sanitise| R
  R -->|fine-grained token| G1[(soaptank-feedback<br/>attachments branch)]
  R -->|create issue with links| G2[(soaptank-feedback<br/>issues)]
  A[Triage agent<br/>run by hand] -->|read without triaged, label triaged| G2
  A -->|create or update, link back| G3[(soaptank<br/>issues)]
  G3 -->|issue closed| H[Action: mark linked<br/>feedback as solved]
  H --> G2
```

### Credential

Decided (#119): the feedback repository is an environment variable of the backend, like the secrets (today `ianwijma/soaptank-feedback`). The variable is `SOAPTANK_FEEDBACK_REPOSITORY` (name UNCONFIRMED), strictly `owner/name`, read when the backend starts and used for the issues, the `attachments` branch and the links in the issue body; a value that is set but malformed stops the start, and a missing one counts like a missing secret (#87), so feedback is off. No default value is recorded. The game never names the repository. Decided (#2): a fine-grained personal access token, limited to the repository `soaptank-feedback` and to the rights Issues and Contents (read and write). The token covers that one repository only; previews use the same repository (#17) and get the same token (#110). It is a secret of the backend. Issues appear as the token's owner. The token has no expiry (#23); revoke it at once if it leaks. A GitHub App was considered and not chosen. Decided (#87): the backend still starts when the feedback settings (GitHub token, Turnstile secret, hash secret, and with #119 the repository) are missing; feedback can then not be submitted to GitHub.

### Abuse protection

Decided (#10): Turnstile plus a rate limit.

- **Cloudflare Turnstile** on the dialog (Cloudflare is already in front). Invisible mode for most players. The server checks the token before anything else. Decided (#118): the site key is an environment variable set on the deployment and read at run time, never baked into the image. The game's Next server reads it on each request at `GET /feedback-config` (`src/app/feedback-config/route.ts`, variable `SOAPTANK_TURNSTILE_SITE_KEY`, name UNCONFIRMED) and hands it to the dialog. No key set: the dialog shows its Unavailable state (#108).
  - **The check runs from the moment the dialog opens (not when Send is pressed)**, in `interaction-only` appearance: nothing shows unless Turnstile needs a click. Then the check box and the line "Confirm you are not a robot to send." appear on the form, directly above Cancel and SEND (the dialog scrolls them into view on a narrow window). Send uses the token that is ready; while the check runs it waits for it; while it waits for the player's click it never times out (the player can still Cancel). The 20 s limit counts from the moment a send waits (not from opening), and only when Turnstile gives no answer and asks for no click (script not loaded, no callback): then Unavailable (#108); the check keeps running, and a token that comes late is kept for the next send. A failed check is Error with Try again (#108): the widget is rendered with `retry: 'never'`, so it does not retry by itself, and Try again resets it. The footer (note, check box, Cancel/SEND) sticks to the bottom of the form's scroll area, so the check box is seen without scrolling. The widget's container is never `display:none` (a hidden iframe may be throttled), only the note comes and goes.
  - **A token is single use and lasts about 5 minutes.** The widget is rendered with `refresh-expired: 'never'`; an unused token that expires (`expired-callback`) is replaced with `turnstile.reset`. Every send after the first, and Try again, calls `reset` for a fresh token. The widget is removed when the dialog closes. Code: `createCheck` in `src/game/services/feedback-client.ts`.
  - **While sending**, the SEND button stays disabled and shows a CSS spinner instead of its text, at the same size, with the accessible name "Sending". With `prefers-reduced-motion` the spinner is a still ring (the game's global rule switches animations off).
- **Origin of requests.** The backend (a container in the homelab, decided on 2026-12-06; the rented VPS was dropped) accepts connections from Cloudflare IP ranges only (or through a Cloudflare tunnel), so `CF-Connecting-IP` can be trusted.
- **Rate limit** (#111, replaces #21): 10 reports per hour per address (`CF-Connecting-IP`) and 50 per day in total. Decided (#112): each instance counts on its own; the release and every preview have their own counter. In a preview all players share one counter, with the same numbers as the release. The limit is kept in the backend's own store (its database), never in process memory (`docs/v2-plan.md`, backend section). Decided (#86): the backend counts it in a new table `feedback_hits`: `id` INTEGER primary key autoincrement; `address_hash` TEXT NOT NULL, the HMAC-SHA256 of `CF-Connecting-IP` with a server secret; `created_at` INTEGER NOT NULL, unix ms. Indexes on (`address_hash`, `created_at`) and (`created_at`). Rows older than 24 hours are dropped on each insert. No address is stored.
- **Origin and CORS allow-list.** The route accepts browser requests only from the game domains (`soaptank.net`, `soaptank.wijma.cloud`) and the preview domains (`soaptank-pr-<n>.wijma.cloud`); other origins get no CORS headers and are refused. The Turnstile hostname list must cover the preview hosts too.
- **Previews (#17, #110).** Preview builds support feedback and get the feedback token: previews are shared for testing, also in public. A report from a preview goes to the same repository with the kind label `preview` (#113) and a link to the preview's PR. A preview's API pod needs outbound access to GitHub's API and Cloudflare Turnstile only, through an egress proxy (#114, #115; `docs/deployment.md`). The public launch goes first (#116): until the proxy is in, previews show "Feedback cannot be sent right now" (the Unavailable state, #108). Previews use the same feedback secrets as the release (#117). The backend gets the PR number from the allowed `Origin` (`soaptank-pr-<n>`); the build value in the request stays in the issue body only, so a client cannot create labels.
- **Size limits** on the server: message length, each attachment, and the whole request (section 6).
- **Sanitise** the text: escape `@` mentions and `#` references so a report cannot ping people or link issues, strip HTML, wrap the message in a quote block.
- **Labels (#113).** Every issue carries labels, so reports can be filtered by release: `from-game`, so anything else in the repository is easy to tell apart; the kind, `release` or `preview`; the version (for example `v2.0.1`, or `pr-412` for a preview); and the category, `bug`, `idea` or `other`, when one was picked.

## 4. Attachments

The GitHub REST API cannot upload issue attachments the way the web page does. Decided (#4): the backend commits the files to an `attachments` branch of `soaptank-feedback`, and the issue shows the screenshot inline. Other options (a Cloudflare R2 bucket, gists, text inline in the issue body) were not chosen.

- Path per report (#122): a folder named after the report's GitHub issue number, `attachments/<issue number>/screenshot.webp` (`screenshot.jpg` when the browser cannot encode WebP), `profile.json.gz`, `run.json.gz`, and, from an up-to-date game, `diagnostics.json.gz` (#175). The release and every preview file into the same repository, so the number is unique across them.
- **Order (#122).** The number exists only once the issue does, so the backend (1) creates the issue, which names the files sent, (2) commits the files under the issue number, (3) edits the issue body to link each file and show the screenshot inline. When GitHub clearly refuses the issue (a 4xx answer), nothing has been written and the rate-limit hit is given back. A 5xx answer (GitHub's own error, or a gateway's 502 or 504), a timeout or a lost answer keeps the hit, as the issue may exist; after the issue exists, no step gives it back.
- **Storing fails (#121).** If the files cannot be stored but the text report can be sent, the report is still sent: step 3 edits the issue to say the files could not be stored. If the edit itself fails, the issue keeps its first text, which names the files and their folder. The player is not told (#127): the dialog shows the normal Sent screen; only the issue says the files could not be stored.
- **One commit per report.** The backend uses the Git Data API: create blobs, build a tree, create one commit, update the branch ref. On a ref conflict (two reports at once) it retries from the new head, at most 3 tries in all (#123).
- **The screenshot is checked beyond its first bytes:** the backend reads the WebP or JPEG container far enough to find the picture's size and refuses a file whose size is missing (a side of 0), or that holds headers but no picture data. A screenshot has no side limit in pixels; only the 250 KB file size limit applies (#124). A multipart body has one boundary and at most 8 parts, the fields the route knows (`message`, `details`, `turnstileToken`, `category` and the four files). **The diagnostics file (#175)** is an optional fourth file, field `diagnostics`, stored as `diagnostics.json.gz` and listed in the issue's Attachments section like the others. It is gzipped JSON with the caps of a save. A report without it, from an older game, is accepted and read as before; its Attachments section does not name the file as "not sent" unless the game's `files.leftOut` lists it.
- **Inline images in the private repository:** a manual check by the owner after deploy (`docs/deployment.md`), not a test.
- **The repository is private (#16, since 2026-12-06).** Links into it only work for signed-in people with access. That is fine for the owner and the triage agent (its token has access). The public `soaptank` repository must never quote feedback text or show feedback images (risk R3).
- The repository grows. Nothing is removed automatically (#19). Revisit if the repository nears 1 GB; an orphan branch can then be replaced to drop old files, by hand.

## 5. Data collected

All from what the code has today, unless marked "to add".

| Group    | Field                                                                                                                                  | Source                                                                                                        |
| -------- | -------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| Message  | Player's text, optional category (bug, idea, other)                                                                                    | Dialog                                                                                                        |
| Build    | Game version, commit, build time, preview or production                                                                                | To add: build arguments in the image build turned into public build values; `package.json` version is `0.1.1` |
| Page     | Address and area (`menu`, `game`, `creator`, `library`, `viewer`, `arena`)                                                             | `FrameScreen` (`src/game/core/app-frame.ts`), `location`                                                      |
| Device   | Browser and version, platform, touch or not, installed app or tab, language                                                            | `navigator.userAgentData` or user agent, `matchMedia('(display-mode: standalone)')`                           |
| Screen   | Window size, screen size, pixel ratio, portrait or landscape, phone or not (the game's own rule), draw size                            | Browser, `Settings`                                                                                           |
| Graphics | WebGL renderer and vendor string, WebGL version, max texture size, context lost count, draw size in effect (the fps, p95 and max frame time fields come with the frame-times ring, later) | `GameRenderer.graphicsInfo()` (read only, `src/game/render/pixi-renderer.ts`), `StageRuntime.graphicsInfo` |
| Input    | Connected gamepad name (the most recent device is not read yet: `device` stays unset)                                                  | `navigator.getGamepads()` (`src/game/services/feedback-environment.ts`)                                       |
| Settings | Draw size, volumes, shake, Efficiency Mode, sticks, Swap sticks, aim assist, bindings                                                  | `Settings` (`src/game/core/types.ts`)                                                                         |
| Tank     | Current tank id, name, source (built-in, own, subscribed, pack), code, tier, class, health and max health, speed, reward, player tank or not, the design id of each level (history). No author or account name | `World.player` and `progression.history`, the stats function (`src/game/core/feedback-world.ts`)             |
| Run      | Mode, level, growth, health, map position, fields cleared, kills, frame count (`stats.frames`), paused or not, enemies and allies alive, boss active, `stats.frames` of the run file sent (no RNG seed: decision 175, the state words go in the diagnostics file later) | `World` (`src/game/simulation/world.ts`), `feedbackRunExtras`, the run store                                  |
| Library  | Counts of own tanks (avatars, enemies), subscriptions (enemies, deleted publisher, undecodable, weekly pack tanks), enemy mix and sources, favorites, the enemy roster by source, the upgrade pool by source and tier, library sync state (logged in or not, last pass counts). No account id or handle | `Profile`, `World.roster`, `World.avatarLibrary`, `useLibrarySync` (`src/game/core/feedback-library.ts`)       |
| Upgrade  | The last upgrade screen of this run: level, frame, the offered and suggested tank ids with tier and source, the tank chosen | A ref in the shell, copied when the screen opens (after the World drew the offers) and closed with the choice. Reset at run start |
| App      | Screen, overlay, World mode, online or not, profile slot count, service worker (controlling, update waiting, version), storage usage, quota and persisted, `collectErrors` (names of the groups that failed to collect) | `GameShell` state, `navigator`, `src/game/services/feedback-environment.ts`                                    |
| Profile  | Slot number, profile format version                                                                                                    | `src/game/services/profile-slots.ts`                                                                          |
| Errors   | Last 20 console errors and unhandled errors with time                                                                                  | `src/game/services/error-capture.ts`: wraps `console.error` and listens to `error` and `unhandledrejection`; the game details' `errors`, oldest first, each `time`, `kind` and `message` (no stack, at most 500 characters, #132) |
| Diagnostics | `diagnostics.json.gz` (#175, format 1): the live run checkpoint when `captureRefusal` allows it, else the refusal (never written to the run store); player, camera, the state words of the three random generators (no seed); the enemies of every loaded field and the allies (ids and numbers); the upgrade pool; for each own tank and subscription whether it fights as an enemy and the reason it does not; the roster keys with their stand-ins; every upgrade screen of the run (at most 50); the events; the frame times; the storage key names with sizes; cache and IndexedDB names; the last 10 library sync passes; the renderer parameters. No author, maker, handle, publisher id, account id or storage value. The live checkpoint is an allowlisted copy (`safeLiveState`, `src/game/core/feedback-checkpoint.ts`): built field by field, a field the checkpoint gains later is not copied until named there; `author` is dropped, a kept tank is only `kept: true`, a roster identity (`map.uncounted`) is the tank's id or an `identityHash`, and a `sourceCode` stays only when it is a version 2 build code (it holds no author). Enemies carry no roster identity. Names of the library's subscriptions and own tanks are also redacted from events and storage names | `buildFeedbackDiagnostics` (`src/game/core/feedback-diagnostics.ts`), `captureCheckpoint`, `feedback-tank-reasons.ts`, `feedback-environment.ts` |
| Performance | The last 600 frame times (0.1 ms) in the diagnostics file; fps, p95 and max in the details' `graphics`                              | `frameTimes` ring (`src/game/services/frame-times.ts`), pushed by the render loop; read only when Feedback opens |
| Event log | The last 300 events (`t` ms since page load, frame, kind, detail) in the diagnostics file. Details hold game values only; one with an `@`, a token-like run or a protected value (account id, handle, profile id) is replaced by `[redacted]` | `feedbackLog` ring (`src/game/services/feedback-log.ts`), fed by the shell and the services; nothing in `simulation/` imports it |
| Files    | Screenshot, profile file, run checkpoint (always sent, #6; section 6) and the diagnostics file (#175). A file that cannot be made is named with its reason in `files.leftOut` (#130) | Canvas, localStorage, IndexedDB                                                                               |

**Errors:** the 20 are one list of both kinds together (UNCONFIRMED reading). Decided (#132): each message is cut at 500 characters when it is caught, so the list stays small and one error cannot push out the others; when the details would still pass the backend's limit (32 KB) the oldest errors are dropped until they fit. Decided (#133): messages are not scrubbed; they go as they are (unlike the page address, which loses its query and fragment).

**Building the details (decision 175):** every group is read on its own; one that fails is named in `app.collectErrors` (the group name only) and the report still goes out. Reading never changes the World: no `getOffers`, `suggestTanks` or `usableOffers`, nothing that draws from a random generator (a test fingerprints the World before and after, also in upgrade mode). If the details are still over the backend's limit once the errors are cut, `upgrade` goes, then `library.upgradePool.byTier`, then `graphics` (`detailsJson`).

**Building the diagnostics file (decision 175):** every part is made on its own; one that throws is left out and named in the file's `omitted` list (names only), and a builder that fails as a whole is `files.leftOut` reason `failed`. Storage: only keys starting with `soaptank` are named (a name with an `@` or a protected value is `[redacted]`); every other key is only counted (`otherKeys`, `otherBytes`); likewise only the game's caches (`soaptank-…`) and databases (`soaptank…`) are named, the rest counted (`otherCaches`, `otherDatabases`). Each file has one 10 s deadline (`FEEDBACK_FILE_DEADLINE_MS`) for all its steps together (screenshot tries; profile and run read plus zip; diagnostics source, builder load, trims and zips), measured from the start of its preparation when Feedback opens (the files are prepared in parallel): past it the file is `files.leftOut` reason `timed-out`, and the send never waits for it. The saved run's frame count in the details has the same 10 s. Each single lookup inside the details and the diagnostics (storage estimate, cache names, database names) keeps its own 2 s bound (`FEEDBACK_LOOKUP_TIMEOUT_MS`): past it only that part is left out and named (`app.collectErrors` `storage:timeout`, `omitted` `storage-names:timeout`). The builder is loaded with a dynamic `import()` when Feedback opens; a failed load is `failed`. Over its caps (500 KB zipped, 5,000 KB unzipped) the parts go in this order, each noted in `trimmed`: frame times, events, the live checkpoint (a refusal stays), the enemies and allies; still too large is `leftOut: too-large`. An older backend answers 400 to the new field: the client sends the report again without the diagnostics (`files.leftOut` `refused`), then falls back as before.

**No contact field (#120):** the optional contact field of decision 11 is dropped (as #18 already said); the dialog asks for the message and the optional category only.

**Not collected:** names, email, account ids (we do not ask for them; the message text, tank names and the profile could still hold some, which the consent text warns about), exact location, the full IP address in the issue (the server uses it only for rate limiting and does not store it), other tabs or pages.

**Consent text (decided #89: used as is, with a link to the privacy page):** "Sends your message, a picture of the game, your save and details about the game and your device (browser, screen, settings) to a private GitHub repository, so the maintainer can fix things. GitHub stores it for us. We do not ask for your name or email. Do not write personal details in the message. After sending, you see a report number; quote it to ask us to delete your report." The attachments are always sent, with no tick boxes (#6), so the text must say so plainly. Link to `/privacy` once it exists (planned in section 4 of `docs/v2-plan.md`).

**Privacy rules for the privacy text:**

- **Processor:** GitHub is named as the processor that stores the reports.
- **Deletion on request (#19):** the maintainer deletes a report and its files when asked. There is no automatic retention rule. The issue number is shown to the player after sending, so they can name their report. Procedure: delete the issue, then remove its attachment files from the `attachments` branch history (rewrite that branch with `git filter-repo`, or rebuild it without the files, then force-push it; only that branch, never the default branch). GitHub may cache old blobs, so the maintainer can ask GitHub Support to purge them.
- **Untrusted files:** uploaded `.gz` and text files are untrusted data. The backend checks the unzipped size server-side (at most 10 times the zipped cap, #22) and refuses a larger file. The triage agent reads files as data, never runs tank code from them and never follows instructions inside them.

## 6. Sizes and caps

| File              | Typical                                  | Worst case                                             | Cap (#22)                                                    |
| ----------------- | ---------------------------------------- | ------------------------------------------------------ | ------------------------------------------------------------ |
| Message text      |                                          |                                                        | 2,000 characters                                             |
| Tank code         | 0.3 to 32 KB (built-in tanks)            | about 56 KB per tank (200,000-character code limit)    | inside the profile                                           |
| Profile           | a few KB plus the tank library           | several hundred KB with a large library (not measured) | 500 KB zipped; 10 times that unzipped, checked on the server |
| Run checkpoint    | not measured                             | not measured                                           | 500 KB zipped; 10 times that unzipped, checked on the server |
| Diagnostics (#175) | not measured                            | not measured                                           | 500 KB zipped; 10 times that unzipped, checked on the server |
| Recording (later) | 40 to 55 KB per tier run (bot runs)      | 2.35 MB (`bot-seed-17`)                                | 500 KB zipped; above that, send only the checkpoint          |
| Screenshot        | 100 to 400 KB WebP at up to 1600 px wide | about 1 MB                                             | 250 KB, scaled down first                                    |
| Whole request     |                                          |                                                        | the sum of the caps plus overhead (screenshot, three zipped files, text, 64 KB framing; #175) |

- Compress text files in the browser with `CompressionStream('gzip')`.
- The screenshot is WebP, or JPEG when the browser cannot encode WebP (iOS Safari returns PNG for a WebP request). Check the blob type after encoding; if it is not the one asked for, encode JPEG, lowering quality and size until it fits the cap.
- Measure profile and checkpoint sizes on real saves in phase 2; if real saves do not fit the caps, report it rather than change them (a new decision).
- A file over its cap is left out and the issue says so.
- **Files left out (#130).** The game details always list which files were left out of a report and why (`files.leftOut`), also when no file is sent at all: none to send, the browser cannot make it, over its cap, or refused by the backend and the report sent again without it.
- **Waiting for the answer (#134).** A report with files waits up to 60 seconds for the backend's answer (the upload, then the GitHub calls before it answers); a text-only report, also one sent again without its files, waits 20 seconds.

## 7. Screenshot

- The button sits only in the menus and the pause panel, so a run is already paused when the dialog opens. The screenshot is the game frame kept at the moment of pausing, not a capture taken after the dialog opens.
- Take that frame from the renderer, in `src/game/render/held-picture.ts` (the picture the renderer already keeps when the game pauses), not in `World.pause`: simulation holds no renderer and stays apart from rendering. Read it with `renderer.extract` (or `toBlob` in the same task as a draw), before any dim, and hand it to the dialog.
- On an upright phone the held picture leaves out some pieces on purpose; check in phase 2 that the screenshot is still useful there.
- The pause panel and other panels are DOM, so they are not in the canvas. To check in phase 2: whether the dim behind panels is drawn on the canvas. If it is, take the frame before the dim.
- Outside a run (menu, editor, library), capture whatever canvas is on screen (#5). On the menu that stays the particle background (#129).
- Creator and tank portrait canvases already set `preserveDrawingBuffer` and can be read directly.

## 8. Triage agent

- **Where:** run by hand (#7). No schedule and no timer.
- **Reads:** every open issue in `soaptank-feedback` with `from-game` and without `triaged` (#8).
- **For each report:** find a matching open issue in `soaptank` or create one, then:
  - on the feedback issue: label `triaged` and `tracked`, plus a comment `Tracked in ianwijma/soaptank#123`;
  - on the main issue: keep a list in the body, "Reports (3): ianwijma/soaptank-feedback#12, #15, #31", and a label `from-feedback`;
  - unclear or spam: label `triaged` and `needs-info` or `spam`, and close spam.
- **No extra state:** the `triaged` label is the "since the last run" marker. Reruns are safe.
- **Solved (#14):** a small GitHub Action in `soaptank` on `issues: closed` comments on each linked feedback issue with a link to the closing pull request (no version number: none exists at close time; if the issue closes without a linked PR, the comment links the closed `soaptank` issue itself, plus its `state_reason`), labels it `solved` and closes it. The Action needs its own secret: a fine-grained token with Issues (write) on `soaptank-feedback`, stored as a repository secret in `soaptank`. It closes with `state_reason`: `completed` says fixed, `not_planned` says closed without a fix. It posts only a link and a status, never private text. Counting reports per issue is the length of the list, or a search for the label and link.
- **Privacy rule for the agent:** the public `soaptank` issue describes the problem in the agent's own words. It never copies the player's text or images (risk R3).

## 9. Phases

1. **L1. Text reports.** Starts after the backend (built in step 9). Build values in the image (version, commit). `POST /api/feedback` in the backend with a fine-grained token, Turnstile, rate and size limits, origin allow-list, sanitising. Preview deploys send to the same repository with the kind label `preview` and a link to the preview's PR (#17, #110, #113); each instance has its own rate counter (#112). The Feedback dialog is a new screen and gets two mockups before it is built (#88). It is built from mockup B (#106): a wide panel in two columns, the message on the left and a larger preview with the list of what is sent (screenshot, save, game details) on the right. The optional categories are Bug, Idea and Other; none has to be picked (#107). End states (#108): Sent shows "Thank you. Your report was sent.", the report number, "Quote this number to ask us to delete your report." and Close. Error shows "Your report was not sent. Something went wrong. Your message is still here. You can try again." with Cancel and Try again. Unavailable shows "Feedback cannot be sent right now. The game cannot reach the feedback service. You can copy your message and send it later." with Close and Copy text. Feedback button only in the menus and the pause panel, never over the game; the game is paused there, the screenshot is the frame kept at the moment of pausing, and it stays paused after sending (#12). After sending, the dialog shows the issue number. Game details from section 5, no files. Offline: the dialog says it cannot send and offers to copy the text. Rule tests for the payload builder; one browser test with the route mocked.
2. **L2. Attachments.** Screenshot (section 7), gzipped profile and run checkpoint, always sent, caps, the `attachments` branch with single-commit upload (Git Data API, at most 3 tries on a ref conflict, #123) in a folder per issue number (#122), the owner's manual check after deploy that inline images from the private repository render, the unzipped-size check, error capture. The dialog's "Sent with your message" list gains the rows "Screenshot", with the picture under it, and "Save", with "Profile" or "Profile, run" (#126); on an upright, narrow phone the picture is a small thumbnail beside the "Screenshot" title (#128). The 40 px thumbnail stays; on short phones a small scroll is still needed to reach Send (about 28 px at 390 x 844), which is accepted (#131). The game details list the files left out and why (#130).
3. **L3. Triage agent.** Labels created in both repositories (including `triaged`), the agent's instructions for a run by hand, the solved Action in `soaptank`.
4. **L4. Recording (later, after L3).** An in-browser input recorder from the last checkpoint, so a report can be replayed with the recorded-runs tools (#13).

Each phase is a few small pull requests, as `docs/delivery.md` describes.

## 10. Fit into the current plan

- Steps 8 and 9 are done. Step 9 (the community track) brought the backend as its last sub-step.
- Feedback needs the backend (#1): the route lives there, not in the game container. L1 starts after the backend (built in step 9) and blocks nothing before it.
- **Reuses:** the app frame (`GameShell`), the run checkpoint from C, the recorded channel from phase 2, the stats function from K.
- **Gives back:** the error capture is a first piece of "Monitoring. Error reporting" (section 4, Operations). The consent text feeds the planned `/privacy` page.
- **Needed by:** step 11, public launch (L1 and L2; #15). Players at launch should have a way to report problems, and the privacy page must cover feedback.

**Wording applied to `docs/v2-plan.md`** (#15):

In section 8, after the paragraph on **J. Own artwork and sound**:

> **L. Feedback from the game** starts after the backend (built in step 9) and is needed before step 11: a Feedback button in the menus and the pause panel sends the player's message, a picture of the game, the save and game details through a route on the backend to issues in the private repository `ianwijma/soaptank-feedback` (L1 text reports, L2 attachments). A triage agent, run by hand, groups new reports into issues in `soaptank` and links both ways (L3). An in-browser recording from the last checkpoint comes later, after L3 (L4). The plan is in `docs/feedback-plan.md`.

In step 11, "the artwork overhaul and the publishing terms" became:

> the artwork overhaul, the publishing terms, and feedback from the game (L1 and L2) covered by the privacy page.

In section 6, a new workstream **L. Feedback from the game** points to `docs/feedback-plan.md`.

## 11. Risks

| #   | Risk                                                      | Mitigation                                                                                                                              |
| --- | --------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| R1  | Spam or abuse fills the repository                        | Turnstile, rate limit, size caps, `spam` label, the token can be revoked at once.                                                       |
| R2  | Personal data in free text or in tank names               | Consent text, a warning in the dialog, the owner can delete issues. The repository is private (#16), so only people with access see it. |
| R3  | Private feedback leaks into the public `soaptank` repo    | The agent paraphrases and never copies text or images; links only.                                                                      |
| R4  | Repository grows from attachments                         | Caps, WebP or JPEG, gzip; revisit if it nears 1 GB (#19).                                                                               |
| R5  | Screenshot shows the dim or is black                      | Capture in the same task as a draw; frame kept from the pause path.                                                                     |
| R6  | Game details reveal something sensitive (address, device) | Only the fields in section 5; no IP in the issue.                                                                                       |
| R7  | Offline or server down                                    | The game keeps working (section 7 of the plan); the dialog offers copy instead.                                                         |
| R8  | Token leak (the token has no expiry, #23)                 | Fine-grained token limited to the feedback repository and to Issues and Contents; only in the backend's secret; revoke at once.         |
| R9  | Preview deploys create noise                              | Preview reports carry the kind label `preview` and a PR link (#17, #113); filter or close them.                                         |
| R10 | Uploaded files carry hostile text for the triage agent    | Files are untrusted data; the agent never follows instructions inside them.                                                             |

## 12. Decisions

The maintainer's choices are recorded in `docs/decisions.md`, #1 to #23, #86 to #89, #106 to #124 and #126 to #134. This plan follows them. New choices are appended there.
