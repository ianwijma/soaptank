# Deployment

The game runs as two containers in the homelab k3s cluster: the game and its API (the community backend). Both are reached through the Cloudflare Tunnel. The homelab repository (`ianwijma/homelab`) holds the Kubernetes manifests and the Argo CD apps; this repository builds the two images. Releases and the production deploy are in [releasing.md](releasing.md).

| | Production | Preview of PR `<n>` |
| --- | --- | --- |
| Game | `https://soaptank.wijma.cloud` | `https://soaptank-pr-<n>.wijma.cloud` |
| API | `https://api-soaptank.wijma.cloud` | `https://api-soaptank-pr-<n>.wijma.cloud` |
| Game image | `soaptank:X.Y.Z` | `soaptank:pr-<n>-<full head sha>` |
| Server image | `soaptank-server:X.Y.Z` | `soaptank-server:pr-<n>-<full head sha>` |
| Database | Longhorn volume, backed up nightly | own empty volume per PR, deleted when the preview ends |
| Login | the six login variables | none: only `SOAPTANK_NO_LOGIN=true` |
| API outbound traffic | DNS and HTTPS (443) | DNS and the shared egress proxy only (Squid, namespace `egress-proxy`), which lets GitHub's API and Cloudflare Turnstile through and nothing else (decisions 114, 115, 190, 191, 194). Production does not use the proxy (decision 195) |

Both routes are the same: Cloudflare Tunnel, then Traefik's `public` entrypoint, then an Ingress, then a `ClusterIP` Service. There is no tunnel hostname per service, cloudflared does not talk to a pod directly, and the NetworkPolicy lets only Traefik in. Production runs the newest stable release. The previews are described in "Preview deployments".

## The container

`ghcr.io/ianwijma/soaptank` is the Next.js standalone server (`output: 'standalone'` in `next.config.ts`) built by the root `Dockerfile`.

| | Value |
| --- | --- |
| Command | `node server.js` in `/app` |
| Port | `8080`, on `0.0.0.0` (`PORT`, `HOSTNAME`) |
| User | `1000:1000` (numeric, so `runAsNonRoot: true` works) |
| Probes | `GET /healthz` answers `200 ok` |
| Writable paths | `/tmp` and `/app/.next/cache`. Mount an `emptyDir` on each and set `readOnlyRootFilesystem: true` |
| Platform | linux/amd64 only, which is what the cluster runs |

The pages, icons and `sw.js` are built into the image, so the server writes nothing while it serves them. `/app/.next/cache` is where the standalone server keeps Next.js's own cache (image optimisation, fetch cache); with the `emptyDir` it starts empty on every pod.

Build and try it locally from the repo root:

```sh
docker build --build-arg BUILD_COMMIT="$(git rev-parse HEAD)" -t soaptank .
docker run --rm --read-only --tmpfs /tmp --tmpfs /app/.next/cache:uid=1000,gid=1000 -p 8080:8080 soaptank
curl localhost:8080/healthz
```

The build uses Node for `next build` and Bun for the install, with pinned base images (`node:22.23.5-alpine3.24`, `oven/bun:1.3.9-alpine`). Under Bun's own runtime `next build` fails.

### The game's API address

The game finds the community backend through the build variable `NEXT_PUBLIC_WORKSHOP_API_URL`, which `next build` writes into the pages (`src/game/services/workshop-client.ts`). Not set, it is the built-in default `https://api-soaptank.wijma.cloud`; set to an empty value, it turns the workshop off in a local build. The login and moderation addresses use the same origin (every client call goes through `workshopBaseUrl()`).

The root `Dockerfile` has an `ARG NEXT_PUBLIC_WORKSHOP_API_URL`, and `.github/actions/build-image` has an input `workshop-api-url` that becomes that build argument. `.dockerignore` drops `.env*`, so the build argument is the only way in.

| Image | `workshop-api-url` | Compiled-in API |
| --- | --- | --- |
| Preview of PR `<n>` (`preview.yml`) | `https://api-soaptank-pr-<n>.wijma.cloud` | the preview's own API |
| `develop` (`images.yml`) and release (`release.yml`) | not passed | the default, `https://api-soaptank.wijma.cloud` |

An empty or missing input means the default: the Dockerfile unsets an empty value, so an image build cannot turn the workshop off. The address is compiled in, so a manifest or an environment variable of the pod cannot change it; moving the API means a new build. The workshop's own address is not pinned anywhere else: `sw.js` only handles same-origin GET requests, and `next.config.ts` sets no Content-Security-Policy.

### The game's feedback setting

The Feedback dialog needs the Cloudflare Turnstile **site key**. Decision 118: it is an environment variable set on the deployment and read at run time, never baked into the image, so one image serves every deployment. It belongs to the **game's** container (the site), not to the API (the API takes Turnstile's *secret* key, step 5 of "Putting the backend on the homelab").

| Variable | On | Secret | Meaning |
| --- | --- | --- | --- |
| `SOAPTANK_TURNSTILE_SITE_KEY` | the game's Deployment | no (the key is public) | Read on every request by `GET /feedback-config` (`src/app/feedback-config/route.ts`, `Cache-Control: no-store`), which answers `{"turnstileSiteKey": <key or null>}` to the dialog. Not set, or empty: `null`, and the dialog shows its Unavailable state (decisions 108 and 118). UNCONFIRMED name (as the code says) |

Set it on every deployment of the game that should offer feedback. It is plain configuration, so a change needs a new pod start but no new image. A preview's game deployment gets it from the homelab repository's preview overlay (the same public key as production, decision 190); this repository does not record the key.

The test build of the browser tests (`SOAPTANK_TEST_LOOK=1`, folder `.next-test`) is never deployed: `next.config.ts` refuses the flag for images, releases, previews and Vercel.

## The backend container

