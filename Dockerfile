# One image for a school-os install (ADR 0008): the server, the built web app and the admin CLI.
# Build: docker build -t school-os .   Run: see compose.yaml and docs/deploy.md.
# Base images are pinned by digest; to update, pick the new tag and its index digest together.

FROM node:24.24.0-slim@sha256:115c0283a4266dd3efe6c0cd3841738842d8fd66fb8b4fd2eebbaee2ff7d27b8 AS node

# Encrypts and sends the off-server backups (apps/server/src/admin/offsite.ts).
FROM restic/restic:0.20.0@sha256:93999df80d4ac6cb148e82d2ef1fe6a81996f17ff535e772723538211b31555a AS restic

FROM node AS build
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH CI=true
RUN corepack enable
WORKDIR /app
# Download every package from the lockfile alone, so this layer stays cached until it changes.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY patches patches
RUN pnpm config set store-dir /pnpm/store && pnpm fetch --network-concurrency 16
# Then the source (minus tests and dev files, see .dockerignore), and build the web app, which
# talks to this server (it never carries fake data, issue 305).
COPY . .
RUN pnpm install --frozen-lockfile --offline
RUN pnpm --filter @school-os/web build
# The server's production dependencies only, from the same store (no second download).
RUN rm -rf node_modules apps/*/node_modules packages/*/node_modules modules/*/node_modules \
  && pnpm install --frozen-lockfile --prod --offline --filter "@school-os/server..." \
  # The public demo's in-browser PostgreSQL (apps/demo, 27 MB), which pnpm also links to drizzle-orm as an optional peer.
  && rm -rf node_modules/.pnpm/@electric-sql+pglite@*

# Runtime: Node runs the server's TypeScript source directly (type stripping), so there is no
# server build step, and no pnpm or corepack either.
FROM node AS runtime
WORKDIR /app
ENV NODE_ENV=production PORT=3000 WEB_ROOT=/app/apps/web/dist FILE_STORAGE_DIR=/data/files
COPY --from=restic /usr/bin/restic /usr/local/bin/restic
# The slim image has no certificate authorities; Node brings its own, restic needs these.
COPY --from=restic /etc/ssl/certs/ca-certificates.crt /etc/ssl/certs/ca-certificates.crt
COPY --from=build /app/package.json /app/pnpm-workspace.yaml ./
COPY --from=build /app/node_modules node_modules
COPY --from=build /app/packages/contract packages/contract
COPY --from=build /app/GLOSSARY.md ./
COPY --from=build /app/apps/server apps/server
COPY --from=build /app/apps/web/dist apps/web/dist
RUN printf '#!/bin/sh\nexec node /app/apps/server/src/admin.ts "$@"\n' > /usr/local/bin/school-os \
  && chmod +x /usr/local/bin/school-os \
  && mkdir -p /data/files /backups && chown -R node:node /data /backups
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s \
  CMD node -e "fetch('http://localhost:3000/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["node", "apps/server/src/main.ts"]
