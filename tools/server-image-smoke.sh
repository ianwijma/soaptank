#!/usr/bin/env bash
# CI, `server` job: starts the built backend image three times and checks what it does, so a broken
# Dockerfile, a missing `migrations` folder, a start that fails or a login setting that is no longer
# checked is found before a merge, not in the cluster. Run it by hand the same way:
#   bash tools/server-image-smoke.sh soaptank-server
#
# Each start runs as the cluster runs it: user 1000, read-only root file system, writable only on
# /tmp and /data. /data is an empty in-memory folder that is gone with the container. Nothing
# outside the container is reached: the server asks Discord and Cloudflare only when a player logs
# in or something is purged, never at start. There is no real secret here; the login settings of
# the second and third start are made-up placeholders (`.invalid` addresses, "placeholder" values).
#
#   1. Without a login: SOAPTANK_NO_LOGIN=true. `GET /healthz` must answer `200 ok`. (A production
#      start, which the image is, without the login's variables is refused unless this is set.)
#   2. With the login on: all six login variables, as production sets them. `GET /healthz` must
#      answer `200 ok`, so the settings check and the app with a login both start.
#   3. With one login variable missing (the owner's id): the server must refuse to start, exit with
#      an error and name the problem in its log. That refusal is the expected result; a server that
#      boots anyway fails this check.
#
# Usage: server-image-smoke.sh <image>   (e.g. soaptank-server, built with server/Dockerfile)
# A start that should serve fails when the container stops or `GET /healthz` does not answer
# `200 ok` within WAIT_SECONDS (default 60, counted as time, not tries). The container's log is
# printed when a check fails.
set -euo pipefail

image="${1:?usage: server-image-smoke.sh <image>}"
wait_seconds="${WAIT_SECONDS:-60}"
run_id="soaptank-server-smoke-$$"
containers=()
current=""

# Made-up values for a login start. None is a real id or secret; the addresses cannot resolve.
placeholder_login=(
  --env SOAPTANK_GAME_ORIGIN=https://game.ci-placeholder.invalid
  --env SOAPTANK_API_ORIGIN=https://api.ci-placeholder.invalid
  --env SOAPTANK_DISCORD_CLIENT_ID=ci-placeholder-client-id
  --env SOAPTANK_DISCORD_CLIENT_SECRET=ci-placeholder-client-secret-not-real
  --env SOAPTANK_BEHIND_CLOUDFLARE=false
)
placeholder_owner=(--env SOAPTANK_OWNER_DISCORD_ID=1)

cleanup() {
  status=$?
  if [[ "$status" -ne 0 && -n "$current" ]]; then
    echo "::group::Container log (${current})"
    docker logs "$current" 2>&1 || true
    echo "::endgroup::"
  fi
  for container in "${containers[@]}"; do
    docker rm -f "$container" > /dev/null 2>&1 || true
  done
  exit "$status"
}
trap cleanup EXIT

# start <label> <docker run options...>: starts a container of the image, its name in $current.
# Published on a free port of this machine only (not on every interface).
start() {
  current="${run_id}-$1"
  shift
  containers+=("$current")
  docker run --detach --name "$current" \
    --read-only --tmpfs /tmp --tmpfs /data:uid=1000,gid=1000,mode=0755 \
    --publish 127.0.0.1::8080 \
    "$@" \
    "$image" > /dev/null
}

running() {
  [[ "$(docker inspect --format '{{.State.Running}}' "$current")" == "true" ]]
}

# expect_healthy <what>: waits, by the clock, for `GET /healthz` to answer `200 ok`. A container
# that has stopped will not start answering, so that ends the wait at once.
expect_healthy() {
  local deadline=$((SECONDS + wait_seconds)) started=$SECONDS port body
  while ((SECONDS < deadline)); do
    if ! running; then
      echo "::error::${1}: the container stopped after $((SECONDS - started)) seconds."
      exit 1
    fi
    # The published port is only known while the container runs.
    port="$(docker inspect --format '{{(index (index .NetworkSettings.Ports "8080/tcp") 0).HostPort}}' "$current" 2> /dev/null)" || port=""
    if [[ -n "$port" ]] && body="$(curl --silent --show-error --fail --max-time 3 "http://127.0.0.1:${port}/healthz" 2> /dev/null)"; then
      if [[ "$body" == "ok" ]]; then
        echo "${1}: GET /healthz answered 200 ok after $((SECONDS - started)) seconds."
        return 0
      fi
      echo "::error::${1}: GET /healthz answered 200 with '${body}', not 'ok'."
      exit 1
    fi
    sleep 1
  done
  echo "::error::${1}: GET /healthz did not answer within ${wait_seconds} seconds."
  exit 1
}

# expect_refused <what> <text>: the container must stop by itself with a non-zero exit code, and
# its log must hold <text>. One that is still running after the wait, or that answers, booted
# although a setting was missing.
expect_refused() {
  local deadline=$((SECONDS + wait_seconds)) started=$SECONDS code log
  while ((SECONDS < deadline)); do
    if ! running; then
      code="$(docker inspect --format '{{.State.ExitCode}}' "$current")"
      if [[ "$code" == "0" ]]; then
        echo "::error::${1}: the container stopped with exit code 0, not an error."
        exit 1
      fi
      log="$(docker logs "$current" 2>&1)"
      if [[ "$log" != *"$2"* ]]; then
        echo "::error::${1}: the container stopped (exit code ${code}) but its log does not say '${2}'."
        exit 1
      fi
      echo "${1}: refused to start after $((SECONDS - started)) seconds (exit code ${code}), as expected."
      return 0
    fi
    sleep 1
  done
  echo "::error::${1}: the container was still running after ${wait_seconds} seconds: it starts although a setting is missing."
  exit 1
}

start no-login --env SOAPTANK_NO_LOGIN=true
expect_healthy "Start without a login"

start login "${placeholder_login[@]}" "${placeholder_owner[@]}"
expect_healthy "Start with the login on (placeholder values)"

start missing-owner "${placeholder_login[@]}"
expect_refused "Start with SOAPTANK_OWNER_DISCORD_ID missing" "SOAPTANK_OWNER_DISCORD_ID"
