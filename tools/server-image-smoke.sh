#!/usr/bin/env bash
# CI, `server` job: starts the built backend image and calls its health check, so a broken
# Dockerfile, a missing `migrations` folder or a start that fails is found before a merge, not in
# the cluster. Run it by hand the same way: bash tools/server-image-smoke.sh soaptank-server
#
# The container runs as the cluster runs it: user 1000, read-only root file system, writable only
# on /tmp and /data. /data is an empty in-memory folder that is gone with the container. The only
# setting is SOAPTANK_NO_LOGIN=true: a production start (the image sets NODE_ENV=production)
# without the login's variables is refused, and this check needs no Discord application. There is
# no secret here, and nothing outside the container is reached.
#
# Usage: server-image-smoke.sh <image>   (e.g. soaptank-server, built with server/Dockerfile)
# Fails when the container stops or `GET /healthz` does not answer `200 ok` within WAIT_SECONDS
# (default 60). On failure the container's log is printed.
set -euo pipefail

image="${1:?usage: server-image-smoke.sh <image>}"
wait_seconds="${WAIT_SECONDS:-60}"
name="soaptank-server-smoke-$$"

cleanup() {
  status=$?
  if [[ "$status" -ne 0 ]]; then
    echo "::group::Container log (${name})"
    docker logs "$name" 2>&1 || true
    echo "::endgroup::"
    echo "::error::The server image did not start or did not answer GET /healthz."
  fi
  docker rm -f "$name" > /dev/null 2>&1 || true
  exit "$status"
}
trap cleanup EXIT

# Published on a free port of this machine only (not on every interface).
docker run --detach --name "$name" \
  --read-only --tmpfs /tmp --tmpfs /data:uid=1000,gid=1000,mode=0755 \
  --env SOAPTANK_NO_LOGIN=true \
  --publish 127.0.0.1::8080 \
  "$image" > /dev/null

# One try a second, until it answers or the time is up. A container that has stopped will not
# start answering, so that ends the wait at once.
for ((second = 1; second <= wait_seconds; second++)); do
  if [[ "$(docker inspect --format '{{.State.Running}}' "$name")" != "true" ]]; then
    echo "The container stopped after ${second} seconds."
    exit 1
  fi
  # The published port is only known while the container runs.
  port="$(docker inspect --format '{{(index (index .NetworkSettings.Ports "8080/tcp") 0).HostPort}}' "$name" 2> /dev/null)" || port=""
  if [[ -z "$port" ]]; then
    sleep 1
    continue
  fi
  if body="$(curl --silent --show-error --fail --max-time 5 "http://127.0.0.1:${port}/healthz" 2> /dev/null)"; then
    if [[ "$body" == "ok" ]]; then
      echo "GET /healthz answered 200 ok after ${second} seconds."
      exit 0
    fi
    echo "GET /healthz answered 200 with '${body}', not 'ok'."
    exit 1
  fi
  sleep 1
done
echo "GET /healthz did not answer within ${wait_seconds} seconds."
exit 1
