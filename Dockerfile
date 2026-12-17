# Build context: repository root.
#   docker build --build-arg BUILD_COMMIT="$(git rev-parse HEAD)" -t soaptank .
# Optional: --build-arg NEXT_PUBLIC_WORKSHOP_API_URL=https://api.example.com for another API.
# Runs the Next.js standalone server (next.config.ts, `output: 'standalone'`) on port 8080. See
# docs/deployment.md, "Images".
FROM oven/bun:1.3.9-alpine AS bun

# Node runs `next build`, as on a developer machine and in CI: under Bun's own runtime the build
# fails. Bun only installs the packages and runs the scripts.
FROM node:22.23.5-alpine3.24 AS build
COPY --from=bun /usr/local/bin/bun /usr/local/bin/bun
WORKDIR /repo
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile
# Everything else the build reads (see .dockerignore).
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
# The menu's version label (docs/deployment.md, "Version label"): the commit, and "1" for a release.
ARG BUILD_COMMIT=
ARG BUILD_RELEASE=
ARG BUILD_PREVIEW_PR=
ENV BUILD_COMMIT=$BUILD_COMMIT BUILD_RELEASE=$BUILD_RELEASE BUILD_PREVIEW_PR=$BUILD_PREVIEW_PR
# The game's API address (docs/deployment.md, "The game's API address"). Not passed or empty: the
# built-in default. A preview passes its own API.
ARG NEXT_PUBLIC_WORKSHOP_API_URL=
# An empty value must not reach the build: an empty NEXT_PUBLIC_WORKSHOP_API_URL turns the workshop
# off (src/game/services/workshop-client.ts), while an unset one keeps the default.
RUN if [ -z "$NEXT_PUBLIC_WORKSHOP_API_URL" ]; then unset NEXT_PUBLIC_WORKSHOP_API_URL; fi; bun run build

# Alpine on both sides, so the native packages the build installed (sharp) match the runtime.
FROM node:22.23.5-alpine3.24
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=8080 HOSTNAME=0.0.0.0
# server.js, the traced node_modules and the server build. The minimal server does not copy the
# browser files, so they go next to it, where server.js serves them.
COPY --from=build --chown=0:0 /repo/.next/standalone ./
COPY --from=build --chown=0:0 /repo/.next/static ./.next/static
# `public/`: only the photoreal test's pictures (docs/photoreal-test-spec.md), fetched with its
# hidden switch only; the service worker does not precache them.
COPY --from=build --chown=0:0 /repo/public ./public
# Numeric (the image's `node` user), so Kubernetes runAsNonRoot can verify it. The files above
# stay owned by root: the server writes only to /tmp and /app/.next/cache, which get an emptyDir
# each when the root filesystem is read-only.
USER 1000:1000
EXPOSE 8080
CMD ["node", "server.js"]
