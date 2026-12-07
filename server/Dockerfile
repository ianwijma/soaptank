# The backend (Bun, Hono, Drizzle, SQLite). Build context: the repository root, because the server
# imports the game's own rule code (same validation, same stats, plan section 4).
#   docker build -f server/Dockerfile -t soaptank-server .
# Serves on port 8080. See docs/deployment.md, "The backend container".
FROM oven/bun:1.3.9-alpine AS build
WORKDIR /repo
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile
# Everything else the bundle reads (see .dockerignore).
COPY . .
# One file with the server, its packages and the game's rule code in it, so the runtime image needs
# no node_modules. `bun:sqlite` is part of Bun itself.
RUN bun run server:build

FROM oven/bun:1.3.9-alpine
WORKDIR /app
ENV NODE_ENV=production PORT=8080 HOST=0.0.0.0 DATABASE_PATH=/data/soaptank.sqlite
COPY --from=build --chown=0:0 /repo/server/dist/index.js ./index.js
# The migrations are read from the folder next to the bundle when the program starts.
COPY --from=build --chown=0:0 /repo/server/src/migrations ./migrations
# The one data file lives in /data. Mount the persistent disk there. Made here and owned by the
# image's `bun` user (uid 1000), so a fresh volume starts writable.
RUN mkdir /data && chown 1000:1000 /data
VOLUME /data
# Numeric, so Kubernetes runAsNonRoot can verify it.
USER 1000:1000
EXPOSE 8080
CMD ["bun", "index.js"]
