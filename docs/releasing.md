# Releasing

The [Release workflow](../.github/workflows/release.yml) checks the code, bumps the version, tags it, builds the container image and pushes it, creates a GitHub Release and, for a stable release, deploys it to production ([Deployment](#deployment)). The same system runs the games site (`ianwijma/games`); this is its two-image version.

Each release is:

| What | Where |
| --- | --- |
| The image `ghcr.io/ianwijma/soaptank:X.Y.Z` | GitHub Container Registry, linux/amd64. The tag is the version without the `v`. The game. |
| The image `ghcr.io/ianwijma/soaptank-server:X.Y.Z` | The same registry, platform, tag and release commit. The backend. For a stable release the Deploy job pins it too ([deployment.md](deployment.md), "Putting the backend on the homelab"). |
| The git tag `vX.Y.Z` | On the release commit on `develop`, which sets `"version"` in `package.json`. |
| The GitHub Release `vX.Y.Z` | Its notes start with both image references and their digests, followed by GitHub's generated notes. |
| Production on `X.Y.Z` (stable releases only) | A `Soap Tank: deploy vX.Y.Z` commit on the homelab repository's `develop` branch, which pins both images and which Argo CD syncs. |

A release does not move the `develop` or `sha-…` image tags and there is no `latest` tag: those are the Images workflow's ([deployment.md](deployment.md), "Images"). The release commit is pushed with the workflow's own token, so it starts neither CI nor the Images workflow; the two release images are the only images of that commit.

The version lives in `package.json` only: `bun.lock` does not record it. It is the version of the deployment, not of saves or tank codes.

## Run a release

1. Open **Actions → Release → Run workflow**.
2. Leave the branch on `develop`.
3. Pick a **Version bump** (default `patch`):
   - `patch`: `1.2.3` → `1.2.4`, for bug fixes.
   - `minor`: `1.2.3` → `1.3.0`, for a new feature.
   - `major`: `1.2.3` → `2.0.0`, for breaking changes.
4. Pick a **Release type** (default `prerelease`, so you never deploy by accident):
   - `prerelease`: a release candidate, marked as a prerelease on GitHub and **not deployed**. `1.2.3` + `minor` → `1.3.0-rc.0`.
   - `release`: a stable version, marked as the latest release and **deployed to production**. `1.2.3` + `minor` → `1.3.0`.
5. **Dry run** is ticked by default: it checks and builds everything without pushing, releasing or deploying. Untick it to release for real. There is no approval step after this: an unticked run releases, and a stable one deploys, as soon as its checks are green.
6. **Prerelease identifier** (default `rc`) is only used for prereleases; `beta` gives `1.3.0-beta.0`.
7. Click **Run workflow**.
8. Open the run's summary. The plan is there within a minute: the current and new version, the latest GitHub Release and git tag, the two images that will be pushed (the game's and the backend's), whether production will change, any blockers, and the changes since the last release. Then the CI checks and the image build run side by side.
9. When all of those are green the run continues by itself. To stop it, click **Cancel run** while the checks are still running.
10. Wait for **Build image**, **Build server image** and **Release** to go green and check the new GitHub Release. For a stable release, wait for **Deploy** too: its summary links the homelab commit. Argo CD rolls it out within a few minutes.

One release runs at a time. A second run waits for the first; starting a third replaces the waiting one.

Release candidates, step by step (keep the same **Version bump** each time):

- `minor` + `prerelease`: `1.2.3` → `1.3.0-rc.0`.
- `minor` + `prerelease` again: `1.3.0-rc.0` → `1.3.0-rc.1`, `1.3.0-rc.2`, ...
- `minor` + `release`: `1.3.0-rc.2` → `1.3.0`.
- A bigger bump on a candidate starts a new one: `major` + `prerelease` on `1.3.0-rc.2` → `2.0.0-rc.0`.

`package.json` starts at `0.1.0`, so the first release is for example `patch` + `release` → `0.1.1`.

**To try a change first,** use a preview deployment (the `preview` label on the PR, [deployment.md](deployment.md)), not a prerelease: prerelease images are pushed but run nowhere.

### What the workflow does

- **Plan:** works out the new version (`tools/release/next-version.mjs`) and writes the summary (`tools/release/plan.sh`). It stops on a blocker: the tag or GitHub Release already exists, or a stable version isn't newer than the latest stable GitHub Release.
- **Checks:** once the plan is green, the CI workflow (the whole `ci.yml`, browser suite included, and the backend image started and asked for `/healthz`) and a build of the game's image without push run at the same time.
- **Version:** once every check is green, commits the new version to `develop` (`chore(release): vX.Y.Z`) and pushes a `vX.Y.Z` tag. If `develop` got new commits after the run started, it stops instead.
- **Build image:** checks out the tag, builds the image and pushes it as `X.Y.Z`, with the version, the commit and the commit time as `org.opencontainers.image.*` labels.
- **Build server image:** the same from the same tag for the backend (`server/Dockerfile`), pushed as `soaptank-server:X.Y.Z`, next to **Build image**. The Deploy job pins it for a stable release.
- **Release:** waits for both images, then creates the GitHub Release with both image references, their digests and the generated notes (`tools/release/publish.sh`).
- **Deploy:** for a stable release only, sets `newTag` for both images in the homelab repository, in one commit, and pushes it ([Deployment](#deployment)).

A dry run stops after **Version**, which commits and tags on the runner only. Nothing is pushed, released or deployed; the game's image was built, unpushed, and the backend's image was built and started, by the checks.

### If it fails

- **Deploy failed:** click **Re-run failed jobs**. If production already has the version, it commits nothing and succeeds. A push that keeps being rejected (someone else pushing to the homelab's `develop`) is retried 3 times after a `git pull --rebase`; a rebase conflict on the same lines needs a look at the homelab repository first.
- **Deploy failed: "Production already runs X, which is newer than Y":** the job was re-run for an older release after a newer one deployed (the game's tag or the server's; the check is made for both before anything is edited). It refuses and changes nothing, so an old release cannot roll production back. To go back on purpose, revert the deploy commit (see "Roll back").
- **Build image, Build server image or Release failed:** click **Re-run failed jobs**. It builds the tag that was already pushed, without bumping again. A release that was already created is kept; if the image was built again, the digest in its notes is corrected.
- **Plan failed with "Could not look up" or "Could not check":** GitHub or the remote couldn't be queried, so the blockers weren't checked. Run it again later.
- **Checks failed:** the same checks as CI; fix `develop` and start a new run.
- **Version failed at the push:** `develop` got new commits after the run started. Start a new run; nothing was pushed.
- **"may not run releases":** only the repository owner can release, unless the `RELEASE_ACTORS` repository variable lists your GitHub login.

## Deployment

Production runs from the homelab repository (`ianwijma/homelab`, default branch `develop`). Argo CD syncs `kubernetes/apps/soaptank/production` from `develop` automatically. The image tag is pinned in its `kustomization.yaml`:

```yaml
images:
  - name: ghcr.io/ianwijma/soaptank
    newTag: 1.3.0
  - name: ghcr.io/ianwijma/soaptank-server
    newTag: 1.3.0
```

**Deploy** changes `newTag` of both entries to the new version (without the `v`) with `yq`, commits it as `github-actions[bot]` with the message `Soap Tank: deploy vX.Y.Z` and a link to the release run, and pushes to `develop`. The run summary links the homelab commit. It fails if it can't find or change the game's `newTag`. A missing server entry is a warning, not a failure: the game is deployed, the run summary says the server was not pinned, and `soaptank-server:X.Y.Z` must be pinned by hand ([deployment.md](deployment.md), step 1). If the file already holds the version, it commits nothing and succeeds, so a re-run is safe.

### Which runs deploy

| Run | Deploys? |
| --- | --- |
| Stable release (`release`, dry run unticked), e.g. `1.3.0` | Yes, once the GitHub Release is created. No approval step |
| Prerelease, e.g. `1.3.0-rc.0` | No |
| Dry run | No |
| Push to `develop` (the `sha-…` and `develop` image tags) | No. Those images reach production only if someone pins one by hand |
| PR with the `preview` label | No. It gets its own preview deployment |

**Access:** the job checks out and pushes to `ianwijma/homelab` with the secret `HOMELAB_DEPLOY_KEY`, an SSH private key whose public half is a **write** deploy key on `ianwijma/homelab`. That key can push anything to the homelab repository, so the secret is kept in the `production` environment, which only jobs running on `develop` can use: a workflow on a pull request branch cannot read it. A workflow that runs as `develop` can (anything pushed to `develop`, and `pull_request_target`, `workflow_run` or scheduled workflows), so never use this environment in one that runs code from a pull request. The job itself has no permissions on this repository.

**Roll back:** revert the `Soap Tank: deploy vX.Y.Z` commit on the homelab repository's `develop` branch. Argo CD syncs production back to the previous tags, so the revert rolls back the game and the server. An older server against a data file the newer one already migrated answers `/healthz` 503 ([deployment.md](deployment.md), "Monitoring"). So rolling back the server means restoring the backup from before the update together with the revert ([deployment.md](deployment.md), "Backups", restore steps). A release without a new migration (compare `server/src/migrations/meta/_journal.json` between the two tags) can be reverted as it is. To roll back only the game, set the game's `newTag` back by hand and leave the server's. The release itself (tags, images, GitHub Release) stays; the next stable release deploys over the revert as usual. To run any other version, set `newTag` by hand: a released `X.Y.Z` or a `sha-…` tag from `develop`.

## Setup

For checking it or redoing it.

1. **The workflow is on `develop`.** GitHub only shows a manually started workflow once its file is on the default branch.
2. **The `release` environment**, under **Settings → Environments**: no reviewers, and **Deployment branches and tags** limited to `develop`. To get an approval step before the version is committed, tick **Required reviewers** there and add yourself.
3. **The `production` environment:** no reviewers, **Deployment branches and tags** limited to `develop`, and the environment secret `HOMELAB_DEPLOY_KEY`.
4. **The deploy key** on `ianwijma/homelab` (**Settings → Deploy keys**), with write access.
5. **The homelab's production kustomization** has an `images` entry with a `newTag` for `ghcr.io/ianwijma/soaptank` and one for `ghcr.io/ianwijma/soaptank-server`; the Deploy job changes both. A missing game entry fails the job; a missing server entry is a warning and the server is pinned by hand.
6. **Optional, allow other people to release:** a repository variable `RELEASE_ACTORS` with a list of GitHub logins. They also need write access to the repository.

**Before the first public release,** the maintainer's steps for feedback (the private repository, its labels, the token, the Turnstile widget, the hash secret and the manual check of inline images) are in [deployment.md](deployment.md), "Before the first public release: feedback". Feedback is part of the launch gate (decision 100).

If you later protect `develop` with a rule that blocks direct pushes, add **GitHub Actions** to its bypass list. Otherwise the workflow can't push the release commit.