The community backend (`server/`: Bun, Hono, Drizzle, SQLite) is a second container, in the same homelab cluster behind Cloudflare, like the game (maintainer decisions of 2026-12-06: no rented VPS). Its production address is `https://api-soaptank.wijma.cloud` (decision 70); a preview has its own, see "Preview deployments". The program only knows its own address from `SOAPTANK_API_ORIGIN`, so for the server a later switch is Cloudflare and the manifest, not code (the game's address for it is a build setting, see "The game's API address"). The production API is not confirmed live: its manifests are still a draft in the homelab repository, and the steps to put it on the cluster are in "Putting the backend on the homelab" below. They are done in person. This repository builds the images (`images.yml`, and `release.yml` for a release) and, for a stable release, sets both tags in the homelab when the kustomization has an entry for the server (step 1); without the entry only the game is deployed. A preview's API needs its own manifests in the homelab too; until they are committed, a preview's API address does not answer (see "Preview deployments").

`server/Dockerfile` builds it from the repository root, because the server imports the game's own rule code (`src/game/core`, `src/game/simulation`, `src/game/data`).

| | Value |
| --- | --- |
| Command | `bun index.js` in `/app`: one bundle of the server, its packages and the rule code (`bun run server:build`), so the image has no `node_modules` |
| Port | `8080` (`PORT`), on every interface (`HOST`) |
| User | `1000:1000` (numeric, so `runAsNonRoot: true` works) |
| Probe | `GET /healthz` answers `200 ok` while the database answers a query and has run exactly the migrations this image has, else `503 database unavailable` (see "Monitoring") |
| Data | One SQLite file, `DATABASE_PATH` (`/data/soaptank.sqlite` in the image). Mount the persistent disk on `/data`, writable for uid 1000 (`fsGroup: 1000`). The root filesystem can be read-only; the server also writes `/data/*.sqlite-wal` and `-shm` next to the file |
| Stop | `SIGTERM`: requests under way finish, then the data file is closed |
| Platform | Whatever the base image gives; the cluster runs linux/amd64 |

Only one replica may run: SQLite is one file on one disk.

Configuration is by environment variables only, read once at start (`server/src/config.ts`); a wrong value stops the start with a message naming the variable:

| Variable | Default | Meaning |
| --- | --- | --- |
| `PORT` | `8080` | Port to listen on, 1 to 65535 |
| `HOST` | `0.0.0.0` | Interface to listen on |
| `DATABASE_PATH` | `./data/soaptank.sqlite` | The SQLite file, or `:memory:` |
| `SOAPTANK_GAME_ORIGIN`, `SOAPTANK_API_ORIGIN`, `SOAPTANK_DISCORD_CLIENT_ID`, `SOAPTANK_DISCORD_CLIENT_SECRET`, `SOAPTANK_OWNER_DISCORD_ID`, `SOAPTANK_BEHIND_CLOUDFLARE` | none | The login (docs/backend-security.md, section 8). All six or none; `SOAPTANK_BEHIND_CLOUDFLARE` may also be set alone, without a login, as in a preview (decision 197: it then only decides whether the feedback limit counts by `CF-Connecting-IP`, and no login starts). There is no secret ban key any more (decision 167): a variable `SOAPTANK_BAN_HASH_KEY` left in an old Secret is ignored. The image runs with `NODE_ENV=production`, and a production start **without** them stops with `startup_failed` unless `SOAPTANK_NO_LOGIN=true` |
| `SOAPTANK_NO_LOGIN` | none | `true` starts a production container without a login on purpose (a preview, a trial). A complete login together with `true` is refused. UNCONFIRMED name |
| `SOAPTANK_APPEAL_URL` | the Soap Tank Discord server, `https://discord.gg/TVqJdFJNE9` (decision 162) | Optional. The invite link a banned player is sent to. Only a `https://discord.gg/` link is accepted; any other host stops the start. Not part of the all-or-none rule of the login variables |
| `SOAPTANK_CLOUDFLARE_ZONE_ID`, `SOAPTANK_CLOUDFLARE_PURGE_TOKEN` | none | Optional, together or not at all; the token is secret and needs the login's `SOAPTANK_API_ORIGIN`. Set: a removal, the owner restoring a removed tank, a deleted account, a returning account, an erasure and the undo of a period of a moderator's actions also purge Cloudflare's copy of the changed addresses. Not set: nothing is purged and the 60 seconds (a pack: a day) are the fallback. UNCONFIRMED names |
| `SOAPTANK_FEEDBACK_GITHUB_TOKEN`, `SOAPTANK_TURNSTILE_SECRET`, `SOAPTANK_FEEDBACK_HASH_SECRET`, `SOAPTANK_FEEDBACK_REPOSITORY` | none | Optional settings of `POST /api/feedback` (decisions 86, 87 and 119): a fine-grained GitHub token for the feedback repository with Issues and Contents, read and write (decision 2; Contents commits a report's files to the `attachments` branch, decision 4), Cloudflare Turnstile's secret key, a random secret for the address hashes of the rate limit, and the feedback repository itself as `owner/name` (today `ianwijma/soaptank-feedback`; not a secret, read when the server starts, never in the image; no default is recorded, so set it on every deployment, previews included). Feedback is **off** unless all four are set: the server still starts, and the route answers `503`. A repository value that is set but not `owner/name` stops the start and names the variable, as every other wrong value does. It needs no login (a preview has none): it accepts the origins `https://soaptank.wijma.cloud` and `https://soaptank-pr-<n>.wijma.cloud` only, and Turnstile's answer must name the request's own host. The per-address limit trusts `CF-Connecting-IP` only when `SOAPTANK_BEHIND_CLOUDFLARE` is `true`, and counts an IPv6 address by its /64, as the login and use-report limits do. The setting is read with the login's or, without a login (a preview), on its own (decision 197); a request without the header falls back to the connection's own address, then to one shared key. Otherwise (the setting off or not set) no address is used at all, neither the header nor the connection's own address: every report counts against one shared counter (decision 112). Details over 32 KB, 8 levels or 1,000 values, and a report whose rendered issue body would pass GitHub's 65,536 characters, are refused with `413` before they count. **Attachments (level 2):** a report may carry the files `screenshot` (WebP or JPEG, at most 250 KB), `profile` and `run` (gzipped JSON, at most 500 KB each and 5,000 KB unzipped), each once; the kind is read from the bytes, and a screenshot's container must name a picture size (at least 1 px a side; there is no upper limit in pixels, decision 124) and hold picture data, not headers alone. A wrong kind, another file, a `Content-Type` with more than one boundary or more than 7 multipart parts is `400`, a file over its cap `413`, before anything counts. The issue is made first; then the files are committed, one commit per report, to `attachments/<issue number>/` on the `attachments` branch (decision 122), at most 3 tries on a concurrent write (decision 123), and the issue is edited to link them. The backend creates that branch when it is missing, which needs the repository to hold at least one commit. When the commit fails the report is still sent (`201`) and the issue says the files could not be stored (decision 121). A report GitHub clearly refuses (a 4xx answer; the route answers `502`) gives its hit back, and no file has been written then; one with a 5xx answer (GitHub's own error, or a gateway's 502 or 504) or whose answer is lost (a timeout or dropped connection) keeps it, also `502`, as the issue may exist. **Manual check after deploy (owner):** send a report with a screenshot and check, signed in, that the screenshot shows inline in the issue of the private repository; a test cannot check this. The token, Turnstile's secret and the hash secret go in the Kubernetes Secret; the repository is not a secret and is plain configuration in the Deployment's environment (step 5). None of the four is logged. The Turnstile **site key** is not a variable of the API: the game's own deployment reads it (see "The game's feedback setting"). The steps the maintainer does once before launch are in "Before the first public release: feedback". **Limits (decisions 111 and 112):** the release's are 10 reports an hour per address and 50 a day in total; each instance counts on its own, in its own database. Without `SOAPTANK_BEHIND_CLOUDFLARE` there is no trustworthy address, so all players share one hourly counter; a preview sets it to `true` (decision 197), so each player has their own counter, as in the release. **Preview limits (decisions 197 and 198):** a request with a preview `Origin` (`soaptank-pr-<n>`, never the body's `previewPr`) to an instance with no login gets double the numbers, per player: 20 reports an hour and 100 a day. The release always has a login, so it applies 10 and 50 whatever origin the request names; there is no setting for this (decision 196's tenfold limits are replaced). **Labels (decision 113):** every issue gets `from-game`, the kind `release` or `preview`, the version and, when one was picked, the category `bug`, `idea` or `other`. The version label is `pr-<n>` for a preview, taken from the request's allowed `Origin` host only (the backend's image carries no PR number), and for a release `v<x.y.z>` only when the report's plain `x.y.z` equals the backend's own `package.json` version, baked into its bundle; anything else gets no version label, so a client cannot create labels. The client's values stay in the issue body. **Previews (decisions 17, 110, 114 and 190):** a preview supports feedback and gets the three secrets and the repository setting. Its report goes to the same repository as a release's (the same `SOAPTANK_FEEDBACK_REPOSITORY` value, today `ianwijma/soaptank-feedback`), with the label `preview` and a link to the PR. **A preview's API pod needs outbound access to exactly two hosts:** `api.github.com` (create the issue and commit its files) and `challenges.cloudflare.com` (Turnstile's siteverify), both HTTPS (port 443). A preview's API has no direct outbound traffic (see 4b): it reaches those two hosts through the shared egress proxy (decisions 114, 115, 190 and 191), set by the standard `HTTPS_PROXY` variable on previews only (decision 192; Bun's `fetch` honours it, checked on Bun 1.3.9). The preview's three secrets are in the Secret `api-feedback-secrets`, one SealedSecret sealed cluster-wide that holds only those three keys (decision 193; script `kubernetes/apps/soaptank/preview/seal-feedback-secrets.sh` in the homelab repository). This is built in the homelab repository, pending the merge of its two pull requests. UNCONFIRMED names |
| `HTTPS_PROXY` | none | Previews only (decision 192): `http://egress-proxy.egress-proxy.svc.cluster.local:3128`, the shared egress proxy. Bun's `fetch` reads it, so the API's outgoing HTTPS calls (GitHub's API, Turnstile) go through the proxy; there is no own setting and no code. Not set on production (decision 195) |
| `SOAPTANK_BACKUP_DIR` | none | The folder the `backup` job writes to when no folder is given on the command line (see "Backups"). The backup CronJob needs it |
| `SOAPTANK_BACKUP_KEEP` | `14` | How many `soaptank-*.sqlite` backups the folder keeps; the oldest beyond that are deleted by the next backup. UNCONFIRMED starting value |
| `SOAPTANK_ERROR_REPORT_URL` | none | Optional. An `http` or `https` address that failures are posted to as JSON (see "Monitoring"). Not set: nothing is posted |
| `SOAPTANK_ERROR_REPORT_TOKEN` | none | Optional, secret. Sent as `Authorization: Bearer <token>` to that address. Needs the address |

### What it checks of a tank

A tank code that comes in goes through `checkTankCode` (`server/src/tank-submission.ts`), which imports and runs the game's own code, never a copy: `decodeBuildCode` (the one standard text and its limits), the editor's rules for each role the tank is marked for (`creatorEditError`, `creatorSavePrerequisite`, `editorSaveCheck`: a bubble, a weapon for a tank the player drives, 100 complexity, the top level's gun points, one behavior, nothing past the edge) and `tankStats` for each marked role. Tier and stats come from the build alone; the sender's numbers are never read. A tank marked for neither role is refused. A request that carries a tank is limited to `MAX_TANK_REQUEST_BYTES` (`server/src/limits.ts`; the program also reads no body larger than that), and a test fails if the server source defines a rule of its own or imports anything from the game outside `core`, `simulation` and `data`.

`e2e/server-stats.spec.ts` shows the browser and the server give identical stats: the 75 built-in tanks and a set of abusive builds (stacked, tiny, scattered, at the limits) are run in Chrome (V8) and in Bun (JavaScriptCore), and the codes, the editor path's stats and the server's verdict and stats must be equal.

### Public reads

The workshop's browse and tank data are public reads (`server/src/routes/tanks.ts`, `routes/public.ts`). They never read a login, so the answer is the same for everyone, and any site may read them without a cookie. Cloudflare may keep a `200` for a short time. Everything else is `no-store`.

| Address (API host) | Answer |
| --- | --- |
| `GET /tanks[?tier=<1-6>][&type=player\|enemy\|both][&q=<text>][&publisher=<id>][&sort=newest\|updated\|most-used\|most-used-recent][&page=<n>]` | A page of 20 cards: name, publisher (`id` and handle, both `null` for a deleted account), version, code, tier, level from which a player can use it, role marks, overall and recent use. No tier is every tier ("All"). `player` and `enemy` keep tanks marked for that role (both-marked ones too), `both` only tanks marked for both. `q` is one search over tank names and publisher handles (a part of the text, case ignored, 1 to 64 characters). A removed tank is never in it, and neither is a tank its publisher hid: that one is reached by its own address only |
| `GET /tanks/<id>` | The tank with its latest version (code, note, stats) and the list of versions |
| `GET /tanks/<id>/versions/<n>` | The same, with version `n` |

| Header | Value |
| --- | --- |
| `Access-Control-Allow-Origin` | `*`; never `Allow-Credentials` |
| `Cache-Control` | `public, s-maxage=60` on a `200` (a week's pack, `GET /packs/<week>`: `s-maxage=86400`); `no-store` on every error, on `/healthz` and on every address under `/auth`, `/me`, `/moderation` and `/uses` (`private, no-store`). `server/test/cache-policy.test.ts` fails if a GET address is added that is in none of these groups |
| `X-Content-Type-Options`, `Content-Security-Policy` | `nosniff`, `default-src 'none'; frame-ancestors 'none'` |

An unknown or repeated part of a list address is refused with `400`, a number has one spelling (`01` is refused), and a tank's address takes no query at all, so no one can make endless distinct cached copies of one answer, and a purge by address reaches every copy. A list can still be spelled with its parts in another order or with a default written out; lists rely on their short cache time, not on a purge. Pages stop at 1000. The Cloudflare cache rule that lists these paths (and bypasses all others) is step 7 of "Putting the backend on the homelab". The page size, the `s-maxage`, the sort names and the API's own addresses are UNCONFIRMED starting choices.

### Monitoring

Self-hosted in the homelab (decision 11). The code (`server/src/monitoring.ts`, `health.ts`) chooses no service and needs no account; what it gives is three things for whatever the maintainer sets up.

**Logs.** One JSON object per line: `{"time","level","event",...}`, `info` and `warn` on the standard output and `error` on the error output. Decision 103 (docs/decisions.md): the request log is not kept centrally. It lives only in the container's own rotating log on the server and is stored nowhere else. No retention or rotation limit is configured in the homelab; which limit then applies (presumably the Kubernetes default of 10 MB per file and 5 files) is not verified (decision 103 only says the exact limit is looked up and shown to the maintainer). This replaces the earlier idea that a cluster log collector would read the lines. Events: `request` (one `info` line for every request, `/healthz` and unknown addresses too, written when the answer is made: `method`, `path`, `status`, `durationMs` and, only for a request that is logged in, `accountId`, the account's internal id; see below), `listening`, `startup_failed` (the program could not start: configuration, data file or migration; exit code 1), `job_failed` (a scheduled job threw; exit code 1; the job's name is in `job`), `request_failed` (an unhandled error in a request: `method`, `path` and the error's `name`, `message` and `stack`; the caller gets `500 {"error":"internal"}` and nothing else), `cache_purge_failed`, `cache_purge_retried`, `cache_purge_given_up` and `cache_purge_not_recorded` (see "Retrying a failed purge"), `discord_call_failed`, `error_report_failed` and `error_report_refused` (the hook below could not deliver), `healthz_failed` and `healthz_recovered`, and `stats_recalculation_started`, `stats_recalculated` and `stats_recalculation_failed` (see "Stored tiers and the stat formulas"). A line never holds a query string, a header, a cookie, a request body or an address (decision 76); the path of a request is the path only. (Since the feedback route, an address is touched in two more places, neither of them a log line: a keyed hash of it is stored in `feedback_hits`, decision 86, and the address itself is sent to Cloudflare Turnstile as `remoteip`, when it is trusted.) A job's result is still its own one line of JSON on the standard output.

**The request line** (`server/src/request-log.ts`; docs/backend-security.md, section 9: "time, method, path, status, duration, account id if logged in"). `{"time","level":"info","event":"request","method","path","status","durationMs"}` and `accountId` when the request is logged in, nothing else: no query (it may hold a tank code, a login `code` or `state`), header, cookie, body, token, Discord id, name or address. `accountId` is the account's internal id, taken from the session the routes behind a login already read (and for a login, a log out and a log out everywhere, from the account they act on); a public address never reads a session for the log, so a cookie sent to one is not an account id. A request with no session, or an expired one, has no `accountId`. `/healthz` is logged like any request (UNCONFIRMED: the design does not name it; a probe every ten seconds is about 8,600 lines a day, which all land in the container's own rotating log, decision 103). An unhandled error still has its own `request_failed` line besides the request line, which says `500`. The tests of the backend (`bun run test:server`) preload `server/test/quiet-logs.ts`, which drops `info` and `warn` lines, so thousands of request lines do not drown their output; a test that looks at the log hands in its own sink.

**An error-report hook, off by default.** With `SOAPTANK_ERROR_REPORT_URL` set, every `error` line is also posted as the same JSON (`Content-Type: application/json`, with `Authorization: Bearer <SOAPTANK_ERROR_REPORT_TOKEN>` when that is set) to the address, with a 5 second timeout. At most 30 a minute are posted; the log has every one and the next post says how many were left out (`leftOut`). A failed post is a `warn` line with the kind of error only (`name`, never its message, which could echo the token), never an error of its own. The token must be visible ASCII with no spaces. The hand-over is in one place, `logEvent` in `server/src/monitoring.ts`, whatever wrote the line, so `healthz_failed` is posted too (once for each change of state, within the 30 a minute) and no call site can forget it. An `error` line written synchronously while the hook is handling a line is only logged, so the hook cannot start itself again; the built-in hook only ever writes `warn` lines when the tracker fails (a custom hook that writes `error` lines later, from a callback, is not covered by that guard, only by the 30 a minute). Tests: `server/test/error-lines.test.ts`. A pod that is stopped waits up to 5 seconds for reports still on their way. `http` is allowed for an address inside the cluster. This is a plain webhook: pointing it at a self-hosted tracker means a small receiver in front of it, or a tracker with a generic JSON input; choosing one is for the maintainer (UNCONFIRMED: the variable names, 30 a minute, 5 seconds, 500 characters of message and 3000 of stack).

**Uptime.** Point the self-hosted uptime check at `https://api-soaptank.wijma.cloud/healthz`: `200 ok`, always `Cache-Control: no-store`. It is `503 database unavailable` when the data file does not answer a query, or has run a different number of migrations than this image has (a file from before an update, or from a newer image after a rollback: the pod must not be sent traffic). What was wrong goes to the log as `healthz_failed`, once when the state changes, and `healthz_recovered` when it ends. The same address is the Kubernetes liveness and readiness probe. It does not check Discord, Cloudflare or the disk's free space.

### Putting the backend on the homelab

Everything here is done by the maintainer, in person, in this order. The code and this repository touch no real service: no Discord application, no DNS, no tunnel, no Cloudflare zone, no cluster. The manifests (Deployment, Service, volume, CronJobs, Secrets) live in the homelab repository (`ianwijma/homelab`), not here. Values marked UNCONFIRMED are starting choices that need your decision.

**1. The image.** `images.yml` builds `ghcr.io/ianwijma/soaptank-server` (UNCONFIRMED name) after CI passes on `develop`, tagged `sha-<short sha>` and `develop` (moves; never deploy it). A release (`release.yml`) also builds it from the release commit and pushes it as `soaptank-server:X.Y.Z`, the same version as the game's `soaptank:X.Y.Z` and its only tag. **For a release, the release run pins `ghcr.io/ianwijma/soaptank-server:X.Y.Z`** in the same homelab commit as the game, from a second `images` entry (`ghcr.io/ianwijma/soaptank-server`) in `kubernetes/apps/soaptank/production/kustomization.yaml`; the API Deployment and its four CronJobs take their tag from that one entry. If the entry is missing, the run deploys the game, warns, and the server must be pinned by hand. The GitHub Release names both images and digests. Between releases, pin a `sha-` tag by hand, e.g. `sha-85092a8` (what the entry holds today, per the homelab draft). Both packages, `soaptank` and `soaptank-server`, are **public**: the homelab pulls them without a pull secret, so no `imagePullSecret` is needed (an anonymous read of both worked on 2026-12-10; the package settings could not be read). The API Deployment and all four CronJobs (`weekly-pack`, `rollup`, `purge-retry` and `backup`) use the **same** tag, always changed together, so a job never runs a different schema than the API. The first start with a new image runs its migrations; rolling back to an older image against a migrated file makes `/healthz` answer 503 (see "Monitoring"), so restore the backup from before the update instead of rolling the image back (see "Backups").

**2. The Discord application** (https://discord.com/developers/applications → New Application).
- Name it as players should see it on the "Authorize" screen.
- OAuth2 → Redirects: add exactly `https://api-soaptank.wijma.cloud/auth/discord/callback`. The scope the program asks for is `identify`, nothing else.
- Copy the **Client ID** (`SOAPTANK_DISCORD_CLIENT_ID`) and, with "Reset Secret", the **Client Secret** (`SOAPTANK_DISCORD_CLIENT_SECRET`; shown once; secret).
- No bot, no intents, no permissions are needed.

**3. The owner's Discord id.** Discord → Settings → Advanced → Developer Mode on, then right-click your own name → Copy User ID: digits only. That is `SOAPTANK_OWNER_DISCORD_ID` (set in the Secret or the manifest at deploy time; the id is never written in this repository). The owner is whoever logs in with that id, never a database row.

**4. The route and DNS for `api-soaptank.wijma.cloud`.** The route is the Cloudflare Tunnel's existing route to Traefik's `public` entrypoint. There is no tunnel hostname per service. In the homelab add an Ingress for the host `api-soaptank.wijma.cloud` on that entrypoint, and a `ClusterIP` Service for the API pod (port 8080). In Cloudflare DNS the hostname needs a proxied CNAME to the tunnel (UNCONFIRMED: who creates it). After it is up, `https://api-soaptank.wijma.cloud/healthz` answers `200 ok`. Every request still arrives through Cloudflare, and Traefik passes `CF-Connecting-IP` on, so set `SOAPTANK_BEHIND_CLOUDFLARE=true`. Never `true` if the pod can also be reached without Cloudflare, and never `false` behind it (all players would share one counter).

**4a. Only that route reaches the API** (backend-security.md, section 6, the paragraph after the two layers of limits; and "What the maintainer must do in person"). The only way in is tunnel, Traefik's `public` entrypoint, Ingress, `ClusterIP` Service. Give the API no NodePort, LoadBalancer or hostPort. Traefik's `public` entrypoint itself must be reachable only from cloudflared: if it is exposed on the node or the LAN, a request could skip Cloudflare and forge `CF-Connecting-IP`. Otherwise Cloudflare's rate-limit rule, cache rule and HTTPS-only setting can be walked around, and `SOAPTANK_BEHIND_CLOUDFLARE=true` would trust a header anyone can send. Check from outside the cluster: the node's address on port 8080, any node port and Traefik's public entrypoint port on the node do not answer for the API host, while `https://api-soaptank.wijma.cloud/healthz` does.

**4b. The NetworkPolicy** (backend-security.md, section 8, the last paragraph). One policy in the API's namespace. In: only Traefik's pods (the uptime check goes through the public address). Out, production: DNS and HTTPS (port 443) to the internet, for Discord, the Cloudflare API and the error tracker (if `SOAPTANK_ERROR_REPORT_URL` is set). A plain NetworkPolicy cannot name hosts, so a tighter limit on the outgoing side needs an egress proxy or IP ranges (left open in the security document, BE9). Out, preview (decisions 114, 115, 190 and 191; built in the homelab repository, pending the merge of its two pull requests): DNS and TCP 3128 to the shared Squid proxy in the namespace `egress-proxy` (decision 194), nothing else. The proxy allows only `CONNECT` on port 443 to `api.github.com` and `challenges.cloudflare.com`, so previews can send feedback (decision 110, `docs/feedback-plan.md`). The cluster's network rules match IP ranges only and cannot name hosts, which is why the proxy is used (decision 115). The API reaches it through `HTTPS_PROXY` (decision 192). Production's API does not use the proxy and keeps its own policy above (decision 195; BE9 stays open for production). Previews have their own GitHub token and their own hash secret; only the Turnstile secret is shared with the release (decision 199, which replaces decision 117). The three reach a preview, under the same variable names, in the Secret `api-feedback-secrets` (decision 193). **Residual risk:** code of a pull request that runs in a preview holds only the preview's own feedback token (decision 199), never the release's, and can reach only those two hosts.

**4c. k3s secrets encryption** (backend-security.md, section 8, rules; "What the maintainer must do in person": "before the first secret"). Turn on `--secrets-encryption` on the k3s server, so the Secrets of step 5 are not stored in plain text in k3s's datastore. Do it before the first Secret is made; one made earlier has to be rewritten to be encrypted. Check with `k3s secrets-encrypt status`.

**5. Secrets and settings.** Make a Kubernetes Secret (sealed or in your secret store, never in a repository) and the Deployment's environment:

| Variable | Value | Secret |
| --- | --- | --- |
| `SOAPTANK_GAME_ORIGIN` | `https://soaptank.wijma.cloud` | no |
| `SOAPTANK_API_ORIGIN` | `https://api-soaptank.wijma.cloud` | no |
| `SOAPTANK_DISCORD_CLIENT_ID` | from step 2 | no |
| `SOAPTANK_DISCORD_CLIENT_SECRET` | from step 2 | yes |
| `SOAPTANK_OWNER_DISCORD_ID` | from step 3 | no |
| `SOAPTANK_BEHIND_CLOUDFLARE` | `true` | no |
| `SOAPTANK_APPEAL_URL` | optional: the invite link a banned player is sent to (a `https://discord.gg/` link; any other host stops the server at start); the default is the Soap Tank Discord server, `https://discord.gg/TVqJdFJNE9` (decision 162) | no |
| `SOAPTANK_CLOUDFLARE_ZONE_ID`, `SOAPTANK_CLOUDFLARE_PURGE_TOKEN` | step 8; optional | token: yes |
| `SOAPTANK_ERROR_REPORT_URL`, `SOAPTANK_ERROR_REPORT_TOKEN` | optional, see "Monitoring" | token: yes |
| `SOAPTANK_FEEDBACK_GITHUB_TOKEN` | the fine-grained token of "Before the first public release: feedback" | yes |
| `SOAPTANK_TURNSTILE_SECRET` | the secret key of the Turnstile widget (the same step) | yes |
| `SOAPTANK_FEEDBACK_HASH_SECRET` | a random secret for the address hashes of the feedback rate limit (the same step) | yes |
| `SOAPTANK_FEEDBACK_REPOSITORY` | `ianwijma/soaptank-feedback`, strictly `owner/name`; no default is recorded | no |

**Feedback (decisions 86, 87, 119 and 199).** The last four rows belong together: feedback is on only when all four are set. If any is missing the server still starts and `POST /api/feedback` answers `503`. A repository that is set but is not `owner/name` stops the start and names the variable (`server/src/config.ts`). Previews get their own GitHub token and hash secret and share the release's Turnstile secret (decisions 199 and 193), and use the same repository value, and reach GitHub and Turnstile through `HTTPS_PROXY` (decision 192). The Turnstile site key is set on the game's deployment, not here ("The game's feedback setting").

**No secret ban key (decision 167).** The server needs no key of its own: the old `SOAPTANK_BAN_HASH_KEY` is gone, and a copy of it left in a Secret is ignored. A ban holds across an erasure because the account erased while banned keeps its plain Discord id (privacy page and backend-security, section 9); every other erased account loses it. The only secret left to back up for the login is the Discord client secret, with the other secrets of the homelab (the feedback secrets of step 5 are kept there too).

The CronJobs `weekly-pack`, `rollup` and `backup` (step 9) need only `DATABASE_PATH` (and `SOAPTANK_BACKUP_DIR` for the backup): a job, `backup` and `restore` do not serve, so the program does not ask them for the login's variables, which also means a restore after a disaster works without the secrets. Whatever of the login's variables is set must still be valid, and all or none. **`purge-retry` is the exception**: it calls Cloudflare, so it needs the API's whole environment (see step 9).

**6. The volume and the backup folder.** One persistent volume for the data file, mounted on `/data`, writable for uid 1000 (`securityContext.fsGroup: 1000`), with `replicas: 1` and `strategy: Recreate` (two pods would both write one SQLite file). A second folder on the homelab for the backups, mounted into the backup CronJob only. Nothing copies it off-site: decision 104 (docs/decisions.md) supersedes the plan's earlier choice (docs/v2-plan.md, decided 2026-12-06) that a separate system of the maintainer's would copy that folder off the machine. Nightly backup, 14 kept, nothing off-site. The root filesystem may be read-only; mount an `emptyDir` on `/tmp`.

**7. The Cloudflare cache rule** (zone `wijma.cloud` → Caching → Cache Rules). The program says what may be cached in each answer (`Cache-Control`), but Cloudflare only keeps a JSON answer if a rule says so. One rule, hostname `api-soaptank.wijma.cloud`, path starts with `/tanks`, `/packs`, `/exists` or `/publishers/`: **Eligible for cache**, Edge TTL **"Use cache-control header if present, bypass cache if not"**, Browser TTL **"Respect origin"**, cache key unchanged (the query string stays part of it). No rule for any other path: they are not cached by default, and the program sends `no-store` on them anyway. Check with `curl -sI https://api-soaptank.wijma.cloud/tanks | grep -i cf-cache-status`: `MISS`, then `HIT` on the second request. `/healthz`, `/auth`, `/me`, `/moderation` and `/uses` must never show `HIT`. (UNCONFIRMED: the exact names of the settings in Cloudflare's dashboard.)

**7a. The Cloudflare rate-limit rule and HTTPS only** (backend-security.md, section 6, layer 1; and "What the maintainer must do in person"). In the same zone (Security → WAF → Rate limiting rules; UNCONFIRMED: the dashboard's names), one rate-limit rule in front of the whole host `api-soaptank.wijma.cloud`, as a coarse flood guard; the free plan has one rule. The security document gives no numbers, so the threshold is yours to choose (UNCONFIRMED). It sits at Cloudflare's edge and counts per address there; the API's own per-account, per-device and per-address limits are in the program and need no setup. Also set the zone to HTTPS only for this host. Both only help if step 4a holds: a way in around the tunnel walks around them.

**8. The purge token** (optional but wanted: without it a removed tank stays in Cloudflare for up to 60 seconds, a removed tank inside a weekly pack for up to a day). Cloudflare → My Profile → API Tokens → Create Token → custom: **Zone → Cache Purge → Purge**, zone resources **Include → Specific zone → `wijma.cloud`**, nothing else, optionally restricted to the cluster's outgoing address. Copy the **Zone ID** (the zone's Overview page, right column) as `SOAPTANK_CLOUDFLARE_ZONE_ID` and the token as `SOAPTANK_CLOUDFLARE_PURGE_TOKEN`. A purge sends the full addresses (`https://api-soaptank.wijma.cloud/tanks/<id>`) in calls of at most 30. A call that fails does not stop the others; a failed purge is a `cache_purge_failed` line in the log, is retried by the `purge-retry` job (step 9) and never undoes the removal. A maker page asked with `?name=` is another address in the cache and is left to its 60 seconds, like the lists. Try it once after the first start: remove a test tank as a moderator, then fetch its address (`404`, `cf-cache-status` not `HIT`).

**9. The jobs.** Four CronJobs (`weekly-pack`, `rollup`, `purge-retry` and the backup below) on the **same image tag** as the API, command `bun index.js <job>`, `concurrencyPolicy: Forbid`, the same `/data` volume, `DATABASE_PATH` as for the API (no other variable is needed, except for `purge-retry`, below, and the backup's `SOAPTANK_BACKUP_DIR`). The pod that runs a job mounts the same persistent volume, so give the CronJob the same node as the API if the volume is `ReadWriteOnce` (`podAffinity` on the API's label); the data file is WAL, so a job and the API write one file safely.

| Job | Command | Run | Why |
| --- | --- | --- | --- |
| `weekly-pack` | `bun index.js weekly-pack` | every hour, or once a day (it builds only when a Friday 06:00 UTC pack is due, so a late run gives the same pack) | builds the pack of each Friday that has none |
| `rollup` | `bun index.js rollup` | once a day, **after** `weekly-pack` (schedule it at least 15 minutes later than the pack job's time in the day) | folds old day rows into one row; the weekly pack counts the last 7 days and must read them first |
| `purge-retry` | `bun index.js purge-retry` | every 5 minutes (UNCONFIRMED), only when step 8 is set up | tries again the cache purges that failed (see "Retrying a failed purge" below) |

Each prints one line of JSON and exits 0, or logs `job_failed` and exits 1. The exact times are yours to choose (UNCONFIRMED). `purge-retry` is the one job that calls out: it purges Cloudflare, so its CronJob must be scheduled with **the same environment as the API, the server's whole environment** (all six login variables, because the Cloudflare purge needs `SOAPTANK_API_ORIGIN` and the program takes the login's variables all or none, and the two Cloudflare variables of step 8), for example the same `envFrom`. Without step 8 there is nothing to retry and no need for this CronJob; if one runs without the two Cloudflare variables while a purge waits, it fails with `job_failed`, so that is seen.

**Retrying a failed purge** (`server/src/jobs/purge-retry.ts`; docs/backend-security.md, section 7). A purge that fails or takes over 5 seconds is a `cache_purge_failed` line (and goes to the error-report hook), as before, and now also a row in the data file (table `purge_failures`: the API's own paths and times, nothing personal), so a restart of the API loses nothing. Every failure is a row of its own, also for the same paths. The `purge-retry` job takes the rows that are due, oldest first, at most 50 a run: a purge that goes through deletes its row (`cache_purge_retried`, `info`); one that fails again is reported again (`cache_purge_failed` with `attempt`) and waits twice as long as before. Waits: 1, 2, 4, 8, 16, 32, 60 and 60 minutes (the first retry is due a minute after the failure, none waits more than an hour), and after 8 failed retries the purge is given up on: its row is deleted and `cache_purge_given_up` is reported; the 60 seconds of the cache (a pack: a day) are the fallback from then on. The job waits for the reports on their way before it exits (as the program does at a stop), so the error tracker gets them. A failure to write the row is `cache_purge_not_recorded` and never fails the answer. All of these numbers are UNCONFIRMED starting values: the design asks for a retry by a job and gives none.

The fourth CronJob makes the backup, on the same image tag, the same `/data` volume (and node) and the folder of step 6 mounted at `/backups` (`SOAPTANK_BACKUP_DIR=/backups`, optionally `SOAPTANK_BACKUP_KEEP`), command `bun index.js backup`, once a night, `concurrencyPolicy: Forbid`. It is safe while the API runs. The pod must run as uid 1000 and the folder must be writable for it. See "Backups" for what it does and for the restore steps.

**10. After the first start.** `curl https://api-soaptank.wijma.cloud/healthz` → `200 ok`; log in from the game as yourself (you are the owner); then `kubectl logs` shows `listening` and no `startup_failed`. Put the uptime check on `/healthz` (see "Monitoring"). Run one backup by hand and restore it into a throwaway folder before you rely on it. Then check the safeguards of 4a to 4c and 7a once: the node address, the node ports and Traefik's public entrypoint port do not answer for the API host (4a), the NetworkPolicy is applied, `k3s secrets-encrypt status` says enabled, and the rate-limit rule is on.

### Before the first public release: feedback

Feedback (workstream L, levels 1 and 2) is part of the launch gate (decision 100). These are the steps only the maintainer can do. They come from `docs/feedback-plan.md` and the decisions, and from what `server/src/routes/feedback.ts`, `server/src/feedback-attachments.ts`, `server/src/config.ts` and `src/game/services/feedback-client.ts` do. Nothing here is done by this repository.

1. **The private repository.** `ianwijma/soaptank-feedback`, private since 2026-12-06 (decision 16). Check that it exists, is still private and holds at least one commit on its default branch: the backend creates the `attachments` branch itself, but cannot do it in a repository with no commit (step 4).
2. **The labels** (names fixed by decision 113). The backend only sends label names with the issue. It never creates, lists or checks a label. Making these six beforehand is optional but recommended (colours, descriptions):

   | Label | Put on |
   | --- | --- |
   | `from-game` | every report |
   | `release` or `preview` | the kind, one of the two on every report |
   | `bug`, `idea` or `other` | the category, only when the player picked one |

   The **version label** is not a fixed set, so it cannot be made beforehand: `v<x.y.z>` (for example `v2.0.1`; only when the report's version equals the backend's own `package.json` version) or `pr-<n>` (a preview, from the request's `Origin` host). The code relies on GitHub creating a label that does not exist yet when an issue is made with it; it should, but that is not verified here (nothing in this repository tests or records it; the tests use a fake GitHub), so the owner checks the labels of the first reports (step 8). The labels of the triage agent (`triaged` and so on) are level 3, not part of the launch gate.
3. **The fine-grained token** (decisions 2, 23 and 119). A fine-grained personal access token whose repository access is only `soaptank-feedback`, with **Issues: read and write** and **Contents: read and write** (Contents commits a report's files). No expiry (decision 23). It is `SOAPTANK_FEEDBACK_GITHUB_TOKEN`, in the Kubernetes Secret. Revoke it at once if it leaks.
4. **The `attachments` branch.** It does not have to exist beforehand: when GitHub has no such branch the backend makes it, with the first report's files as its first commit (hence the commit in step 1).
5. **The Turnstile widget** (Cloudflare dashboard → Turnstile). The widget's hostnames must cover `soaptank.wijma.cloud` and the preview hosts `soaptank-pr-<n>.wijma.cloud`: the backend accepts a token only when Turnstile's answer names the request's own host. The game asks for the `interaction-only` appearance itself (`feedback-client.ts`), so the player is asked only when Turnstile wants it. The **site key** goes on the game's deployment as `SOAPTANK_TURNSTILE_SITE_KEY` ("The game's feedback setting"); the **secret key** is `SOAPTANK_TURNSTILE_SECRET`, in the Secret.
6. **The hash secret.** `SOAPTANK_FEEDBACK_HASH_SECRET`: a random secret, in the Secret. It keys the hash of each address in `feedback_hits` (decision 86); any non-empty value is accepted. The address itself is never stored.
7. **Set and start.** The three secrets and `SOAPTANK_FEEDBACK_REPOSITORY` on the API (step 5 of "Putting the backend on the homelab"), the site key on the game. `POST /api/feedback` must stop answering `503`, and the Feedback dialog must not show Unavailable.
8. **The owner's manual check** (`docs/feedback-plan.md`, level 2). Send one report with a screenshot from `https://soaptank.wijma.cloud`. Signed in to GitHub, open its issue in the private repository and check that the screenshot shows inline, that the files are under `attachments/<issue number>/` on the `attachments` branch, and that the issue has its labels, the version label included. A test cannot check this.

**Previews.** Feedback works in a preview (decisions 114 to 116, 190 to 194 and 199): the game gets the site key from the homelab preview overlay, and the API sends through the egress proxy (see 4b). The owner's part: the Turnstile widget's hostnames must cover `soaptank-pr-*.wijma.cloud`, or the widget fails in a preview. The homelab changes are built, pending the merge of two homelab pull requests.

### The data

The program brings the data file up to date when it starts (`server/src/migrate.ts`: every migration not yet recorded runs once, in order, in one transaction). The migrations run from `0000` to `0016` today. Migrations are hand-written SQL in `server/src/migrations/`, listed in `meta/_journal.json`, and only ever added: a change to the data is a new file, never an edit of an old one. The tables are in `server/src/schema.ts`; a test compares that file with the migrated database. The image carries the migrations next to the bundle (`/app/migrations`).

**Stored tiers and the stat formulas** (plan, workstream G, "Stats"). The tier, the stats and the formula version of a `tank_versions` row are a cached result of its build; the build is the truth and the server never takes a number from a browser. Each row records the version of the stat formulas it was calculated with (`stats_version`; `STAT_FORMULA_VERSION` in `src/game/simulation/tank-stats.ts` is the program's own, 1 today). When the program starts with a version higher than a row's, it works that row out again from its stored code, with the same function a publish uses (`calculateStoredStats`, built from `statsOfBuild`), and writes the tier, the stats and the new version into it (`server/src/stats-recalculation.ts`). Nothing else of a published version changes (its trigger allows no other column). The rules of the run:
- **One version for each row, not one for the table**, because the column was already there and a row is either done or not: a run that is stopped, or that fails, leaves the rest behind, and the next start takes them up. Migration `0013` only adds an index on `stats_version`, so that the question a normal start asks, "is any row behind?", is one indexed look and no scan; with nothing behind, nothing else happens and nothing is logged.
- **Every version of every tank**, a removed tank's, a hidden one's and an old version's too: a version is fixed for good and its stats follow the current formulas, and a restore finds the tank as the formulas now see it. A pack's own copy (`pack_entries`) is not a cached result (it is the tank as it was that week) and is left alone. A row with a higher version than the program's (an older image started late) is left as it is.
- **Beside the requests.** It starts after the program listens, in batches (at most 100 rows or about 50 ms of calculation each), each batch one short write transaction taken only to write what was already calculated, with a turn for the server between batches. A stop (SIGTERM) ends it between two batches.
- **A build that does not calculate** (it should not happen: the code does not read, the formulas throw, or they give a tier that is not a whole number from 1 to 8, which the table would refuse) keeps its old tier, stats and version, is counted in `failed`, and does not stop the run. It stays behind, so the next start looks at it once more.
- **A failure of the data file** (another program held the write lock past the 5 s wait, say a scheduled job at the moment of a deploy) ends that attempt and is reported; the run is tried again after 30 s, then 60 s, and so on, five attempts in all (UNCONFIRMED starting values), so the tiers do not stay old for the whole life of the process. A stop ends the waiting.
- **Log.** `stats_recalculation_started` (`formulaVersion`) and `stats_recalculated` (`formulaVersion`, `recalculated`, `tierChanged`, `failed`, `interrupted`, `ms`; a `warn` when `failed` is above 0), and `stats_recalculation_failed` (an `error`, when the data file itself failed; the batch that failed is not kept). Counts only: no code, name or id.
- **The cache in front.** The tier lists are cached at the edge for their `s-maxage` (`routes/public.ts`); a tank may show under its old tier there until that passes. Nothing is purged for a recalculation.
- **A new formula version** is the maintainer's change in `tank-stats.ts` together with `tests/tank-stats.test.ts`; the next deploy then recalculates by itself.

| Table | Holds |
| --- | --- |
| `users` | Discord id, handle, stored role (`player`, `moderator`, `owner`), the time of the ban in force, the report block. A deleted account keeps its row: the live Discord id and handle are emptied (a soft delete, so the person can return) and kept in columns no route returns. A full erasure on request empties those too, except that an account with a ban in force keeps its plain Discord id (`ban_discord_id`) so the ban still holds when the person logs in again (decision 167) |
| `bans` | One row per ban: when it was given, by whom, when it ended, and whether it was removed as unjustified. Never erased |
| `sessions` | A login session: only the hash of the cookie's id, the time of the login, the time it expires (30 days, moved on with each use) and Discord's two-step flag |
| `login_states` | A login that has started and not come back: the hash of its `state`, the area to return to, the PKCE verifier. Deleted when used or after 10 minutes |
| `library_tanks` | The account's private library: name and code, plus the kept mark of a tank kept from a removed workshop tank (`kept_maker`, `kept_build`, migration `0016`, decisions 208 and 210) |
| `library_subscriptions` | The account's subscriptions (migration `0015`, decision 185): the tank, the version held, the newest version seen and the weekly pack's date. A reference only, never a copy of a tank |
| `settings` | The server settings the owner can change (a whole number under a key the code knows, such as `publishes-per-day` and `tanks-per-tier`); no row means the default |
| `use_device_buckets` | How many use reports a device sent in an hour (the per-device limit); the key is a hash of the device id |
| `tanks` | One published tank: name, owner, the latest version, hidden-from-publisher-page flag, removal (who, when) |
| `tank_versions` | One version, fixed for good: the full code, the two marks (usable as enemy, usable by player, or both), change note, time. Cached from the build: tier, stats, formula version (recalculated when the formulas change, see "Stored tiers and the stat formulas") |
| `reports` | A report on a tank, who made it, and how a moderator handled it |
| `use_runs` | One counted use of a tank by a run, so a resent report counts once |
| `use_counts` | Uses rolled up by day, version and kind (`chosen` or `pack`) |
| `packs`, `pack_entries` | A built pack and its own copy of each tank as it was that week |
| `moderation_log` | Every moderator action, append only |
| `purge_failures` | A cache purge that failed and waits for the `purge-retry` job (paths and times only; a row is deleted when the retry works or is given up on) |

The database keeps the rules no route may break: tanks, versions, packs, users and the log cannot be deleted; a published version's code, marks, note and time cannot change; a tank keeps its owner; a log entry only ever gets its one "undone" mark; the tank's latest version must exist.

Try it locally from the repo root:

```sh
docker build -f server/Dockerfile -t soaptank-server .
docker run --rm --read-only --tmpfs /tmp -v soaptank-data:/data -e SOAPTANK_NO_LOGIN=true -p 8080:8080 soaptank-server
curl localhost:8080/healthz
```

CI does the same on every pull request (the `server` job of `ci.yml`, `tools/server-image-smoke.sh`): it builds the image and starts it three times with a throwaway `/data` and a read-only root: with `SOAPTANK_NO_LOGIN=true`, with the six login variables set to made-up placeholders (both must answer `GET /healthz` with `200 ok`), and with one login variable missing (it must refuse to start). It prints the container's log when a check fails. The CronJob commands are not started there. A release's checks run it too.

Without Docker: `bun run server:dev` (watches the code) or `bun run server:start`; the file is `./data/soaptank.sqlite` (git-ignored). `bun run test:server` runs the backend's tests, each on a throwaway database.

### Backups

The data file is the only thing to lose. Backups go to a folder in the homelab (plan, section 4): the project builds no off-site copy, and since decision 104 (docs/decisions.md) there is none at all: a nightly backup, 14 kept, nothing off-site. That supersedes the plan's earlier choice (decided 2026-12-06) that the maintainer's own system copies the folder off the machine. The code is `server/src/backup.ts`; both commands are commands of the same program as the jobs.

| Command | Does |
| --- | --- |
| `bun index.js backup [folder]` | Writes `soaptank-<UTC time>.sqlite` into the folder (the argument, else `SOAPTANK_BACKUP_DIR`) and prints one line of JSON (`file`, `bytes`, `pruned`). **Safe while the server runs.** It uses SQLite's `VACUUM INTO`, which reads one consistent snapshot while writers go on (a plain copy of a running database can miss or half-catch the write-ahead log). The copy is written under a hidden `.partial` name, checked (`integrity_check`, `foreign_key_check`, and that it is a Soap Tank database), set to mode `0600` and only then renamed, so the folder never holds a half-made backup. Then it deletes the oldest `soaptank-*.sqlite` files beyond the newest `SOAPTANK_BACKUP_KEEP` (default 14, UNCONFIRMED); no other file in the folder is touched. It does not migrate the data file and never creates one: with no file at `DATABASE_PATH` it fails |
| `bun index.js restore <backup file>` | Puts a backup in place as the data file at `DATABASE_PATH`. **The server must be stopped.** It checks the backup first (the same checks, and that it has no migration this image does not know: a backup of a newer version is refused), refuses while `<file>-wal` or `<file>-shm` is beside the data file (a running or crashed server; a clean stop removes them), moves a data file that is there aside to `<file>.before-restore-<time>` (never deletes it) and renames the new file in place. The next start brings it up to date, like any data file |

Both print the problem on stderr and exit with 1 when they refuse. The tests (`server/test/backup.test.ts`) take a copy while a second process writes in a loop and check that no copy holds half a transaction, restore into a throwaway database, run the two commands as the program runs them, and check every refusal.

**Running it.** One run a day is the plan ("nightly"). A backup needs the data volume, so it runs where the API's volume is: as a CronJob that mounts the same volume (one node, `ReadWriteOnce`) with the same image tag as the API, or as `kubectl exec` into the API pod. The backup folder is a second volume (or host path) in the homelab, mounted at `SOAPTANK_BACKUP_DIR`, outside the data volume, so losing the data volume does not lose the backups. The exact in-person steps (CronJob, volumes, folder) are steps 6 and 9 of "Putting the backend on the homelab".

**What a backup holds.** Everything in the database, so the Discord ids of every account: keep the folder readable by the maintainer's account only (the files are `0600`). There is no secret ban key to keep apart from it any more (decision 167). The Discord id of an account erased while it had a ban, and the old username of a deleted account, are in the backup as plain text, like every other Discord id.

**Restoring, step by step** (the rehearsal is the test above; do it once for real on a copy before it is needed):

1. Stop the API (scale the deployment to 0) so the file is closed cleanly. Stop any job that uses the file.
2. Run `bun index.js restore /backups/soaptank-<time>.sqlite` in a pod or container that mounts the data volume (same image tag as the API, `DATABASE_PATH` set as for the API).
3. Start the API. It migrates the file and `GET /healthz` answers `200`.
4. Know what a restore does: it brings back the database as the backup had it, so a deletion of an account, an erasure on request or any other change made since the backup is back as it was before (decision 195, maintainer, 2026-12-09: "If you roll back the database, it's acceptable that some stuff is back to what it was before"). Nothing makes them again for now. A database-wide answer to restores is an open item (plan, section 9; backend-security, section 9, "Backups").
5. Keep the `.before-restore-<time>` file until the restored server has run for a day, then delete it by hand.

## Images

`.github/workflows/images.yml` builds the images after CI passes on a push to `develop`, and pushes them to GHCR: the game as `ghcr.io/ianwijma/soaptank` and the backend as `ghcr.io/ianwijma/soaptank-server`. Both are public packages, pulled without a secret.

| Tag | Meaning |
| --- | --- |
| `sha-<short sha>` | Immutable, one per commit. For pinning a commit by hand. Both images. |
| `develop` | Moves to the newest build. For humans; never deploy it. Both images. |
| `X.Y.Z` | A release, pushed by `release.yml`: `soaptank:X.Y.Z` (production runs the newest one) and `soaptank-server:X.Y.Z`, built from the release commit with the same version. The release run deploys both: the game's tag and, through the second `images` entry, the server's. With no server entry it warns and deploys the game only (step 1 of "Putting the backend on the homelab"). |
| `pr-<n>-<head sha>` | A preview, pushed by `preview.yml`: both images, the game and the server. Deleted when the PR closes. |

There is no `latest`. It can also be run by hand from the Actions tab (`workflow_dispatch`, `develop` only). The build itself (Dockerfile, labels, cache) is the composite action `.github/actions/build-image`, which `preview.yml` and `release.yml` use too.

### Version label

The main menu (top right) shows the build:

| Build | Label |
| --- | --- |
| Release image (`release.yml`, the commit tagged `vX.Y.Z`) | `v0.1.1` |
| Any other build (develop and preview images, Vercel, local) | `v0.1.1 · abc1234` (short commit) |
| No commit known (e.g. a build outside git) | `v0.1.1` |

`next.config.ts` inlines `package.json`'s version and the commit as `NEXT_PUBLIC_*` values. The commit is the `BUILD_COMMIT` Docker build arg (the image build has no `.git`), else Vercel's `VERCEL_GIT_COMMIT_SHA`, else `git rev-parse HEAD`. A build is a release only when `BUILD_RELEASE=1`: `.github/actions/build-image` sets it from its `release` input, which only the tagged image job in `release.yml` passes. The untagged preflight build (`image-check`, before the version bump) leaves it off, so it shows the old version and its commit.

Two more build values are inlined for the feedback report (`src/components/build-info.ts`, `docs/feedback-plan.md`, section 5). They are not shown in the label.

| Value | Source |
| --- | --- |
| `NEXT_PUBLIC_BUILD_TIME` | The time `next build` ran, ISO 8601 UTC, set in `next.config.ts` |
| `NEXT_PUBLIC_BUILD_PREVIEW_PR` | The preview's pull request number: the `BUILD_PREVIEW_PR` Docker build arg, which `.github/actions/build-image` sets from its `preview-pr` input and the game's image build in `preview.yml` fills with the PR number. Empty for every other build (production) |

## Preview deployments

Any open PR from a branch in this repo can get its own copy of the game and of its API. The homelab's Argo CD ApplicationSet (pull request generator) deploys it; this repo builds the two images.

A preview is the game (`https://soaptank-pr-<n>.wijma.cloud`) and its own API (`https://api-soaptank-pr-<n>.wijma.cloud`), with its own empty database, no login (`SOAPTANK_NO_LOGIN=true`), `SOAPTANK_BEHIND_CLOUDFLARE=true` (it is reached through the tunnel, so feedback counts each player by `CF-Connecting-IP`; decision 197) and no direct outbound traffic: only DNS and the egress proxy, which lets through GitHub's API and Cloudflare Turnstile, so previews can send feedback (decisions 110, 114, 115 and 190 to 194). The game is built to talk to that API (see "The game's API address").

**To get one, add the `preview` label to the PR.** Once both images are built, a comment on the PR gives the game's address, `https://soaptank-pr-<n>.wijma.cloud`, and the API's, where `<n>` is the PR number.

**When it updates.** Every push to a labelled PR builds both images (without waiting for the CI checks, which run as the PR's own CI) from the PR's head commit and updates the comment. Argo CD polls, so the new commit goes live about 3 to 5 minutes after the comment changes. A new push cancels a build that is still running.

**When it is deleted.** Removing the label, closing the PR or merging it deletes the preview (Argo CD stops seeing the PR), and the comment says so. The database goes with it: the preview's volume is deleted. Closing or merging also deletes the PR's images (both packages) from GHCR. Removing the label keeps them, so adding it back on the same commit is quick.

**What a tester can do.** This is the state today (open question for the maintainer: how testers get a login or content in a preview). With no login, the API answers like this:

| Works | Does not work (`503 login_unavailable`) |
| --- | --- |
| The game itself: play, editor, local library | Login. The login button opens the API's `/auth/discord/start`, which shows a bare JSON `login_unavailable` page |
| The workshop's public reads (`/tanks`, `/tanks/:id`, `/tanks/:id/versions/:n`, `/packs`, `/packs/:week`, `/exists`, `/publishers/:id`), open to any origin | Publishing (`POST /me/tanks`), reports, use counting, library sync, subscriptions, handle, settings: everything under `/auth`, `/me`, `/moderation` and `/uses` |
| The workshop's empty states: the database starts empty, with no seed, and nothing can be published into it | Moderation. The 503 has no CORS headers, so the game sees it as "cannot be reached" and the moderation page says the server cannot be reached |

**A fresh database.** A preview's database is kept across pushes to the PR. Migrations that already ran there are not run again: a migration the PR changes after it ran is neither re-run nor noticed (`/healthz` stays 200, and the tables may not match the code). A migration that is removed, or a count that otherwise no longer matches, makes `/healthz` answer 503 and the API gets no traffic, because `/healthz` compares only the number of migrations run with the number the image has. In both cases start over with an empty database: remove the `preview` label and add it again. That deletes the preview's namespace and its volume, so the next deploy starts empty. Expiry and closing the PR delete it too.

**Expiry.** Once a day, the `preview` label is removed from every open PR whose head commit is more than 7 days old (committer date), and the comment says the preview expired. Add the label again to bring it back. Push a new commit first: on a commit that is still too old, the next daily run removes the label again.

**Security.** A preview runs the PR's code in the homelab cluster under `wijma.cloud`, and the repo is public. Two things gate it:

- Only collaborators can add labels, so nobody else can start a preview.
- PRs from forks are ignored completely, label or not. The workflows use `pull_request`, never `pull_request_target`, so fork code would never get a token that can push images or write to the repo anyway.

Review a PR's changes before you label it, and remember that every later push deploys too.

### The contract with the homelab

The addresses and tags are in the table at the top of this file. The tag of both images (`soaptank` and `soaptank-server`) is `pr-<n>-<head sha>`, where `<head sha>` is the full 40-character SHA of the PR's head commit (`github.event.pull_request.head.sha`), not the merge commit. The ApplicationSet `soaptank-previews` builds the same tags from its `{{number}}` and `{{head_sha}}` parameters, and both hostnames from `{{number}}`. The route is the one at the top: Cloudflare Tunnel, Traefik's `public` entrypoint, an Ingress, a `ClusterIP` Service, and a NetworkPolicy that lets only Traefik in. Each PR gets its own volume, login is off and the API goes out only through the egress proxy (decisions 114, 115 and 190 to 194). Changing the tag format, either hostname, the label name, the routing, the volume, the login or the egress means changing the homelab repo at the same time.

Preview images are built without a provenance attestation, so each tag is exactly one package version, and with a `cloud.wijma.soaptank.preview=pr-<n>` label, so a preview's digest never equals a `develop` image built from the same commit. Cleanup covers both packages and deletes only versions whose tags are all `pr-<n>-*`; `sha-*`, `develop`, release (`X.Y.Z`) and untagged versions are never touched. Older commits' `pr-<n>-*` tags stay until the PR closes.

### Workflows

| File | Runs on | Does |
| --- | --- | --- |
| `.github/workflows/preview.yml` | `pull_request`: opened, synchronize, reopened, labeled, unlabeled, closed | Builds and pushes both images (the game with its preview API address), keeps the sticky comment, deletes the `pr-<n>-*` versions of both packages on close |
| `.github/workflows/preview-expiry.yml` | Daily at 04:17 UTC, and by hand | Removes the label from PRs whose head commit is older than `MAX_AGE_DAYS` (7), updates the comment |
| `.github/workflows/ci.yml` | Also `workflow_call` | The checks a release needs to pass first (a preview does not wait for them) |
| `.github/actions/build-image` | Used by `images.yml`, `preview.yml` and `release.yml` | Builds and pushes an image: the game's, or with its `image` and `file` inputs the backend's. Has the input `workshop-api-url` |

A labelled PR runs the CI suite once, as the PR's own CI. The preview builds in parallel and does not wait for it, so a preview can go live from a commit whose checks fail.

Run the expiry by hand from the Actions tab; the dry-run box is ticked by default and only lists what would expire. A label removed by the expiry workflow does not trigger `preview.yml` (GitHub does not start workflows from `GITHUB_TOKEN` events), so the expiry workflow writes the comment itself.

**Deleting images** uses the workflow's `GITHUB_TOKEN` (`packages: write`), which needs this repo to have the Admin role on the package. A package first published by this repo's workflows has it. If the cleanup fails with 403 or 404, open the package's settings, "Manage Actions access", and give this repo the Admin role.
