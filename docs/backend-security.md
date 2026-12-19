# Backend security design

**State: approved by the maintainer on 2026-12-07.** The maintainer answered the 13 open choices, the four follow-up points (N1 to N4), two points on reading the report (a banned player's rights, a banned player's use counts) and the last two gaps (reports of a returning account, the numbers of the two per-address limits) on 2026-12-07 (table "Decided on 2026-12-07" at the end), and then approved the document with those answers written in. It is built in step 9: the paragraphs marked "As built" describe the code in `server/`, and where a sentence differs from the code, the code and the decisions of the plan win. This works out the security list of the plan ([v2-plan.md](v2-plan.md), section 4, "Security") for the backend as decided on 2026-12-06: a second container in the homelab k3s cluster, behind Cloudflare, at `api-soaptank.wijma.cloud`. The game is at `soaptank.wijma.cloud` and is released there. Some points are deferred to later steps or not stated yet; they are listed under "Open points", and what is still unconfirmed under "Readings to confirm". Numbers marked UNCONFIRMED are starting values picked by the work, as decided on 2026-12-06 (plan, section 2, "Limit numbers"), or readings of an answer that the maintainer has not confirmed.

## The setup in one table

| Piece | Where |
| --- | --- |
| Game (static files) | `https://soaptank.wijma.cloud`, also the release address |
| API | `https://api-soaptank.wijma.cloud` |
| PR previews of the game | `https://soaptank-pr-<n>.wijma.cloud` |
| PR preview of the API | `https://api-soaptank-pr-<n>.wijma.cloud`: its own empty database, started with `SOAPTANK_NO_LOGIN=true` and `SOAPTANK_BEHIND_CLOUDFLARE=true` (no login, no production secrets; only the three feedback secrets, of which the GitHub token and the hash secret are the preview's own and the Turnstile secret is shared with the release, decisions 199 and 193), outbound traffic only to DNS and the egress proxy (section 8), and only Traefik may reach it (NetworkPolicy). Deleted with the preview ([deployment.md](deployment.md), "Preview deployments") |
| Path into the cluster | Cloudflare edge, then the Cloudflare Tunnel, then Traefik's `public` entrypoint, then an Ingress, then the API pod |
| Data | One SQLite file on a persistent volume |
| Login | Discord, scope `identify` only |

The domain `soaptank.net` is not owned and no move to another domain is planned (decided 2026-12-07).

What needs a login (plan, workstream G, "Data"): publishing, reporting, the account library, moderation and account deletion. Browsing, subscribing, playing and use counts need none. The game stays fully playable when the API is down.

## 1. Discord login

The login runs on the API host. The game only links to it.

1. The game sends the player to `https://<api host>/auth/discord/start?return=<area>`.
2. The API makes a random `state` (32 bytes). It stores it with a 10-minute expiry and the return area. It sets it in a login cookie (see section 2) and redirects to Discord's authorize page with `response_type=code`, `scope=identify`, the `state` and the fixed redirect address.
3. Discord sends the player back to `https://<api host>/auth/discord/callback?code=…&state=…`.
4. The API accepts the callback only if the `state` in the address equals the one in the login cookie, is in the store, is not expired and was not used before. It then deletes it. Anything else ends with an error page and no session.
5. The API swaps the `code` for a Discord token, server to server, with the client secret. It reads the Discord user id, the display name and the two-step flag (`mfa_enabled`) once, and drops the token. The Discord token is never stored and never reaches the browser.
6. The API finds or creates the account (a returning, soft-deleted account is found by its Discord id, section 9), starts a session (section 2) and redirects to the game.

Further rules:

- **Forged login responses** (login CSRF, where an attacker logs a victim into the attacker's account) are stopped by step 4: a `state` is bound to the browser that started the login.
- **PKCE.** Used, with method `S256`, on top of the client secret. Checked in BE5: Discord's OAuth2 documentation accepts PKCE with `S256` for the authorization code flow. The verifier is kept with the `state` in the login table for its 10 minutes and sent only in the token call.
- **Redirect address.** One exact address per API host, registered in the Discord application. No wildcard.
- **No open redirect.** `return` must start with a single `/` and match a strict pattern of the game's known areas (`/`, `/editor`, `/library`, `/arena`, `/workshop/...`, `/moderation`). The target is built as a URL object from the configured game origin and that path, never by joining text, and its origin is checked to equal the game origin. Anything else (a full URL, `//host`, `@host`, `\`) falls back to `/`.
- **Stored from Discord:** the user id, and a yes/no for two-step login on the session row (needed for the moderator check, section 4). Not the Discord name, avatar or e-mail (plan: "store as little Discord data as possible"). The public name is the handle the player picks at first publish.
- **The display name is used once and not stored** (decided 2026-12-07). It becomes the `<username>` in the placeholder names of imported tanks (`<username> tank 1`, plan G "Library") at import and is dropped after that. How it gets from the login to the import without being written to the database or a log (BE5, **UNCONFIRMED** reading of "worked out in BE5"): the API sends the player back to the game with the name in the **fragment** of the address (`/…#soaptank-login-name=<encoded name>`, `global_name` or else `username`, control characters removed, cut at 64 characters). A fragment is read by the page only and never sent to a server, so it is in no log and no table of the API. The game reads it once, uses it for the import and removes it from the address. If Discord gives no name, there is no fragment. Anyone can write that fragment into a link by hand, so the game treats it as unauthenticated plain text: it takes it only right after a login it just made, shows it only as text (never as markup) and never trusts it for anything but the placeholder name. The cleaning (control, private-use and direction-changing characters out, joined emoji kept) is for the name Discord gave, not a guarantee about the fragment.
- **Error pages** on the API host never echo a query value (such as Discord's `error_description`). They show a fixed text.

## 2. Cookies and sessions

Two cookies, both set by the API host and bound to it alone.

| Cookie | Holds | Flags | Lifetime |
| --- | --- | --- | --- |
| `__Host-soaptank_session` | A random session id (32 bytes) | `HttpOnly`, `Secure`, `Path=/`, `SameSite=Lax`, no `Domain` | 30 days, extended on every use, no hard upper limit (decision 226, 2026-12-10) |
| `__Host-soaptank_login` | The login `state` | `HttpOnly`, `Secure`, `Path=/`, `SameSite=Lax`, no `Domain` | 10 minutes, deleted at the callback |

- **`__Host-` prefix.** The browser then refuses the cookie unless it is `Secure`, has `Path=/` and no `Domain`. So the cookie belongs to the API host only, and no other `*.wijma.cloud` host can set or overwrite it ("cookie tossing").
- **Why `Lax` for the login cookie.** Discord's return is a top-level navigation from another site. A `Strict` cookie would not come along.
- **Why `Lax`, not `Strict`, for the session.** The session is set at the end of a redirect chain that began on `discord.com`, and players often arrive at the game from a link in Discord. Some browsers (Safari) then treat the game page's first calls as cross-site and leave a `Strict` cookie off: the player would look logged out right after logging in. `Lax` still keeps the cookie off every call and form post that another site makes in the background. Forged requests are stopped by the checks of section 3, not by `SameSite`.
- **How long a session lasts.** 30 days, and each use moves the end 30 days on, "as a lot of sites do" (decided 2026-12-07). A session that is not used for 30 days ends; one that is used keeps going. The maintainer was unsure about a hard upper limit ("maybe with no limit, I don't know"); decision 226 (2026-12-10) confirmed that there is none: a session that is used keeps being extended, with no maximum age. A lost device is then cut off only by 30 days of not being used, "log out everywhere" or the owner ending the session. For moderators and the owner there is a shorter limit on their powers (not on the session): they must log in again at least every 7 days (decided 2026-12-07, section 4).
- **The server keeps sessions.** A table row per session: a hash (SHA-256) of the id, the account, created (the time of the login), last seen, expires, the two-step flag. Only the hash is stored, so a copied database or backup holds no usable sessions.
- **Revocation.** Removing the row ends the session at once, because every request looks it up.
  - Log out (`POST /auth/logout`) removes the current session.
  - "Log out everywhere" removes all of an account's sessions.
  - The owner can remove all sessions of any account (an account taken over).
  - Account deletion (soft delete, section 9) removes them all.
  - A ban does not end sessions: a banned player may still browse, subscribe, play, keep a library, log out and delete the account (decided 2026-12-07, section 4; the plan's ban scope is G "Bans and appeals" and decision 15).
- **Role changes act at once.** Roles are read from the database on every request, never kept in the cookie.

## 3. Two hosts: what it means

The game and the API are different **origins** (different hosts) but the same **site** (same registrable domain): `wijma.cloud`.

| Topic | What follows |
| --- | --- |
| Cookies | The session cookie lives on the API host only. The game never sees it (`HttpOnly`). The game's calls send it with `credentials: 'include'`. Because the two hosts are same-site, browsers that block third-party cookies (Safari, Firefox) still send it. |
| CORS for calls with a login | The API answers with `Access-Control-Allow-Origin` set to the exact game origin from its configuration, and `Access-Control-Allow-Credentials: true`. Never `*`, never a reflected `Origin`, never a pattern like `*.wijma.cloud`. Preflight allows only the methods and headers the game uses. |
| CORS for public reads | Open to any site, without a cookie (decided 2026-12-07): `Access-Control-Allow-Origin: *`, no `Allow-Credentials`. The game fetches these routes without credentials (section 7), so no cookie goes along. The data is public anyway, and previews can read the workshop. (An exact allow-list would not work behind Cloudflare's cache: it ignores `Vary: Origin`, so one origin's answer would be served to another.) |
| Forged requests (CSRF) | See below. |
| PR previews | `soaptank-pr-<n>.wijma.cloud` is the same site as the game and runs a pull request's code. It is never in the production allow-list. Previews have no login and read public data only, from the production API (decided 2026-12-07). No production secret or session is ever near a pull request's code. |

**Forged requests.** Same-site means `SameSite` alone does not protect: every `*.wijma.cloud` host, the previews and the maintainer's other homelab services included, counts as the same site. So every request that changes something must pass all three checks:

1. **Method.** Changes use `POST`, `PUT`, `PATCH` or `DELETE`. A `GET` never changes anything.
2. **Origin.** The `Origin` header must equal the configured game origin exactly. A missing `Origin` is refused on these routes.
3. **Content type.** The body must be `application/json`. That makes the browser ask first (preflight), and the CORS rules above refuse every other origin.

No CSRF token is needed on top: with the exact origin check and the forced preflight, another page cannot send a change with the player's cookie. The session cookie's `SameSite=Lax` adds a layer against other sites (not against sibling hosts).

**Scripts on the game page.** `HttpOnly` keeps a script from reading the cookie, but a script that runs on the game origin can still make logged-in calls. So the game must not run foreign scripts: a Content Security Policy on the game (scripts from its own origin only, `connect-src` its own origin and the API), and names and notes always shown as text. API answers send `Content-Security-Policy: default-src 'none'; frame-ancestors 'none'` and `X-Content-Type-Options: nosniff`.

**Cookie bombing.** A sibling `*.wijma.cloud` host can set many large cookies on `.wijma.cloud`; the browser then sends headers too large and the API refuses them. The `__Host-` prefix does not stop this. It only blocks a player, it steals nothing. Accepted, for as long as the game and API live under `wijma.cloud`.

**No domain move.** `soaptank.net` is not owned, and the game stays at `soaptank.wijma.cloud` at release. A later move to another domain is not planned (decided 2026-12-07); if it ever is, it is a change of its own, with its own CORS allow-list, redirect address and Cloudflare rules.

## 4. Roles and permissions

Three roles. The server works out the role on every request from the session, then checks it before any change.

| Role | Who | How it is given |
| --- | --- | --- |
| Player | Any logged-in account | By logging in |
| Moderator | Accounts the owner appoints | A database row, set by the owner |
| Owner | The maintainer, one account | The Discord user id in the environment variable `SOAPTANK_OWNER_DISCORD_ID`. Not a database row, so a database change cannot make an owner |

Moderator and owner powers also need two-step login on and a login in the last 7 days (below); otherwise the account acts as a player.

A ban is a mark on an account, not a role. A banned player may only browse, subscribe, play, own a library, log out and delete their own account (decided 2026-12-07). They cannot pick a handle, publish, rename or hide a tank, or report. The mark stays on the account when the account is soft-deleted and returns, and survives erasure because an account erased while it had a ban keeps its plain Discord id (decision 167, section 9).

| Action | Player | Banned player | Moderator | Owner |
| --- | --- | --- | --- | --- |
| Browse, subscribe, play (no login) | yes | yes | yes | yes |
| Send use counts (no login) | yes | left out if logged in; a logged-out one is not recognised (UNCONFIRMED) | yes | yes |
| Pick a handle (once, at first publish) | yes | no | yes | yes |
| Publish a tank or a new version of **own** tank | yes | no | yes | yes |
| Rename **own** tank, hide **own** tank from own publisher page | yes | no | yes | yes |
| Account library: read and change **own** | yes | yes | yes | yes |
| Report a tank | yes | no | yes | yes |
| Log out, log out everywhere, delete **own** account | yes | yes | yes | yes |
| See the report queue, confirm a report (removes the tank) | no | no | yes | yes |
| Ban and unban | no | no | yes | yes |
| Appoint and remove moderators | no | no | no | yes |
| Restore a removed tank, undo a moderator's actions in a period | no | no | no | yes |
| See a removed tank | no | no | no | yes |
| End all sessions of another account | no | no | no | yes |
| Erase an account on request (wipe its Discord id) | no | no | no | yes |
| Read and change the server settings (publishes a day, tanks per tier of a pack) | no | no | no | yes |

Rules that hold everywhere:

- "Own" is checked against the account in the session, never against an id or author name in the request. Authorship comes from the account, never from the tank (plan G).
- A moderator cannot act on the owner, on another moderator or on their own account (proposed; the plan gives only the owner power over moderators).
- Moderators and the owner must have Discord two-step login on before they can use their powers (decided 2026-12-07). Without it they act as a player. The yes/no is read from Discord at login and kept on the session row (section 1).
- **Moderators and the owner must also log in again at least every 7 days** to keep their powers (decided 2026-12-07). The server allows a power only when the session's login time (its `created`) is less than 7 days old, together with the two-step flag read at that login. After 7 days the same session still works, but as a player: browse, publish, report and the library go on as usual, and the moderator or owner powers are refused until they log in again. Logging in again is the ordinary Discord login (section 1) and reads the two-step flag again. So the flag a power relies on is never more than 7 days old, even though the session itself lasts as long as it is used. The 7 days are decided (decision 83); they are counted from the login, not from last use. Implementation note, not decided: the game should tell a moderator or the owner that their powers have paused and offer the login.
- **The owner's account and a moderator's cannot be deleted by their holder** (decision 220, 2026-12-10). The "delete own account" cell of the matrix holds for players and banned players; for the owner and a moderator it is refused (`POST /me/delete-account`, below), and log out stays. The owner's account is never deleted from the game; a moderator is un-appointed by the owner first.
- Moderators and the owner may ban and unban (decided 2026-12-07).
- **Use counts of a banned player** are "ideally not" counted (decided 2026-12-07). **UNCONFIRMED reading:** use counts are sent without a login, so only a banned player who is logged in can be recognised and their use reports left out; a logged-out one cannot be told apart from anyone else.
- Every moderator and owner action is written to the moderation log: who, what, which tank or account, when (plan G).
- The permission matrix above is the test matrix for BE6: each row is tried with each role, and the "no" cells must be refused.

**As built (BE6, `server/src/permissions.ts`).** The matrix is one table in the code, and a test reads the table of this section and fails if a row or a cell differs, so neither can change alone. The role is worked out on every request from the account row (read from the database each time, so taking a moderator's role away works at the next request), the environment and the session. A route that changes something puts `requireAction(<action>)` in front of it: 401 with no login, 403 `banned` for a banned account, 403 `powers_paused` (with `because`: `two_step_off` or `login_too_old`) when a moderator or the owner is refused only because of the two-step flag or the 7 days, else 403 `forbidden`. `GET /me/account` gives `role` (what the account acts as now), `grantedRole`, `powersPausedBecause` and `powersUntil`, so the game can offer the login again.

**UNCONFIRMED readings made here** (the document and the decision rows leave them open):

- A stored `owner` role is ignored (the owner is only the Discord id of the environment variable).
- A banned moderator is a banned player: no powers while the ban lasts.
- A ban mark on the owner's own account does not take the owner's powers away (nobody may act on the owner).
- Nobody may ban or end the sessions of their own account; the owner may act on players and moderators; a moderator on players only. A moderator whose powers are paused is still protected from other moderators.
- Both conditions failing (two-step off and a login over 7 days old) is reported as `two_step_off`.
- The names of the four `/me/account` fields.
- The owner's "end all sessions of another account" is `POST /moderation/accounts/<id>/end-sessions` (answer `{ok, ended}`). It refuses the owner's own account (they have log out everywhere). It is written to the moderation log (G15) as `sessions_ended` with the number of sessions in the note.

**As built (G14, reports and removal).** All behind a login, never cached, and a change needs the game's origin and a JSON body of at most 4 KB with only the fields below (any other field is refused).

- `POST /me/reports` `{tankId, version?, reason}`: `reason` is one of four fixed ids (offensive name or note, offensive drawing, broken or unfair tank, spam or copy; decision 132): no other value and no free text, kept true by a database trigger as well. Refused: a banned account, a tank that is removed or missing (404), the account's own tank (UNCONFIRMED reading), a second open report by the same account on the same tank, and more than 20 reports in a rolling 24 hours (`429` with `Retry-After`; UNCONFIRMED number from section 6).
- `GET /moderation/reports`: the inbox, tanks with open reports, the most recently reported first (at most 100, UNCONFIRMED). `GET /moderation/tanks/<id>`: the tank, its versions, its open reports with who filed them (`handle` is null for a deleted account), how many were handled before. A removed tank is seen by the owner only. A moderator sees only the tanks they may handle (see below): reports on the tank of the owner, of another moderator or of their own would show the reporter to someone who can do nothing about it; for those tanks the inbox leaves them out and the tank view answers 403.
- `POST /moderation/tanks/<id>/remove` `{reason}`: confirms every open report and removes the tank. The moderator's written reason (1 to 500 characters of plain text, no control, invisible or direction-changing characters, UNCONFIRMED; decision 133) is required. A tank is removed only after a report: no open report is `409`. `POST /moderation/tanks/<id>/dismiss` `{}` closes the open reports and keeps the tank. A moderator may not handle the tank of the owner, of another moderator or of their own account; the owner may handle any (UNCONFIRMED reading: otherwise a report on the owner's own tank could never be handled).
- `POST /moderation/accounts/<id>/ban` `{reason}` (reason required) and `.../unban` `{reason?}`, under the rules of "Rules that hold everywhere" above.
- Every one of these writes its entry to the moderation log in the same transaction as the change: `tank_removed` with the reason, and one `report_confirmed` or `report_dismissed` per report closed, `user_banned` with the reason, `user_unbanned`.
- A removal hides the tank from every public answer (page, version, lists) and, through `livePackEntries`, from every pack: a pack keeps its own copy for good, so the pack routes read their entries through that one function. The tank's addresses are then purged through the `CachePurge` interface (`server/src/purge.ts`); the default does nothing, and with `SOAPTANK_CLOUDFLARE_ZONE_ID` and `SOAPTANK_CLOUDFLARE_PURGE_TOKEN` set it calls Cloudflare's purge by address (`server/src/cloudflare-purge.ts`, at most 30 addresses a call; the token is set up in person, docs/deployment.md). A removal or restore purges the tank, each version, the maker's page (`/publishers/<id>`) and `/packs` with each week's pack that holds a copy (a pack is cached for a day); a deleted, returning or erased account purges its page and all of its tanks' paths. List and search addresses (`/tanks?...`, `/exists?...`) come in too many spellings and rely on their 60 seconds. A failed purge, or one that takes over 5 seconds (UNCONFIRMED), is written to the error log and does not undo the removal or hold the answer; it is also written to the data file (`purge_failures`, migration 0014) and tried again by the `purge-retry` job (`server/src/jobs/purge-retry.ts`) with a bounded backoff (a minute, doubling to an hour, 8 retries, then given up and reported; UNCONFIRMED numbers), each failed retry reported, a retry that works dropped. Details in `docs/deployment.md`, step 9. Reports are kept for good by database triggers: never deleted, and what a report says (tank, version, reporter, reason, time) never changes; only its handling is filled in or put back.

**As built (G15, the log and the owner's powers).**

- `GET /moderation/log[?tank=&publisher=&actor=&before=&limit=]` (moderators and the owner): everything, newest first (decision 135), 50 an entry page by default and 100 at most (UNCONFIRMED), `nextBefore` is the cursor. `tank` finds the entries about that tank and its reports, `publisher` those about an account, their tanks and the reports on them (the mockup's "this tank and its publisher": give both and either matches), `actor` what one account did. An entry has the actor, the target, the tank and the publisher, the written note and, once the owner has undone it, who undid it and when. Names are read when the page is asked for, so a deleted account has no handle ("deleted user"). An unknown or repeated part of the address is refused.
- The kinds of entry: `tank_removed`, `tank_restored`, `report_confirmed`, `report_dismissed`, `user_banned`, `user_unbanned`, `moderator_appointed`, `moderator_removed`, `sessions_ended`, `period_undone`, and two for the report block and one for removing a ban that come with G16. Migration 0004 made the table again to widen the check on the kinds, copying every row, id and undone mark. A change of a server setting is logged too (`setting_changed`, target type `setting`, the target id is the setting's name, the note reads "from 10 to 20"; migration 0009 widened the checks the same way), in the same transaction as the change. UNCONFIRMED: an entry is written for every successful change, also one that sets the value it already has, and moderators can read it like every other entry (decision 135).
- The owner appoints (`POST /moderation/accounts/<id>/appoint-moderator`) and removes (`.../remove-moderator`) moderators, and reads the list (`GET /moderation/moderators`). The role is read from the database on every request, so a removal ends the powers at the next request. An account that is banned or deleted is not appointed (UNCONFIRMED reading), and nobody appoints the owner or themselves.
- The owner restores one tank (`POST /moderation/tanks/<id>/restore`): it is public again and purged, the removal entry gets the undone mark, `tank_restored` is logged, and its reports stay as they were handled.
- The owner undoes what one moderator did in a period (`POST /moderation/accounts/<id>/undo-period` `{from, to}`, times in milliseconds, both ends inside the period), newest entry first: a removal puts the tank back (if that moderator's removal still stands), a confirmed or dismissed report is open again, a ban is lifted and a lifted ban is put back. Each entry gets the undone mark, one `period_undone` entry says who undid what, nothing is erased, and an entry is undone once. UNCONFIRMED reading: "everything one moderator did" is these five kinds; the owner's own actions and appointments are not undone this way. It works on a moderator whose role was removed too. Review fixes: an entry is only put back, marked and counted when its effect still stands (a ban is lifted only while it is the very ban that entry made; a lifted ban comes back only on a plain, not erased player who is not banned now, with the time of the one that was lifted; a report stays handled while its tank is removed by someone else), and nothing put back writes no `period_undone`.

**As built (G16, bans and the user view).**

- Bans have their own table (migration 0005, decision 141): one row per ban with when, who gave it, the written reason, and `ended_at`/`ended_by` once it is lifted. An account may have several over time, only one in force (a unique index). `users.banned_at` stays as the mark of the ban in force, so the login and the permission check read one column; `banAccountIn` and `unbanAccountIn` are the one place that writes both. A ban an account starts with from the kept Discord id (decision 167) is a row without a giver. The migration gave every account that was banned already a row. There is no ban key any more: the kept id is the plain Discord id in `users.ban_discord_id` (migration 0011 replaced `ban_hash`), and lifting a ban clears it on every account that carries it, and ends their rows too. An ended or removed ban keeps no id (UNCONFIRMED reading of decision 167: "a ban on record" means a ban in force). Database triggers: a ban row is never erased and only ever gets its end and its removal mark, once each.
- What a banned account may do is the matrix (decisions 15 and 86): browse, play, own a library, log out, delete its account; not publish, rename or hide, pick a handle, report, or send use counts. An ended or a removed ban takes nothing away. An appeal is a link: `GET /me/account` has `appealUrl` for a banned account only, from `SOAPTANK_APPEAL_URL` (optional, an `https://discord.gg/` link: another host stops the server at start, and the game shows no other; the default is the Soap Tank Discord server, `DEFAULT_APPEAL_URL` in `server/src/config.ts`, decision 162; `null` only when the login is off; UNCONFIRMED variable name).
- A ban that was unjustified is removed by the owner (`POST /moderation/bans/<id>/remove` `{reason?}`, decision 142; UNCONFIRMED: owner only, reason optional): it is gone from the profile, the bans list and the "banned before" chip, the row stays marked in the database, and `ban_removed` goes in the log. Removing the ban in force lifts it (and, as any lifting does, ends the ban rows of every account that carries the same kept Discord id, decision 167). An owner's undo of a moderator's period never brings a removed ban back. The log keeps the old `user_banned` and `user_unbanned` entries for everyone who may read it, with `ban_removed` beside them; they are not hidden from moderators (decision 153 settled the reading of decision 142: the removed ban is hidden only on the profile and in the chips).
- The report block (decision 136, confirmed by 138): `POST /moderation/accounts/<id>/block-reports` and `.../unblock-reports` (`{reason?}`), moderators and the owner, never on a moderator or the owner. A blocked account gets 403 `report_blocked` when it reports; it is not banned and may do everything else, and a ban is still possible. `.../dismiss-reports` closes every open report the account filed (log: one `report_dismissed` each); reports on the tanks a moderator may not handle stay open (`left` counts them). Logged as `user_report_blocked`, `user_report_unblocked`.
- `GET /moderation/users/<id>` is the view of one user (decisions 96 and 117): the account (handle `null` when deleted), the ban in force, the chips (`removedTanks`: tanks of the account with a removal the owner has not undone; `bannedBefore`: earlier bans that ended and were not removed, with the start and end of the newest), every ban not removed, the removed tanks with who and why, and the reports the account filed with the counts per outcome (100 of each shown, UNCONFIRMED). A moderator sees players only and, as in the inbox, not the reports on the tanks of the owner, of moderators or of their own.
- The name filter is `server/src/name-filter.ts` (S1): a tank name or handle that hits it is refused on the spot by `text-rules.ts`, and nothing is queued for moderators (decision 137).

**As built (G17, deleting an account).**

- `POST /me/delete-account` `{}` (any account, a banned one too; **not the owner's account and not a moderator's**, decision 220: `403 owner_cannot_delete` or `403 moderator_cannot_delete`, each with a plain `message`, and nothing changes; a moderator must be un-appointed first, and a former moderator may delete; the check is on the granted role, so a moderator whose powers are paused or who is banned is still refused (decision 235)): a soft delete of the account in the session (decision 73): handle released at once, old name kept in `kept_handle`, a private column no route returns (decision 222, replaces the "scrambled" of decision 73), Discord id moved to `kept_discord_id`, every session ended and the cookie cleared, pack credit taken off, the tanks, reports, library and ban stay. The addresses of the account's tanks are purged through `CachePurge` (a failed purge is logged and does not undo the deletion). It is not a moderator action, so it is not in the moderation log.
- A return (decisions 81 and 88) is the login with the same Discord id (`loginAccount`): the account, the old username if it is still free (else none, the person picks one at the next publish, and the pack credit follows), the tanks, the reports and the ban come back; the addresses of the tanks are purged again. The reports the account filed show the name again because they point at the account.
- Erasure on request (decisions 74 and 82): `POST /moderation/accounts/<id>/erase` `{reason?}`, the owner only (a new row of the matrix), never the owner's own account. The account is soft-deleted first if it is not yet; then the Discord id and the old username are wiped and `erased_at` is set, so it can never be returned to; an account with a ban in force keeps its plain Discord id in `ban_discord_id` first, for the ban only (decision 167, which replaced the keyed hash of decision 75); any other account loses its id. Tanks stay under "deleted user", the account row stays as an empty shell. Logged as `account_erased` (migration 0006 widens the check on the kinds, as 0004 did). The private library goes too (decision 82): `eraseAccountIn` deletes its tanks in the same transaction. The owner names the account by its internal id (the view of a user shows it).
- Finding the account by Discord id (decision 152): `POST /moderation/accounts/find-by-discord-id` `{discordId}` (digits only), the owner only (the same matrix row as erasure; moderators, players and anonymous are refused alike, whether the id exists or not). The answer is `{id}`, the internal id the user view and the erase address take, nothing more; `404 not_found` for an unknown id. It finds a live account (`discord_id`) and a soft-deleted one (`kept_discord_id`). It does **not** find an erased account: erasure wiped the Discord id, and the plain id that an erased account with a ban keeps is for the ban at login and is not searched here; there is nothing left to erase. A POST with the id in the body, so a Discord id never lands in an address. It is not written to the moderation log (decision 221, 2026-12-10, as built); the log records changes (the user view and the moderator list are not logged either), and the erasure that follows is.

**As built (G18, the account library).** `GET /me/library` (the account's private tanks, `{ tanks: [{ id, name, code, createdAt }] }`, newest first), `POST /me/library` `{ name, code }` (adds one tank: `201` with it, `400 bad_name` or `bad_code`, `409 library_full`) `PUT /me/library/<id>` `{ name, code }` (decision 168, the library sync: replaces the name and the code of one of the account's tanks, keeping its id; `createdAt` becomes the time of the change, so it means "added or last changed"; checked like `POST`; `404` for a tank that is not the account's) and `DELETE /me/library/<id>` (`404` for a tank that is not the account's). While a player is logged in the game keeps its profile and this library in step by itself (`src/game/core/library-sync.ts`, `services/library-sync.ts`): a delete is synced like a change, and a tank changed on two devices keeps the newest version when it is clearly newer, otherwise both copies (UNCONFIRMED conflict rule, `resolveConflict`). Behind a login and never cached; the account is the one in the session; allowed to a banned account too (the matrix row "Account library"). One tank a request, so a request weighs what any tank request weighs. A code is accepted when the game's reader can read it: a private tank is a draft and needs no role mark, the publish route checks it again. The name is plain text (control characters out, blanks folded, at most 100 characters, the length a profile keeps) and is never shown to anybody else, so the name filter does not apply. UNCONFIRMED: at most 200 tanks (`LIBRARY_MAX`, the number a profile keeps), the paths, and the extra `createdAt` field in `GET /me/account` (the game reads it to tell the login that made the account from a later one). The tanks stay with a soft delete and come back with the account (decision 81); `eraseAccountIn` deletes them (decision 82). A change (`POST`, `DELETE`) must carry `Content-Type: application/json` even with no body (the private guard), which the game's client sends. Accepted for now, as for `GET /me/tanks`: the list is not paged (at most 200 tanks, about 2.8 MB at the worst), and adds and deletes have no limit of their own beyond the 200-tank cap and Cloudflare's rules. **The kept mark (decisions 208 and 210, 2026-12-10, migration `0016`).** A tank kept from a removed workshop tank (decision 199) carries `kept: { maker, build }`: the maker's name as plain text (cleaned like a tank name, at most 100 characters) and the identity of the build it was kept with (32 lowercase hex characters, `partsIdentity` in the game). `POST` and `PUT` take it as an optional field and refuse any other shape with `400 bad_kept`; `GET` and the answers give it when the tank has one and leave the field out otherwise. A `PUT` without `kept` leaves the stored mark as it is, so a device that does not know the mark never takes it away. The server only carries the mark: it does not check it against the code, and **it does not refuse a publish of the same build** (decision 212, maintainer, 2026-12-10: not now, an open item for later moderation work, and moderators remove a re-publish by hand until then; decision 210 asks only the game to withhold Publish, so a client that ignores the mark can still publish the kept build). The columns `kept_maker` and `kept_build` of `library_tanks` are null for every other tank, and stay with the tank through a soft delete and go with a full erasure like the rest of the row. Tests: `server/test/library-kept.test.ts`, `server/test/kept-mark-migration.test.ts`.

**As built (account subscriptions, decision 185).** The workshop tanks a player is subscribed to, and the weekly pack they hold, are stored with the account and follow the player to other devices, as the private library does. `GET /me/subscriptions` (`{ subscriptions: [{ id, version, seenVersion, pack, changedAt }] }`, in the order the player subscribed), `PUT /me/subscriptions/<tank id>` `{ version, seenVersion, pack }` (subscribes, or replaces what the account holds of that tank in place: `201` when new, `200` otherwise; `404` for an id that is not a public tank or a version the tank does not have, with no word on which; `400 bad_version`, `bad_seen` or `bad_pack`, the pack being a real calendar day; `409 subscriptions_full`) and `DELETE /me/subscriptions/<tank id>` (`404` when the account holds no such tank). The tank is named by its workshop id (the id every public route uses), the account is the one in the session, and a field the route does not know is refused. A row is a reference, never a copy of a tank: the tank, the version held, the newest version seen (not below the held one, not above the tank's newest) and the pack date. The code, the name, the publisher and the figures are read from the workshop when the game needs them, so the account keeps no code and cannot be made to keep one, and a tank that moderation removed is not subscribed to (the same answer as a tank that never was). A tank its publisher hid still can be (decision 110). A row whose tank was removed later can no longer be changed (`404`), only deleted; the game turns a removed tank into the player's own tank at start-up (decision 199), and the sync then deletes the row, so a row of a removed tank is left only until a device that holds the tank has started (for a tank no device holds any more, the device removes the row and the tank cannot be brought back for that player: decision 216, maintainer, 2026-12-10). The request log keeps the path of every request with the account's internal id (section 9), so a `PUT` or `DELETE` here leaves "this account, this tank" in the log, which erasure does not reach; the tank ids are public, the log's retention is the log's own (decision 198, maintainer, 2026-12-09: acceptable; erasure does not reach the log, which expires on its own, and the privacy text of step 11 states it). **The held weekly pack is not a record of its own.** As on the device (`installedWeek`), it is the tanks that carry a pack date; the keep ticks of a switch are a window's choice and are not stored, only their effect: a kept tank is put with its pack date taken off, a tank that left is deleted. A tank that became a normal subscription (decisions 114, 166) is a `PUT` with `pack: null`. `changedAt` is when the row last changed (an identical `PUT` changes nothing, not even the time); the game's sync reads it as the time of the change, by the rule of the private library (UNCONFIRMED conflict rule, `resolveConflict`); a subscription is held once, so where a tank would keep both copies the account's side wins (decision 200, maintainer, 2026-12-09: as built). A device that gets a subscription it does not hold reads the tank at the held version from the public tank address (`GET /tanks/<id>/versions/<n>`), the same read the version picker makes. Behind a login and never cached; allowed to a banned account (the matrix row "Account library"); a request weighs what any small request weighs (4 KB). UNCONFIRMED: at most 200 subscriptions (`SUBSCRIPTIONS_MAX`, the number a device keeps), the paths, one tank a request, no limit of its own on writes beyond the cap and Cloudflare's rules, and the list not paged (200 rows of a few bytes). They stay with a soft delete and come back with the account; `eraseAccountIn` deletes them with the library. Table `library_subscriptions` (migration `0015`): key `(user_id, tank_id)`, keys to the account, the tank and the tank's version, a check that the seen version is not below the held one and that a pack is a date or null. The list of internal ids for making erasures again after a restore is dropped for now (decision 195; section 9, "Backups"), so nothing is asked of it here.

**As built (G19, which tanks still exist).** `GET /exists?tanks=<id>,<id>,...` (public, cached 60 seconds, open to any site) answers `{ exist: [ids], latest: { <id>: <n> }, publisher: { <id>: <publisher id> } }`: `exist` names those that name a published tank that is not removed, in the order asked, each once, so the game can tell a removed tank among what a player holds (since decision 199, 2026-12-09, the game turns such a subscription into an own tank of the player's library instead of dropping it, and nothing about the server's removal or this answer changes); `latest` gives the newest version number of each of them, the number the tank's page calls `latestVersion` (the game notes it, never marking it seen, so a subscription reads "Upgrade" without the player opening the version picker, decisions 102, 103 and 128). `latest` holds the same tanks as `exist` and nothing else about them, is the same for everyone and is cached with the rest. `publisher` gives the id of each one's publisher, the id the tank's own page calls `publisher.id` (public already, the same for everyone), so the game can fill it in on a subscription made before it kept one (audit 6, follow-up on #361) with no request of its own; a tank of a deleted account has none and is left out, as its page names no publisher (decision 73). A version is never removed or hidden on its own (a removal takes the whole tank), so the number and the version list cannot disagree. A hidden tank and a tank of a deleted account still exist. A removed tank and an unknown id look the same. Up to 100 ids a request (UNCONFIRMED), any other query part is refused.

## 5. Input checks

The server never trusts what a browser sends (plan G, "Stats").

- **Shared code.** The server decodes and checks a tank with the same code the game uses: the tank code reader and its validation (workstream D), and `tankStats` for tier, health, speed, reward and difficulty. A tier or stat sent by the browser is ignored; the server works it out.
- **Every route that takes a tank** applies the same limits, not only routes that draw: code size, part count (today's validation reads at most 400 parts) and number ranges (positions, scale 25 to 300 %, hit size 100 to 500 %, rotation). A tank that fails is refused whole, never trimmed.
- **Size before parsing.** Each route has a body size cap, checked before the body is read (as built, UNCONFIRMED: for a route that carries a tank, the longest valid code plus 4 KiB, `MAX_CODE_LENGTH + 4096` bytes in `server/src/limits.ts`; 4 KB for the rest).
- **Text fields.** Handle, tank name, change note and report reason have length limits and an allowed character set, and go through the name filter (plan G, "Also needed"). They are stored and returned as plain text. The game shows them as text, never as HTML.
- **Unknown fields** in a request are refused, so a client cannot slip in `author`, `role` or `tier`.
- **Ids** (tank, version, handle, week) must match their format before any database read.
- **Lists** have a fixed largest page size and a largest page number (as built, UNCONFIRMED: the tank lists give pages of 20 and stop at page 1000; the moderation log gives 50 and at most 100), so one request cannot ask for the whole table.
- **Database access** goes through Drizzle with bound values only. No SQL is built from strings.

**As built (G2 and G7a, publishing).** All behind a login, from the game's origin, never cached (`/me/`): `POST /me/tanks` (`{ name, code, changeNote?, handle? }`), `POST /me/tanks/<id>/versions` (`{ code, changeNote? }`), `GET /me/tanks`, `PATCH /me/tanks/<id>` (`{ hidden }`, nothing else: a published name is permanent) and `PUT /me/handle`. A request with a field the route does not know is refused; the tier, stats and role marks come from the code alone. Lengths are counted in characters: handle 32, tank name 24, change note 140. Text is put in NFC (a handle in NFKC) and refused when it holds control or invisible characters, a handle that mixes Latin with Cyrillic or Greek, or a name or handle that hits the name filter (`server/src/name-filter.ts`; the lists are a starting set, UNCONFIRMED). The daily cap is the `publishes-per-day` server setting (default 10, owner only through `/moderation/settings`), counted per account over the UTC day. Public: `GET /publishers/<id>` (id, handle, totals of tanks and uses) and `GET /tanks?publisher=<id>`; a hidden tank is in no list. A handle is unique whatever the case, also outside ASCII ("Éric" and "éric" are one handle): the account holds a `handle_key` (the handle in NFKC, upper-cased and lower-cased, `server/src/handle-key.ts`) under a unique index, next to the old `NOCASE` index (migration 0010). UNCONFIRMED reading of "the same": full Unicode case mapping, so "Straße" and "STRASSE" are one; other look-alikes are only limited by the script rule above, not by a confusables check. The accounts that had a handle before the key get theirs when the program starts, right after the migrations; if two existing handles are one once folded, the start stops with a message that names both accounts and changes nothing (the maintainer renames one by hand), because choosing whose name is kept is not the program's to decide.

**As built (G9a, use counts).** `POST /uses` with `{ device, runs: [{ run, ranAt, uses: [{ tank, version, kind }] }] }` is a fourth private prefix: it needs no login, but like every address that changes something it takes the game's origin and a JSON body only, and is never cached. It reads the session only to leave out a logged-in banned account (decision 87). A run counts a tank once (`use_runs`, key run id and tank), per version, as `chosen` or `pack`; the answer is `{ counted, duplicates, ignored }`. The count is dated by the day of the report, not by the run's own claim. Starting values, all UNCONFIRMED: a run is taken up to 7 days after it started and up to 5 minutes ahead of the clock; a report holds up to 20 runs, 100 uses a run, 200 uses and the program's body ceiling (the longest tank code and a little more, about 14 KiB, which 200 uses with the game's 22-character ids fit); a device (hashed) 60 reports an hour in the database (`use_device_buckets`, dropped after a day); an address 300 reports an hour in memory only.

**As built (G10, use roll-ups).** `bun index.js rollup` (from source: `bun server/src/index.ts rollup`) is a plain command: the program that serves, given a job name, runs that job against the data file, prints one line of JSON and exits without listening. The scheduler (BE9) only has to run it, once a day is plenty. It adds the day rows older than the 30-day window into one row per version and kind dated `0000-00-00`, so the overall figure (the sum of every row) and the recent figure (the window) are the same before and after, and it drops run ids counted more than 7 days and 5 minutes ago, the longest a run can still be sent. A second run on the same clock changes nothing.

**As built (G11, weekly packs).** `bun index.js weekly-pack` builds the pack of every Friday 06:00 UTC that is due and has none, oldest first (with no pack yet, only the latest), each as it would have been on its Friday, so a late run gives the same pack; run it every hour or every day, it only builds when a Friday is due, and before `rollup`. A pack ranks, per tier, the tanks whose latest version of that moment is usable as an enemy and that are not removed, by the uses the player chose in the 7 UTC days before the Friday (pack uses are left out), then by overall use, then earliest published, then id; a tier takes the `tanks-per-tier` setting (default 10, owner only, 1 to 50 UNCONFIRMED). A week with no tank makes no pack (UNCONFIRMED), and a hidden tank stays eligible (decision 227). Public, by date (decision 111): `GET /packs` (weeks, newest first, cached 60 seconds) and `GET /packs/<week>` (tiers, each ranked, cached one day). A removed tank is left out at read time and returns on restore.

## 6. Request limits

The plan says the program keeps nothing in memory between requests (plan, "Backend"). That holds for everything except one thing, **a stated exception** (decided 2026-12-07): the per-address counters. Per-account and per-device counters live in the database, in small time buckets that a job clears. Per-address counters live **in the memory of the API process only**.

Two layers:

1. **Cloudflare.** One rate-limit rule in front of the whole API host, as a coarse flood guard (the free plan has one rule). Cloudflare counts per address at its own edge; that is Cloudflare's part of the connection and not data the API keeps.
2. **The API.** Limits per account and per device (database), and per address (memory only), below.

**Addresses are counted in memory and never written** (decided 2026-12-07). IP addresses are not kept (decided 2026-12-07, section 9): not in logs, not in error reports, not in the database, not in backups. One exception, the feedback route: it stores a keyed hash of the address in `feedback_hits` (never the address itself; decision 86) and passes the address to Cloudflare Turnstile. The API reads the address of a request only to add it to a counter in memory. That memory holds the counters and nothing else about the person. They are not written to any file, log, database or error report.

- **What is lost on a restart.** Every address counter. After a restart or a new deployment of the API pod, all counts start at zero, so an address that was at its limit gets a fresh allowance. This is accepted. Cloudflare's rule at the edge, the per-account and per-device limits and the body size caps are not affected, because they do not live in the API's memory.
- **Which limits.** The two the plan names: use counts ("request limits per device **and per address**", plan G, "Popularity") and login starts. The builder picks the starting numbers and lists them as UNCONFIRMED, like the table below (decided 2026-12-07).
- **What abuse handling relies on:** the account (every logged-in request is logged with the account id), the per-account, per-device and per-address limits, bans and the owner's undo, the body size caps, and Cloudflare's rule at the edge. A flood or abuse from one address still cannot be traced back to it from the API's own data: the counters are gone after a restart and were never written.
- **Implementation notes, not decided:** where the address is read from (Cloudflare sets `CF-Connecting-IP`; the API may trust it only for a request that came through the tunnel, see below); how old counters are dropped from memory (for example when their time bucket ends); and that the API runs as one pod, so one counter set is the whole count. With more pods, each would count alone.
- **A preview's feedback limit (decisions 197 and 198).** A preview has no login but sets `SOAPTANK_BEHIND_CLOUDFLARE=true`, which is read without the login, so the feedback limit counts each player by `CF-Connecting-IP` (20 an hour and 100 a day). Known limit, accepted for a preview's rate limit: a pod in the cluster with open outbound traffic can reach Traefik, and so the preview API, and send a made-up `CF-Connecting-IP`, which would give it counters of its own. The release is not affected: it has a login and applies 10 and 50.

The API must still be reachable only by the route Cloudflare edge, Cloudflare Tunnel, Traefik's `public` entrypoint, Ingress, API pod. No other entrypoint, port or node address may lead to it, and the network policy lets only Traefik in; otherwise Cloudflare's rate-limit rule, cache rule and HTTPS-only setting can be walked around.

The device id is a random id the game makes and keeps on the device. It is easy to change, so it only slows down casual abuse (accepted in the plan, G "Popularity").

| What | Limit (all UNCONFIRMED) |
| --- | --- |
| Publishes per account (new tanks and new versions together, in a UTC day) | 10 a day: a server setting the owner can change (decision 125, which replaces the 5 and 20 that stood here; built in G2) |
| Reports per account | 20 a day |
| Use reports per device | 60 an hour |
| Use reports per address (memory only) | 300 an hour (picked in BE5, one device's 60 an hour times five) |
| Login starts per address (memory only) | 20 an hour (picked in BE5) |
| Late offline use report | Accepted up to 7 days after the run |
| Same run id sent again | Counted once |

A refused request gets `429` with a `Retry-After` header. Limits apply to moderators and the owner too.

## 7. What Cloudflare caches

The rule: only anonymous, public reads are cached. Nothing tied to a login ever is.

| Cached (short) | Never cached |
| --- | --- |
| Browse lists (`GET`, by sort, tier, type, page) | Anything under `/auth/` |
| Tank data and a tank's versions | Anything under `/me/` (account, library, sessions) |
| Publisher pages | Anything under `/moderation/` |
| Weekly packs (longer: a week's pack does not change, except by removal) | Every `POST`, `PUT`, `PATCH`, `DELETE` |
| | Any response with `Set-Cookie` |
| | Errors (`4xx`, `5xx`) |

How this is made safe:

- **Public routes never read the session.** Their answer is the same for everyone, logged in or not. Anything personal sits on its own `/me/` routes.
- **The game fetches public routes without credentials,** so no cookie goes along at all.
- **Headers.** Public routes send `Cache-Control: public, s-maxage=<n>` (UNCONFIRMED: 60 seconds for lists and tank data, 1 day for packs). Every other route sends `Cache-Control: private, no-store`.
- **A Cloudflare cache rule** caches only the listed public paths and bypasses all others, so a coding mistake in a header cannot put a private answer in the cache by itself.
- **Purge on removal and deletion.** When moderation removes or restores a tank, or an account is deleted (soft delete, so its handle is hidden and released) or returns (its name is put back on its tanks), the API asks Cloudflare to purge the tank's addresses, the publisher page and the packs that hold it (by address; by tag or prefix if the plan offers it). List addresses come in many filter and page variants that cannot all be named, so lists are not purged and rely on their short cache time. A failed purge is retried by a job and reported to the error tracker.
- **Purge token.** A Cloudflare API token with only "Cache Purge" on the one zone.

## 8. Secrets in k3s

| Secret | Use |
| --- | --- |
| Discord client secret | Swapping the login `code` for a token |
| Cloudflare purge token | Purging cached pages after a removal |
| Error-reporting webhook URL and token | Sending errors to the self-hosted tracker (`SOAPTANK_ERROR_REPORT_URL`, `SOAPTANK_ERROR_REPORT_TOKEN`; the token is the secret) |

Not secret, but configuration by environment: the Discord client id, `SOAPTANK_OWNER_DISCORD_ID`, the game origin of the allow-list, the API's own origin, the database path.

The names as built (BE5; the other variables, `SOAPTANK_APPEAL_URL`, `SOAPTANK_CLOUDFLARE_ZONE_ID`, `SOAPTANK_CLOUDFLARE_PURGE_TOKEN`, `SOAPTANK_ERROR_REPORT_URL`, `SOAPTANK_ERROR_REPORT_TOKEN`, `SOAPTANK_NO_LOGIN`, `SOAPTANK_BACKUP_DIR` and `SOAPTANK_BACKUP_KEEP`, are optional and are in [deployment.md](deployment.md), "The backend container"; the six login variables are): `SOAPTANK_GAME_ORIGIN`, `SOAPTANK_API_ORIGIN`, `SOAPTANK_DISCORD_CLIENT_ID`, `SOAPTANK_DISCORD_CLIENT_SECRET` (secret), `SOAPTANK_OWNER_DISCORD_ID` and `SOAPTANK_BEHIND_CLOUDFLARE` (`true` when every request comes through the tunnel, so the per-address counters read `CF-Connecting-IP`; `false` for the address of the connection). All six are set together or none (none: no login, which is how a preview or a development start runs). A start with `NODE_ENV=production` (the image sets it) and no login is refused unless `SOAPTANK_NO_LOGIN=true` says so on purpose (UNCONFIRMED name), so a forgotten secret cannot leave a production API running with the accounts silently off. The Cloudflare flag has no default on purpose: a forgotten `true` would put every player behind the tunnel into one shared counter, a forgotten `false` would trust a header anyone can send. An IPv6 address is counted by its /64 (one network), an IPv4 address as it is. There is no secret ban key (decision 167): `SOAPTANK_BAN_HASH_KEY` was dropped, and a copy left in a Secret is ignored. The server holds no key of its own, so nothing needs rotating. A ban survives erasure by the plain Discord id kept for it (section 9), and the old username of a soft-deleted account is kept as it was in a column no route returns (UNCONFIRMED, see section 9).

No signing key is needed for login: the session id and the login `state` are random values looked up in the database.

Rules:

- Secrets are a Kubernetes Secret in the API's namespace, given to the pod as environment variables. They get there by the homelab's own method (decided 2026-12-07).
- There is no ban key (decision 167). The plain Discord id of an account erased with a ban is in the database and so in its backups, like every other Discord id: keep the backups as private as the database (`docs/deployment.md`).
- Never in this repository, the image, a build argument, a `NEXT_PUBLIC_*` value, a log or an error report.
- k3s keeps Secrets in its own datastore. Turn on k3s secrets encryption (`--secrets-encryption`) so they are not stored in plain text.
- The pod does not mount a service account token (`automountServiceAccountToken: false`).
- Previews never get production secrets.
- A leaked secret is replaced in Discord or Cloudflare first, then in the Secret, then the pod is restarted.

The pod is hardened like the game's (see [deployment.md](deployment.md)): non-root user, read-only root file system, writable only on `/tmp` and the database volume. A network policy lets in only Traefik (the uptime check comes through the public address). Going out, it allows DNS, the error tracker and HTTPS (port 443) to the internet for Discord and the Cloudflare API; a plain network policy cannot name hosts, so a tighter limit needs an egress proxy or IP ranges (left to BE9 for production, decision 195).

A preview's API goes out differently (decisions 114, 115 and 190 to 194; built in the homelab repository, pending the merge of its two pull requests): DNS and TCP 3128 to a shared Squid proxy in the namespace `egress-proxy`, set through `HTTPS_PROXY`. The proxy allows only `CONNECT` on port 443 to `api.github.com` and `challenges.cloudflare.com`. **Residual risk:** a preview holds its own feedback token (decision 199), not the release's, so a pull request's code that runs there can use that token, but it can reach only those two hosts. Production does not use the proxy.

## 9. Logs and personal data

**Logged per request:** time, method, path, status, duration, account id if logged in. **No client address** (IP addresses are not kept, decided 2026-12-07). The only place the API holds an address is its per-address request counters, in memory, never written and lost on a restart (section 6).

**As built (the request log, `server/src/request-log.ts`).** One `info` line `request` for every request with `method`, `path` (no query), `status`, `durationMs` and, for a request that is logged in, `accountId` (the internal id): see "Monitoring" in `docs/deployment.md`. UNCONFIRMED readings: `/healthz` is logged like any request, because the design names no exception; a request counts as logged in when a route behind a login read its session (or, for a login, a log out and a log out everywhere, found the account), so a public address, which never reads the session, logs no account id.

**Never logged:** client addresses, cookies, `Authorization` headers, the login `code` and `state` (the query of `/auth/` routes is cut off), Discord tokens, the Discord display name, request bodies, secrets.

**Error reports** go to the self-hosted tracker with cookies, headers, bodies, URL queries and the client address removed.

**Outside the API's own data.** Cloudflare carries every connection and sees addresses as part of that; the cluster's own tunnel and ingress parts may log them too. Whether and how long those keep addresses is not set by this document. Check it in BE9, and say it truthfully on the privacy page.

**Personal data kept:**

| Data | Why | How long |
| --- | --- | --- |
| Discord user id | To know the account at login, and to let a soft-deleted person return | Until the owner wipes it on a request for erasure (below); then the account cannot be returned to |
| Discord user id of an erased account that had a ban in force (kept plain, `ban_discord_id`) | A ban survives erasure (decided 2026-12-07; decision 167 replaced the keyed hash with the plain id): a new account with that Discord id starts banned. The privacy page says so | Kept for erased accounts with a ban in force only (and on the new account that starts banned from it, which holds that id as its own anyway), until the ban is lifted: unbanning clears it on every account that carries it (the ban's history row stays, next row). Every other erased account keeps no Discord id. UNCONFIRMED reading: an ended or removed ban keeps none |
| Discord display name | Not kept. Used once at import (section 1) | Not stored |
| Handle | Public author name | While the account is live; hidden and released at once on deletion (below) |
| Old username of a soft-deleted account | To give it back on a return (decided 2026-12-07) | While the account is soft-deleted; not shown to anyone. Removed on erasure, a hard delete on request (decision 222, 2026-12-10) |
| Session rows (hash, times, two-step flag) | Login | Until logout, expiry or account deletion |
| Account library (private tanks) | Follows the player across devices | With the account, also while it is soft-deleted (decided 2026-12-07); removed on erasure |
| Account subscriptions (workshop tank id, version held, newest version seen, pack date; the held weekly pack is the rows with a pack date) | Follows the player across devices (decision 185) | With the account, also while it is soft-deleted; removed on erasure with the library. A reference to a workshop tank, no code |
| Reports filed (reporter account) | Moderation, abuse of reporting | With the account, shown as "deleted user" while it is deleted, the name back on a return (decided 2026-12-07); stay, without a name, after erasure |
| Moderation log | Undo, accountability | For good; names accounts by internal id |
| Ban (the mark on the account, and one row per ban in the `bans` table, decisions 141 and 142) | Ban scope, and the history of bans | The mark lasts until the ban is lifted; it stays on a soft-deleted account. The row is kept for good: unbanning ends the ban and keeps the row, and a ban removed as unjustified is hidden from the profile, the bans list and the "banned before" chip, but its row stays, and the log keeps its lines |
| Request-limit counters (account, device) | Limits | In the database until their time bucket ends (at most a day) |
| Request-limit counters (address) | Limits | In memory only, never written; lost on a restart (decided 2026-12-07) |
| Run ids of use counts | Counting a run once | Until the late-report window (7 days) has passed; not linked to an account |

**Account deletion (plan G, G17, changed on 2026-12-07).** Any account can delete itself, banned or not. A deletion is **always a soft delete**, "just in case they want to return"; it is not erased. On deletion:

- The account is kept. The username (handle) is **released at once**: it is no longer shown anywhere and anybody else may take it.
- **What is kept so the account can be restored** (decided 2026-12-07, "a returning account gets everything back"): the account itself, with its internal id; the **old username**, kept with the account, never shown and not reserved; the **private library**; the **ban mark**, if any; and the link from every published tank, and from every weekly pack copy, to the account's internal id, so the publisher credit can be put back. Nothing else about the person is needed for a return.
- **Returning.** A person who logs in again with the same Discord id gets the account back and, with it, **everything**: the username if it is still free (otherwise they pick a new one), the private library, and their name back on the tanks they published. Nothing is held back to keep a name free (this replaces the earlier proposal of holding a freed handle for good).
- All sessions end.
- Published tanks stay, shown under "deleted user" while the account is deleted (plan G; the old username is never shown). That includes the publisher credit in the copies kept by weekly packs (plan G, "Packs"); those copies are changed and the cached pages purged (section 7). On a return the credit is put back on those tanks and copies, and the same pages are purged again. If the person had to pick a new username, the credit shows the new one (UNCONFIRMED reading, see "Readings to confirm").
- The private library stays with the account, and comes back with it. So do the account's subscriptions and the held weekly pack (decision 185).
- Reports the account filed stay, shown as "deleted user" while the account is deleted. On a return the name comes back on them, as on the published tanks (decided 2026-12-07).
- A ban stays on the account. A banned player who deletes and returns is still banned.
- The moderation log keeps its internal ids.
- **Real erasure, on request only.** A person who wants everything gone asks through Discord. The owner wipes the Discord id; the account can then not be returned to. **Erasure removes the Discord id and the private library** (decided 2026-12-07), with the account's subscriptions (decision 185: they follow the account, so they go with it). **Published tanks stay**, under "deleted user"; **reports the person filed stay**, without a name. The account row stays as an empty shell with its internal id, because tanks, reports and the moderation log point at it. For an account with a ban in force, its plain Discord id is kept first, for the ban only (see the table and decision 167), so a new account with that Discord id starts banned. A person who logs in with that Discord id after erasure gets a new account with nothing from the old one.
- **Backups.** Deleted data stays in older backup copies until they age out. A restore can bring back deletions and erasures made since that backup was taken: an account erased since then, or one whose deletion was made since then, is back as the backup had it. Nothing is built to make them again (decision 195, maintainer, 2026-12-09: "If you roll back the database, it's acceptable that some stuff is back to what it was before"; the list of internal ids this section used to describe is dropped for now). A database-wide answer to restores, not only for erasures, is an open item (plan, section 9). The maintainer also said: "We only soft delete accounts unless the owner contacts us via Discord, then we hard delete it, but that's for later." If a step to make them again is ever built, it runs automatically inside the restore.
- **How the old username is kept.** With the key dropped (decision 167), `kept_handle` holds the name as it was, in a private column that no route returns. Decision 222 (maintainer, 2026-12-10) confirmed this and replaces the "scrambled" of decision 73; a hard delete on request removes it. The name must not be readable from public data, and a name that was taken meanwhile is not given back.
- **Implementation notes, not decided.** How the pack copies keep their link to the account (the internal id next to the credit text, or the credit looked up from the account) is a choice for the build; the need is that the credit can be put back.

A short privacy page goes live together with login, with the real facts: what is stored, why, how to delete (decided 2026-12-07). The terms may still be placeholder text (decided 2026-12-06: publishing opens with placeholder terms). It must also say that a deletion is a soft delete and the account can be returned to, how to ask for erasure and what erasure removes (the Discord id and the private library; published tanks stay under "deleted user"), that the plain Discord id is kept for an account erased while it has a ban (decision 167), that IP addresses are not kept (the API counts them in memory only, never written, lost on a restart), and what Cloudflare sees. It must also say that the request log holds the account's internal id and, for a subscribe or unsubscribe, the tank id, that erasure does not reach the log and that the log expires on its own (decision 198). Step 9 closes with a placeholder; the full text is written in step 11, before login goes live (decision 186).

## 10. Threats and what stops each

| Threat | Stopped by |
| --- | --- |
| Forged login response (victim logged into attacker's account) | `state` bound to the browser by cookie, one use, 10 minutes (section 1) |
| Stolen OAuth `code` from logs or history | `code` is one use and only works with the client secret; `/auth/` queries are not logged |
| Open redirect after login | `return` is a known area only, target built from the configured origin |
| Script on the game page (XSS) | Names and notes shown as text only; a CSP on the game; `HttpOnly` keeps the cookie itself from being read (a script could still make calls, so the CSP matters) |
| Session stolen from a database copy or backup | Only the hash of a session id is stored |
| Another site publishes or reports as the player (CSRF) | Exact `Origin` check, JSON-only bodies with preflight, `SameSite=Lax` (section 3) |
| Cookie bombing from a sibling host | Accepted: it only blocks a player (section 3) |
| Owner's or a moderator's Discord account taken over | Powers need Discord two-step login on and a login in the last 7 days (section 4), so the two-step flag a power relies on is at most 7 days old; the owner can end sessions and undo actions |
| A sibling `*.wijma.cloud` host or a preview calls the API with the cookie | Not in the CORS allow-list; `Origin` check refuses it. Public reads are open to any site but carry no cookie |
| A sibling host overwrites the session cookie | `__Host-` prefix |
| Player edits another player's tank or acts as moderator | Ownership and role checked from the session on every change (section 4) |
| Database edit makes someone owner | Owner comes from the environment, not the database |
| Moderator account taken over | Owner ends its sessions, removes the role and undoes its actions for a period (plan G) |
| Fake stats or tier, or an oversized tank | Server works stats out itself with shared code; size, part and range limits (section 5) |
| SQL injection | Bound values through Drizzle only |
| Private answer cached and shown to others | Public routes never read the session; cache rule bypasses all private paths; `no-store` headers (section 7) |
| Removed tank still served from cache | Purge on removal, retried when it fails; short cache times |
| Inflated use counts | Per-device limit, per-address limit (memory only, reset by a restart), run id counted once, late-report window, Cloudflare's rule at the edge (section 6). Further inflation is accepted (plan G) |
| Report flood or publish spam | Per-account limits; bans; a report alone removes nothing (plan G) |
| Flood of requests | Cloudflare in front, its rate-limit rule, per-address limits in the API, body size caps; API only through the tunnel and Traefik (section 6) |
| Bypassing Cloudflare's rules by calling the API directly | API reachable through the tunnel and Traefik only (section 6, BE9) |
| A banned player deletes the account and starts over | A soft delete keeps the ban; after erasure the plain Discord id kept for the ban keeps it (decision 167, section 9) |
| Leaked secret | Secrets only in the k3s Secret, encrypted at rest; rotation steps (section 8) |
| Code from a pull request reaches production data | Previews have no login and never get production secrets; they read public data only, and are not in the allow-list |
| Data loss | Nightly safe backups in the homelab with a tried restore (plan, "Backend") |
| Deleted or erased data comes back after a restore | Nothing yet: a restore can bring back deletions and erasures made since the backup (decision 195). A database-wide answer is an open item |

## Decided on 2026-12-07

The maintainer answered the 13 choices that this document first left open, and then the four points (N1 to N4) that those answers raised. Where an answer differs from what the document first recommended, the body above follows the answer.

| # | Choice | Decision | Where in this document |
| --- | --- | --- | --- |
| 1 | Session lifetime | 30 days, extended on use, "as a lot of sites do". Hard upper limit: the maintainer was unsure ("maybe with no limit, I don't know"); confirmed as no hard upper limit by decision 226 (2026-12-10; first recommendation was 90 days at most) | Section 2 |
| 2 | CORS for public reads | Open to any site, without a cookie | Section 3 |
| 3 | What PR previews talk to | No login; public reads only | Section 3 |
| 4 | Domains | `soaptank.net` is not owned. Game on `soaptank.wijma.cloud`, API on `api-soaptank.wijma.cloud` (replaces `soaptank-api.wijma.cloud`). No later domain move planned (the move section is gone) | Setup table, section 3 |
| 5 | Who can ban | Moderators and the owner | Section 4 |
| 6 | Secrets in k3s | The homelab's own method | Section 8 |
| 7 | Private library tanks on account deletion | Answered with 12: deletion is always a soft delete, so the library stays with the account (confirmed by N2: a returning account gets the library back) | Section 9 |
| 8 | A ban across account deletion | A ban survives erasure: a keyed hash of the Discord id is kept for banned accounts (the document first recommended this too). A soft delete keeps the ban itself. **Changed on 2026-12-08 (decision 167):** no secret key; the plain Discord id of an account erased with a ban in force is kept instead, and the privacy page says so | Sections 8, 9 |
| 9 | Client address in request logs | Not kept at all (the document first recommended 7 days). The one use of addresses is the in-memory counters of N1 | Sections 6, 9 |
| 10 | Privacy page | Live together with login, with real facts. Terms may be placeholder | Section 9 |
| 11 | The `<username>` in imported tank names | The Discord display name, used once at import, not stored. The public handle is chosen at first publish | Section 1 |
| 12 | A handle after account deletion | Answered with 7: the username is released at once and can be taken by anyone (the document first recommended holding it back). A returning person gets it back if still free, else picks a new one | Section 9 |
| 13 | Two-step login for moderators and the owner | Required, on Discord, before they can use their powers | Section 4 |
| (follow-up) | Real erasure | Only on request, through Discord: the owner wipes the Discord id, and the person cannot return to that account | Section 9 |
| N1 | Per-address request limits | The API counts addresses **in memory only**; never written to logs or the database; lost on restart. Row 9 stands: no IP addresses are kept. This is a stated exception to the plan's "keeps nothing in memory between requests" | Section 6, section 9 |
| N2 | A returning account | Gets **everything** back: the username if still free (otherwise a new one), the private library, and the name back on the tanks it published | Section 9 |
| N3 | Full erasure | Removes the Discord id and the private library. Published tanks stay under "deleted user"; reports the person filed stay, without a name | Section 9 |
| N4 | Two-step login check | Moderators and the owner must log in again at least every 7 days to keep their powers; as a player their session lasts as usual | Section 4 |
| (on reading the report) | What a banned player may do | Only: browse, subscribe, play, own a library, log out, delete their own account. So not: pick a handle, publish, rename or hide a tank, report | Sections 2, 4 |
| (on reading the report) | Use counts of a banned player | "Ideally not" counted. **UNCONFIRMED reading:** use counts need no login, so only a logged-in banned player's use reports are left out; a logged-out one cannot be recognised | Section 4 |
| (last gap) | Reports of a returning account | The name comes back on the reports that person filed, as on their published tanks | Section 9 |
| (last gap) | Numbers of the two per-address limits | The builder picks starting values and lists them as UNCONFIRMED (as the other limit numbers) | Section 6 |
| (approval) | This document | **Approved by the maintainer on 2026-12-07**, with the answers above written in. Login and roles may be built | The whole document |

## Open points

The 13 choices and N1 to N4 are answered, but these are not closed. None of them is decided here.

**Deferred to BE5/BE9:**

- What Cloudflare, the tunnel and the cluster's ingress see and keep of visitor addresses, and for how long (BE9; the privacy page must say it truthfully).
- ~~Whether Discord accepts PKCE for this login~~ (BE5: it does, `S256`, used).
- ~~How the Discord display name gets from the login to the import without being stored or logged~~ (BE5: in the fragment of the return address, see section 1; **UNCONFIRMED**).
- A tighter outgoing network limit for the pod, needing an egress proxy or IP ranges (BE9). The preview part is done through the egress proxy (decisions 190 to 194); production stays open (decision 195).

**Open after step 9:**

- A database-wide answer to restores (decision 195, 2026-12-09): a restore can bring back deletions and erasures made since the backup. The maintainer wants one solution for the whole database, not one for erasures alone.
- The server refusing a publish of a removed build (decision 212, 2026-12-10): not now; moderators remove a re-publish by hand until it is built.
- The full privacy text and real terms (step 11, decision 186): step 9 closes with placeholders, and the privacy text must be done before login goes live.

**Not stated yet:** nothing is left. The last two gaps were answered on 2026-12-07: on a return the name comes back on the reports the person filed, and the builder picks the starting numbers of the two per-address limits (use counts, login starts) and lists them as UNCONFIRMED.

What is not confirmed is listed next.

## Readings to confirm

**Readings of the maintainer's answers (UNCONFIRMED).**

- Session lifetime: no hard upper limit (row 1; the maintainer was unsure). Confirmed by decision 226 (2026-12-10), no longer a reading.
- Restores (decision 195): that the list of internal ids for making deletions and erasures again is dropped for now, and that nothing in the erasure code changes, is the lead's reading of the maintainer's answer.
- Erasure (N3) also removes the stored old username of the account. The answer lists the Discord id and the private library only; nothing can return after erasure, so keeping the old name would have no use. Confirmed by decision 222 (2026-12-10): a hard delete on request removes it.
- A returning person who had to pick a new username has that new name on their tanks (N2: "the name back on the tanks").
- Use counts of a banned player (decision "ideally not"): only a logged-in banned player's use reports can be left out; a logged-out one cannot be recognised, because use counts need no login.
- Now decided, no longer a reading: the 7 days of N4 (decision 83). That they count from the login, not from the last use, with the ordinary Discord login, is the plain meaning of "log in again".
- The per-address limits (N1) cover use counts and login starts, the two the plan names; the builder picks starting numbers and lists them as UNCONFIRMED (decided 2026-12-07).

**Readings of the plan, to confirm with the approval.** These follow from the plan's text but are not its words: the owner comes from an environment variable (BE6 in the step 9 plan); a handle is picked at first publish and stays until the account is deleted (after a return it may be a new one); a ban leaves sessions alone; the moderation log is kept for good; reports stay after the reporter's account is deleted, shown as "deleted user".

## What the maintainer must do in person

| Item | For |
| --- | --- |
| Approve this document | Before BE5 is built |
| Create the Discord application; register the redirect address `https://api-soaptank.wijma.cloud/auth/discord/callback` | BE5 |
| Put the Discord client id and client secret in the k3s Secret | BE5 |
| Give your own Discord user id for `SOAPTANK_OWNER_DISCORD_ID` | BE6 |
| DNS: `api-soaptank.wijma.cloud` through the Cloudflare Tunnel | BE9 |
| Turn on Discord two-step login for your own account and for each moderator you appoint; log in again at least every 7 days to keep the powers (section 4) | BE6 |
| Handle requests for full erasure that come in through Discord: wipe the Discord id and the private library of the account (section 9) | G17 |
| Make sure the API has no way in except tunnel, Traefik's `public` entrypoint and Ingress (no other entrypoint, port or node address) | BE9 |
| Cloudflare: the cache rule (public paths only), the rate-limit rule, HTTPS only | BE9 |
| Cloudflare API token with Cache Purge on the one zone, into the k3s Secret | BE9, G14 |
| Turn on k3s secrets encryption | Before the first secret |
| Set up the self-hosted error tracker and uptime check; its key into the k3s Secret | BE8 |
| The persistent volume for the database and the backup target in the homelab | BE2, BE7 |
| The Soap Tank Discord server, for appeals | G16 |
