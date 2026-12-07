# Backend security design

**State: for the maintainer's approval.** Nothing here is built yet. This works out the security list of the plan ([v2-plan.md](v2-plan.md), section 4, "Security") for the backend as decided on 2026-12-06: a second container in the homelab k3s cluster, behind Cloudflare, at `soaptank-api.wijma.cloud` now and `api.soaptank.net` at launch. Choices the plan leaves open are not made here; they are listed under "Open choices for the maintainer". Numbers marked UNCONFIRMED are starting values picked by the work, as decided on 2026-12-06 (plan, section 2, "Limit numbers").

## The setup in one table

| Piece | Now | At launch |
| --- | --- | --- |
| Game (static files) | `https://soaptank.wijma.cloud` | `https://soaptank.net` |
| API | `https://soaptank-api.wijma.cloud` | `https://api.soaptank.net` |
| PR previews of the game | `https://soaptank-pr-<n>.wijma.cloud` | unchanged |
| Path into the cluster | Cloudflare edge, then the Cloudflare Tunnel, then the API pod | unchanged |
| Data | One SQLite file on a persistent volume | unchanged |
| Login | Discord, scope `identify` only | Same Discord application, second redirect address |

What needs a login (plan, workstream G, "Data"): publishing, reporting, the account library, moderation and account deletion. Browsing, subscribing, playing and use counts need none. The game stays fully playable when the API is down.

## 1. Discord login

The login runs on the API host. The game only links to it.

1. The game sends the player to `https://<api host>/auth/discord/start?return=<area>`.
2. The API makes a random `state` (32 bytes). It stores it with a 10-minute expiry and the return area. It sets it in a login cookie (see section 2) and redirects to Discord's authorize page with `response_type=code`, `scope=identify`, the `state` and the fixed redirect address.
3. Discord sends the player back to `https://<api host>/auth/discord/callback?code=…&state=…`.
4. The API accepts the callback only if the `state` in the address equals the one in the login cookie, is in the store, is not expired and was not used before. It then deletes it. Anything else ends with an error page and no session.
5. The API swaps the `code` for a Discord token, server to server, with the client secret. It reads the Discord user id once, and drops the token. The Discord token is never stored and never reaches the browser.
6. The API finds or creates the account, starts a session (section 2) and redirects to the game.

Further rules:

