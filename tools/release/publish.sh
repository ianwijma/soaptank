#!/usr/bin/env bash
# Release workflow, `release` job: creates the GitHub Release for TAG. Its notes start with the
# image references (tag and digest) of the game and the backend, followed by GitHub's generated
# notes. On a re-run, when the release already exists, it keeps the release and only rewrites the
# image section (a re-run of the `images` or `images-server` job gives a new digest).
#
# Environment:
#   TAG            the release tag (already pushed)
#   VERSION        the version being released (the image tag, the same for both images)
#   PRERELEASE     true|false
#   IMAGE          the game's image repository, ghcr.io/ianwijma/soaptank
#   DIGEST         the pushed game image's digest (sha256:...)
#   SERVER_IMAGE   the backend's image repository, ghcr.io/ianwijma/soaptank-server
#   SERVER_DIGEST  the pushed backend image's digest (sha256:...)
#   GH_TOKEN       for the gh CLI, with contents: write
set -euo pipefail

: "${TAG:?}" "${VERSION:?}" "${PRERELEASE:?}" "${IMAGE:?}" "${DIGEST:?}" "${SERVER_IMAGE:?}" "${SERVER_DIGEST:?}"
for digest in "$DIGEST" "$SERVER_DIGEST"; do
  if [[ ! "$digest" =~ ^sha256:[0-9a-f]{64}$ ]]; then
    echo "::error::Not an image digest: ${digest}"
    exit 1
  fi
done
if [[ "$PRERELEASE" == "true" ]]; then
  kind=(--prerelease)
  deployed="A prerelease is not deployed."
else
  kind=(--latest)
  deployed="The release run deploys the game (https://soaptank.wijma.cloud), and the backend (https://api-soaptank.wijma.cloud) when the homelab has an entry for it."
fi

# Everything up to and including this line is the image section.
marker="<!-- release-images-end -->"
images="## Container images

| Image | Digest |
|---|---|
| \`${IMAGE}:${VERSION}\` (the game) | \`${DIGEST}\` |
| \`${SERVER_IMAGE}:${VERSION}\` (the backend) | \`${SERVER_DIGEST}\` |

Both linux/amd64. ${deployed} With an entry for the backend (\`${SERVER_IMAGE##*/}\`) in the kustomization, both tags are set in one commit; without it only the game's tag is set. How they run: [docs/deployment.md](https://github.com/${GITHUB_REPOSITORY:?}/blob/${TAG}/docs/deployment.md).

${marker}"

# "Not there" is told apart from a failed query, as in plan.sh.
if body="$(gh release view "$TAG" --json body --jq .body 2>&1)"; then
  if [[ "$body" != *"$DIGEST"* || "$body" != *"$SERVER_DIGEST"* ]]; then
    # Keep what follows the image section (the generated notes and any edits made by hand).
    if [[ "$body" == *"$marker"* ]]; then rest="${body#*"$marker"}"; else rest=$'\n\n'"$body"; fi
    gh release edit "$TAG" --notes "${images}${rest}"
  fi
  exit 0
elif [[ "$body" != *"release not found"* ]]; then
  echo "::error::Could not look up the GitHub Release ${TAG}: ${body}"
  exit 1
fi

gh release create "$TAG" --verify-tag --generate-notes --notes "$images" --title "$TAG" "${kind[@]}"
