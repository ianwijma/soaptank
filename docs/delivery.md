# Delivery

## Small pull requests

Work is delivered as small pull requests, each merged into `develop` on its own. By default a pull request targets `develop`, not another pull request's branch.

- **One coherent change per pull request.** A reviewer can read it in 5 to 10 minutes. A change that takes longer to review is split.
- **Each pull request stands alone.** It passes CI and leaves `develop` working when merged, without waiting for a later one.
- **Work that depends on an open pull request** waits for it to merge, then starts from the new `develop`.
- **If `develop` moves** while a pull request is open, merge `develop` in and let CI run again before merging.

## Stacks, when they help

Stacking is allowed but is not the default. Use it only when one change is easier to review as a few dependent pull requests than as one.

```text
develop ← PR1 ← PR2 ← PR3
```

- Each later pull request targets the branch before it, so its review shows only its own change.
- Every pull request in a stack gets CI and the second review, like any other.
- Merge from the bottom up. When a pull request merges, point the next one at `develop`.
- Keep stacks short. A fix goes on the branch that owns it and is carried into the branches above.

## Review

Every pull request gets a second review from a GPT model, Sol or Astra, before it merges. The author of the change does not count as its reviewer.

- **Feedback is addressed when it makes sense.** A finding is either fixed or answered on the pull request with the reason it was not followed. None is left without a reply.
- **Uncertain, fundamental changes** that a review asks for go back to the maintainer. They are not decided in the pull request.

## Merge gate

A pull request merges when both hold:

- The `Rules, build and browser` job succeeds on its current head. Pending, missing or failed runs are not green.
- The second review is done and no finding still needs action.

Never remove assertions or test suites to get a green check. Check the fetched head and the resulting tree; do not assume an operation finished because it was queued.

## What CI runs

| Event | What runs | Time limit |
| --- | --- | --- |
| Pull request | Formatting, `bun run check`, a production build and the quick browser check (`bun run test:e2e:smoke`) | 10 minutes |
| Push to `develop`, manual run | Formatting, `bun run check`, a production build and the full browser suite (`bun run test:e2e`), including the bot playthrough | 45 minutes |

On `develop` the job sets `SOAPTANK_PLAYTHROUGH_LONG_RUN=1`, which gives the bot playthrough a 10-minute budget instead of the local 5 minutes. Its inputs, simulation cap and assertions stay the same.

After merging, inspect the `develop` run and repair any concrete regression it finds. A change is not finished while that run is pending or failed.

Phase 0 of [the plan](v2-plan.md) (section 5) makes the full run fast and replaces this table. The full browser suite then runs on every pull request, if it takes under 5 minutes.

## Vercel deployments

Pull requests and merges to `develop` do not deploy. Only releases do, so many small pull requests do not use up the daily deployment quota.

| Event | Deployment |
| --- | --- |
| Pull request, push to any branch | None |
| Merge to `develop` | None |
| Release candidate | Preview |
| Full release | Production |

`vercel.json` sets `git.deploymentEnabled` to false, which switches off Vercel's automatic deployments for every branch. See [Vercel's Git configuration](https://vercel.com/docs/project-configuration/git-configuration).

**Not set up yet.** The repository has no Vercel deployments today, and nothing deploys a release yet. The release deployment is still to be built: a job that runs when a release is published and deploys a preview for a release candidate or production for a full release.

A valid configuration does not prove that Vercel honored it. Check the provider's feedback after the first pull request once the project is connected. A failure caused by the daily deployment quota may be ignored; investigate any other deployment failure. Do not retry deployments or change billing in response to quota exhaustion.
