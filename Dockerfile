# syntax=docker/dockerfile:1
#
# SharriTech — production image.
#
# Multi-stage: the builder compiles dependencies and seeds the catalogue, the
# runtime image carries only what the server needs. Runs as a non-root user and
# keeps data on a volume so a redeploy never wipes the shop.
#
#   docker build -t sharritech .
#   docker run -p 3000:3000 -v sharritech-data:/data --env-file .env sharritech

# ---------------------------------------------------------------- base
FROM node:22-bookworm-slim AS base
WORKDIR /app
ENV NODE_ENV=production \
    DATA_DIR=/data \
    UPLOAD_DIR=/data/uploads \
    LOG_DIR=/data/logs \
    PORT=3000

# ---------------------------------------------------------------- deps
FROM base AS deps
# sharp and better-sqlite3 both ship prebuilt binaries, but keep the toolchain
# around so a platform without a prebuild still builds instead of failing.
COPY package.json package-lock.json ./
RUN apt-get update \
 && apt-get install -y --no-install-recommends python3 make g++ \
 && npm ci --omit=dev \
 && rm -rf /var/lib/apt/lists/*

# ---------------------------------------------------------------- build
FROM deps AS build
# The whole app is needed here only to seed the catalogue into the image.
# Seed into /app/data, not /data: the runtime stage copies /app/data from here,
# and the base stage's DATA_DIR=/data would otherwise write the seeded store to
# /data where this COPY cannot see it — leaving the image with no catalogue.
ENV DATA_DIR=/app/data \
    UPLOAD_DIR=/app/data/uploads \
    LOG_DIR=/app/data/logs
COPY . .
RUN npm run migrate -- --apply || echo "no legacy catalogue to import"

# ---------------------------------------------------------------- runtime
FROM node:22-bookworm-slim AS runtime
WORKDIR /app

ENV NODE_ENV=production \
    DATA_DIR=/data \
    UPLOAD_DIR=/data/uploads \
    LOG_DIR=/data/logs \
    PORT=3000 \
    HOST=0.0.0.0

# `tini` reaps zombies and forwards SIGTERM so `docker stop` is a clean shutdown.
RUN apt-get update \
 && apt-get install -y --no-install-recommends tini \
 && rm -rf /var/lib/apt/lists/* \
 && mkdir -p /data/uploads /data/logs \
 && chown -R node:node /data /app

COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/package.json ./package.json
COPY --chown=node:node src ./src
COPY --chown=node:node public ./public
COPY --chown=node:node scripts ./scripts
COPY --chown=node:node legacy ./legacy
COPY --chown=node:node server.js ./
# Seeded catalogue from the build stage, when the legacy import produced one.
COPY --from=build --chown=node:node /app/data ./data
COPY --from=build --chown=node:node /app/uploads ./uploads

# Never run the shop as root: an upload or dependency exploit would own the host.
USER node

EXPOSE 3000
VOLUME ["/data"]

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/robots.txt').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["node", "server.js"]