- **Forged login responses** (login CSRF, where an attacker logs a victim into the attacker's account) are stopped by step 4: a `state` is bound to the browser that started the login.
- **PKCE.** If Discord accepts PKCE for this flow, use it as well. To check in BE5.
- **Redirect address.** One exact address per API host, registered in the Discord application. No wildcard.
- **No open redirect.** `return` must start with a single `/` and match a strict pattern of the game's known areas (`/`, `/editor`, `/library`, `/arena`, `/workshop/...`). The target is built as a URL object from the configured game origin and that path, never by joining text, and its origin is checked to equal the game origin. Anything else (a full URL, `//host`, `@host`, `\`) falls back to `/`.
- **Stored from Discord:** the user id only. Not the Discord name, avatar or e-mail (plan: "store as little Discord data as possible"). The public name is the handle the player picks at first publish. The placeholder names of imported tanks (`<username> tank 1`, plan G "Library") need a name at account creation: open choice 11.
- **Error pages** on the API host never echo a query value (such as Discord's `error_description`). They show a fixed text.

## 2. Cookies and sessions

Two cookies, both set by the API host and bound to it alone.

| Cookie | Holds | Flags | Lifetime |
| --- | --- | --- | --- |
| `__Host-soaptank_session` | A random session id (32 bytes) | `HttpOnly`, `Secure`, `Path=/`, `SameSite=Lax`, no `Domain` | Open choice 1 |
| `__Host-soaptank_login` | The login `state` | `HttpOnly`, `Secure`, `Path=/`, `SameSite=Lax`, no `Domain` | 10 minutes, deleted at the callback |

- **`__Host-` prefix.** The browser then refuses the cookie unless it is `Secure`, has `Path=/` and no `Domain`. So the cookie belongs to the API host only, and no other `*.wijma.cloud` host can set or overwrite it ("cookie tossing").
- **Why `Lax` for the login cookie.** Discord's return is a top-level navigation from another site. A `Strict` cookie would not come along.
- **Why `Lax`, not `Strict`, for the session.** The session is set at the end of a redirect chain that began on `discord.com`, and players often arrive at the game from a link in Discord. Some browsers (Safari) then treat the game page's first calls as cross-site and leave a `Strict` cookie off: the player would look logged out right after logging in. `Lax` still keeps the cookie off every call and form post that another site makes in the background. Forged requests are stopped by the checks of section 3, not by `SameSite`.
- **The server keeps sessions.** A table row per session: a hash (SHA-256) of the id, the account, created, last seen, expires. Only the hash is stored, so a copied database or backup holds no usable sessions.
- **Revocation.** Removing the row ends the session at once, because every request looks it up.
  - Log out (`POST /auth/logout`) removes the current session.
  - "Log out everywhere" removes all of an account's sessions.
  - The owner can remove all sessions of any account (an account taken over).
  - Account deletion removes them all.
  - A ban does not end sessions: a banned player may still play, browse and delete the account (reading of the plan's ban scope, G "Bans and appeals": a ban stops publishing and reporting only).
- **Role changes act at once.** Roles are read from the database on every request, never kept in the cookie.

## 3. Two hosts: what it means

The game and the API are different **origins** (different hosts) but the same **site** (same registrable domain): `wijma.cloud` now, `soaptank.net` at launch.

| Topic | What follows |
| --- | --- |
| Cookies | The session cookie lives on the API host only. The game never sees it (`HttpOnly`). The game's calls send it with `credentials: 'include'`. Because the two hosts are same-site, browsers that block third-party cookies (Safari, Firefox) still send it. |
| CORS for calls with a login | The API answers with `Access-Control-Allow-Origin` set to the exact game origin from its configuration, and `Access-Control-Allow-Credentials: true`. Never `*`, never a reflected `Origin`, never a pattern like `*.wijma.cloud`. Preflight allows only the methods and headers the game uses. |
| CORS for public reads | Open choice 2. |
| Forged requests (CSRF) | See below. |
| PR previews | `soaptank-pr-<n>.wijma.cloud` is the same site as the game and runs a pull request's code. It is never in the production allow-list. Open choice 3 decides what previews talk to. |

**Forged requests.** Same-site means `SameSite` alone does not protect: every `*.wijma.cloud` host, the previews and the maintainer's other homelab services included, counts as the same site. So every request that changes something must pass all three checks:

1. **Method.** Changes use `POST`, `PUT`, `PATCH` or `DELETE`. A `GET` never changes anything.
2. **Origin.** The `Origin` header must equal the configured game origin exactly. A missing `Origin` is refused on these routes.
3. **Content type.** The body must be `application/json`. That makes the browser ask first (preflight), and the CORS rules above refuse every other origin.

No CSRF token is needed on top: with the exact origin check and the forced preflight, another page cannot send a change with the player's cookie. The session cookie's `SameSite=Lax` adds a layer against other sites (not against sibling hosts).

**Scripts on the game page.** `HttpOnly` keeps a script from reading the cookie, but a script that runs on the game origin can still make logged-in calls. So the game must not run foreign scripts: a Content Security Policy on the game (scripts from its own origin only, `connect-src` its own origin and the API), and names and notes always shown as text. API answers send `Content-Security-Policy: default-src 'none'; frame-ancestors 'none'` and `X-Content-Type-Options: nosniff`.

**Cookie bombing.** A sibling `*.wijma.cloud` host can set many large cookies on `.wijma.cloud`; the browser then sends headers too large and the API refuses them. The `__Host-` prefix does not stop this. It only blocks a player, it steals nothing, and it ends with the move to `soaptank.net`, which has no other hosts. Accepted until then.

**The move to `soaptank.net`.** At launch the game moves to `soaptank.net` and the API to `api.soaptank.net`: again two origins of one site, so the same rules hold. What changes:

- The allow-list gets the new game origin. Whether the old one stays for a while is open choice 4.
- Cookies are bound to a host, so a session on the old API host does not carry over. Players log in once more on the new host.
- The Discord application gets the new redirect address. The old one is removed when the old host is shut.
- Cache rules, the purge token and the rate-limit rule move to the `soaptank.net` zone in Cloudflare.

## 4. Roles and permissions

Three roles. The server works out the role on every request from the session, then checks it before any change.

| Role | Who | How it is given |
| --- | --- | --- |
| Player | Any logged-in account | By logging in |
| Moderator | Accounts the owner appoints | A database row, set by the owner |
| Owner | The maintainer, one account | The Discord user id in the environment variable `SOAPTANK_OWNER_DISCORD_ID`. Not a database row, so a database change cannot make an owner |

A ban is a mark on an account, not a role. It stops publishing and reporting only.

| Action | Player | Banned player | Moderator | Owner |
| --- | --- | --- | --- | --- |
| Browse, subscribe, play, send use counts (no login) | yes | yes | yes | yes |
| Pick a handle (once, at first publish) | yes | no | yes | yes |
| Publish a tank or a new version of **own** tank | yes | no | yes | yes |
| Rename **own** tank, hide **own** tank from own publisher page | yes | no | yes | yes |
| Account library: read and change **own** | yes | yes | yes | yes |
| Report a tank | yes | no | yes | yes |
| Log out, log out everywhere, delete **own** account | yes | yes | yes | yes |
| See the report queue, confirm a report (removes the tank) | no | no | yes | yes |
| Ban and unban | no | no | open choice 5 | yes |
| Appoint and remove moderators | no | no | no | yes |
| Restore a removed tank, undo a moderator's actions in a period | no | no | no | yes |
| See a removed tank | no | no | no | yes |
| End all sessions of another account | no | no | no | yes |

Rules that hold everywhere:

- "Own" is checked against the account in the session, never against an id or author name in the request. Authorship comes from the account, never from the tank (plan G).
- A moderator cannot act on the owner, on another moderator or on their own account (proposed; the plan gives only the owner power over moderators).
- Moderator and owner actions may require Discord two-factor login: open choice 13.
- Every moderator and owner action is written to the moderation log: who, what, which tank or account, when (plan G).
- The permission matrix above is the test matrix for BE6: each row is tried with each role, and the "no" cells must be refused.

## 5. Input checks

The server never trusts what a browser sends (plan G, "Stats").

- **Shared code.** The server decodes and checks a tank with the same code the game uses: the tank code reader and its validation (workstream D), and `tankStats` for tier, health, speed, reward and difficulty. A tier or stat sent by the browser is ignored; the server works it out.
- **Every route that takes a tank** applies the same limits, not only routes that draw: code size, part count (today's validation reads at most 400 parts) and number ranges (positions, scale 25 to 300 %, hit size 100 to 500 %, rotation). A tank that fails is refused whole, never trimmed.
- **Size before parsing.** Each route has a body size cap, checked before the body is read (UNCONFIRMED: 64 KB for tank routes, 4 KB for the rest).
- **Text fields.** Handle, tank name, change note and report reason have length limits and an allowed character set, and go through the name filter (plan G, "Also needed"). They are stored and returned as plain text. The game shows them as text, never as HTML.
- **Unknown fields** in a request are refused, so a client cannot slip in `author`, `role` or `tier`.
- **Ids** (tank, version, handle, week) must match their format before any database read.
- **Lists** have a fixed largest page size (UNCONFIRMED: 50) and a largest page number, so one request cannot ask for the whole table.
- **Database access** goes through Drizzle with bound values only. No SQL is built from strings.

## 6. Request limits

The program keeps nothing in memory between requests (plan, "Backend"), so counters live in the database, in small time buckets that a job clears.

Two layers:

1. **Cloudflare.** One rate-limit rule in front of the whole API host, as a coarse flood guard (the free plan has one rule).
2. **The API.** Limits per account, per device and per address, below.

The client address is read from `CF-Connecting-IP`. That is safe only because the API can be reached through the Cloudflare Tunnel alone. No other ingress, port or node address may lead to it; otherwise the header can be forged. An IPv6 address is counted by its `/64` block, because one connection usually holds a whole block.

The device id is a random id the game makes and keeps on the device. It is easy to change, so it only slows down casual abuse (accepted in the plan, G "Popularity").

| What | Limit (all UNCONFIRMED) |
| --- | --- |
| New versions per tank | 5 a day |
| New tanks per account | 20 a day |
| Reports per account | 20 a day |
| Use reports per device | 60 an hour |
| Use reports per address | 300 an hour |
| Late offline use report | Accepted up to 7 days after the run |
| Same run id sent again | Counted once |
| Login starts per address | 10 a minute |
| Any request per address (API layer) | 300 a minute |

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
- **Purge on removal and deletion.** When moderation removes or restores a tank, or an account is deleted, the API asks Cloudflare to purge the tank's addresses, the publisher page, the packs that hold it and the list addresses it can name (by address; by tag or prefix if the plan offers it). List addresses come in many filter and page variants that cannot all be named, so lists rely on their short cache time. A failed purge is retried by a job and reported to the error tracker.
- **Purge token.** A Cloudflare API token with only "Cache Purge" on the one zone.

## 8. Secrets in k3s

| Secret | Use |
| --- | --- |
| Discord client secret | Swapping the login `code` for a token |
| Cloudflare purge token | Purging cached pages after a removal |
| Error-reporting key (DSN) | Sending errors to the self-hosted tracker |

Not secret, but configuration by environment: the Discord client id, `SOAPTANK_OWNER_DISCORD_ID`, the game origin(s) of the allow-list, the API's own origin, the database path.

No signing key is needed for login: the session id and the login `state` are random values looked up in the database. (If open choice 8 is A, the hash of banned Discord ids needs a key, which is then a fourth secret.)

Rules:

- Secrets are a Kubernetes Secret in the API's namespace, given to the pod as environment variables. How they get there is open choice 6.
- Never in this repository, the image, a build argument, a `NEXT_PUBLIC_*` value, a log or an error report.
- k3s keeps Secrets in its own datastore. Turn on k3s secrets encryption (`--secrets-encryption`) so they are not stored in plain text.
- The pod does not mount a service account token (`automountServiceAccountToken: false`).
- Previews never get production secrets.
- A leaked secret is replaced in Discord or Cloudflare first, then in the Secret, then the pod is restarted.

The pod is hardened like the game's (see [deployment.md](deployment.md)): non-root user, read-only root file system, writable only on `/tmp` and the database volume. A network policy lets in only the tunnel and the uptime check. Going out, it allows DNS, the error tracker and HTTPS (port 443) to the internet for Discord and the Cloudflare API; a plain network policy cannot name hosts, so a tighter limit needs an egress proxy or IP ranges (left to BE9).

## 9. Logs and personal data

**Logged per request:** time, method, path, status, duration, account id if logged in, client address.

**Never logged:** cookies, `Authorization` headers, the login `code` and `state` (the query of `/auth/` routes is cut off), Discord tokens, request bodies, secrets.

**Error reports** go to the self-hosted tracker with cookies, headers, bodies, URL queries and the client address removed.

**Personal data kept:**

| Data | Why | How long |
| --- | --- | --- |
| Discord user id | To know the account at login | Until account deletion |
| Handle | Public author name | Until account deletion |
| Session rows (hash, times) | Login | Until logout, expiry or deletion |
| Account library (private tanks) | Follows the player across devices | Until deleted by the player, or account deletion (open choice 7) |
| Reports filed (reporter account) | Moderation, abuse of reporting | See account deletion |
| Moderation log | Undo, accountability | For good; names accounts by internal id |
| Ban mark | Ban scope | Until unbanned; across deletion is open choice 8 |
| Client address in request logs | Abuse and limits | Open choice 9 |
| Request-limit counters (address, device) | Limits | Until their time bucket ends (at most a day) |
| Run ids of use counts | Counting a run once | Until the late-report window (7 days) has passed; not linked to an account |

**Account deletion (plan G, G17).** Any account can delete itself, banned or not. On deletion:

- The Discord id and the handle are erased for good. Published tanks stay, shown under "deleted user" (decided). That includes the publisher credit in the copies kept by weekly packs (plan G, "Packs"); those copies are changed and the cached pages purged (section 7). Whether the freed handle can be taken by someone else is open choice 12.
- All sessions end.
- Private library tanks: open choice 7.
- Reports the account filed stay, with the reporter replaced by "deleted user".
- The moderation log keeps its internal ids; an internal id says nothing once the Discord id is gone.
- **Backups.** Erased data stays in older backup copies until they age out. After a restore from backup, deletions made since that backup are made again from a list of deleted internal ids (no personal data in that list).

A short privacy page is needed once login stores a Discord id: open choice 10.

## 10. Threats and what stops each

| Threat | Stopped by |
| --- | --- |
| Forged login response (victim logged into attacker's account) | `state` bound to the browser by cookie, one use, 10 minutes (section 1) |
| Stolen OAuth `code` from logs or history | `code` is one use and only works with the client secret; `/auth/` queries are not logged |
| Open redirect after login | `return` is a known area only, target built from the configured origin |
| Script on the game page (XSS) | Names and notes shown as text only; a CSP on the game; `HttpOnly` keeps the cookie itself from being read (a script could still make calls, so the CSP matters) |
| Session stolen from a database copy or backup | Only the hash of a session id is stored |
| Another site publishes or reports as the player (CSRF) | Exact `Origin` check, JSON-only bodies with preflight, `SameSite=Lax` (section 3) |
| Cookie bombing from a sibling host | Accepted until the move to `soaptank.net` (section 3) |
| Owner's or a moderator's Discord account taken over | Open choice 13 (two-factor); the owner can end sessions and undo actions |
| A sibling `*.wijma.cloud` host or a preview calls the API with the cookie | Not in the CORS allow-list; `Origin` check refuses it |
| A sibling host overwrites the session cookie | `__Host-` prefix |
| Player edits another player's tank or acts as moderator | Ownership and role checked from the session on every change (section 4) |
| Database edit makes someone owner | Owner comes from the environment, not the database |
| Moderator account taken over | Owner ends its sessions, removes the role and undoes its actions for a period (plan G) |
| Fake stats or tier, or an oversized tank | Server works stats out itself with shared code; size, part and range limits (section 5) |
| SQL injection | Bound values through Drizzle only |
| Private answer cached and shown to others | Public routes never read the session; cache rule bypasses all private paths; `no-store` headers (section 7) |
| Removed tank still served from cache | Purge on removal, retried when it fails; short cache times |
| Inflated use counts | Per-device and per-address limits, run id counted once, late-report window. Further inflation is accepted (plan G) |
| Report flood or publish spam | Per-account limits; bans; a report alone removes nothing (plan G) |
| Flood of requests | Cloudflare in front, its rate-limit rule, API limits, body size caps |
| Forged client address | API reachable through the tunnel only, so `CF-Connecting-IP` is trusted |
| Leaked secret | Secrets only in the k3s Secret, encrypted at rest; rotation steps (section 8) |
| Code from a pull request reaches production data | Previews never get production secrets and are not in the allow-list |
| Data loss | Nightly safe backups in the homelab with a tried restore (plan, "Backend") |
| Erased personal data comes back after a restore | Deletions are made again from the list of deleted internal ids |

## Open choices for the maintainer

| # | Choice | Options | Recommended |
| --- | --- | --- | --- |
| 1 | Session lifetime | A. 30 days, renewed on use, at most 90 days in all. B. 7 days, renewed on use. C. 1 year | A: players rarely log in again, and a lost device is still cut off within 90 days or at once by "log out everywhere" |
| 2 | CORS for anonymous public reads | A. `Access-Control-Allow-Origin: *`, no credentials. B. The same exact allow-list as calls with a login | A: the data is public anyway, and it lets previews read the workshop. B does not work behind Cloudflare's cache as is: Cloudflare ignores `Vary: Origin`, so one origin's answer would be served to another |
| 3 | What PR previews talk to | A. No login in previews; public reads from production only. B. A separate staging API with its own Discord application and database. C. Nothing: workshop off in previews | A: no production secret or session ever near PR code; B can be added later if login work needs previews |
| 4 | The move to `soaptank.net` | A. The old game host redirects to the new one from launch day; the old API host keeps answering public reads for a few weeks, for installed copies that still call it. B. A hard switch on one day | A: installed games keep browsing while they update. Either way everyone logs in once more on the new host, since the old game origin is cross-site to `api.soaptank.net` |
| 5 | Who can ban | A. Moderators and the owner. B. The owner only | A: matches the plan's undo design, where the owner can undo a moderator's actions |
| 6 | How secrets reach the cluster | A. The method the homelab repository already uses. B. Sealed Secrets in the homelab repository. C. Created by hand with `kubectl` | A, or B if the homelab has none yet: kept in git, encrypted, and restored with the cluster |
| 7 | Private library tanks on account deletion | A. Deleted with the account. B. Kept without owner | A: they are the player's own unpublished work; the plan keeps only published tanks |
| 8 | A ban across account deletion | A. Keep a keyed hash of the Discord id of banned accounts only, so a new account with that Discord id starts banned. B. Erase fully; a ban ends with deletion | A: otherwise deleting the account undoes any ban. The hash is still personal data in law, so the privacy page must say it is kept, and why |
| 9 | Client address in request logs | A. Kept 7 days, then removed. B. Shortened at once (last part dropped). C. Not logged | A: enough to trace abuse, short enough to say plainly in the privacy page |
| 10 | Privacy page | A. A short privacy page goes live with login (what is stored, why, how to delete). B. Wait for the final terms of step 11 | A: login stores a Discord id from day one, and European privacy law asks for a notice then; the placeholder terms cover publishing only |
| 11 | The `<username>` in imported tank names | A. The Discord display name, read at that one login and used for the names only, never stored. B. Ask for the handle at account creation instead of at first publish. C. A neutral name ("My tank 1") | A: keeps the plan's wording and stores nothing; the player can rename the tanks |
| 12 | A handle after account deletion | A. Held back for good (stored as a hash), so nobody can take on a deleted publisher's name. B. Free for anyone at once | A: the old name may still sit in chats and links; reuse invites impersonation |
| 13 | Two-factor for moderators and the owner | A. Moderator and owner actions only work when Discord reports two-factor login on for that account (`mfa_enabled`, read at login). B. No such check | A: a taken-over moderator account is the worst case the plan's undo exists for; this makes it less likely at no cost |

**Readings of the plan, to confirm with the approval.** These follow from the plan's text but are not its words: the owner comes from an environment variable (BE6 in the step 9 plan); a handle is picked once and does not change; a ban leaves sessions alone; a banned player can no longer rename or hide their own tanks; the moderation log is kept for good; reports stay after the reporter's account is deleted, without the reporter.

## What the maintainer must do in person

| Item | For |
| --- | --- |
| Approve this document | Before BE5 is built |
| Create the Discord application; register the redirect address `https://soaptank-api.wijma.cloud/auth/discord/callback`; later add `https://api.soaptank.net/auth/discord/callback` | BE5 |
| Put the Discord client id and client secret in the k3s Secret | BE5 |
| Give your own Discord user id for `SOAPTANK_OWNER_DISCORD_ID` | BE6 |
| DNS: `soaptank-api.wijma.cloud` through the Cloudflare Tunnel; at launch the `soaptank.net` zone with `soaptank.net` and `api.soaptank.net` | BE9, launch |
| Make sure the API has no way in except the tunnel (no other ingress or node port) | BE9 |
| Cloudflare: the cache rule (public paths only), the rate-limit rule, HTTPS only | BE9 |
| Cloudflare API token with Cache Purge on the one zone, into the k3s Secret | BE9, G14 |
| Turn on k3s secrets encryption | Before the first secret |
| Set up the self-hosted error tracker and uptime check; its key into the k3s Secret | BE8 |
| The persistent volume for the database and the backup target in the homelab | BE2, BE7 |
| The Soap Tank Discord server, for appeals | G16 |
