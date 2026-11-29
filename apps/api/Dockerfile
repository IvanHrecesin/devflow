# syntax=docker/dockerfile:1
# Build from the repository root:  docker build -f apps/api/Dockerfile .

FROM node:24-bookworm-slim AS base
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH CI=true
# pnpm version comes from "packageManager" in the root package.json.
RUN corepack enable
WORKDIR /app

# ── build: all dependencies, compiled output; also runs migrations and the seed ──
FROM base AS build
# OpenSSL is needed by Prisma's schema engine (migrate deploy).
RUN apt-get update \
  && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/api/package.json apps/api/prisma.config.ts apps/api/
COPY apps/api/prisma apps/api/prisma
# The api's postinstall runs `prisma generate`, so the schema is copied first.
RUN pnpm install --frozen-lockfile --filter @devflow/api...
COPY packages/shared packages/shared
COPY apps/api apps/api
RUN pnpm --filter @devflow/shared build && pnpm --filter @devflow/api build

# ── runtime: production dependencies and compiled JavaScript only ──
FROM base AS runtime
ENV NODE_ENV=production
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages/shared/package.json packages/shared/
COPY apps/api/package.json apps/api/
# --ignore-scripts: no Prisma CLI here (argon2 loads its bundled prebuilt binary).
RUN pnpm install --frozen-lockfile --prod --ignore-scripts --filter @devflow/api... \
  && pnpm store prune
COPY --from=build /app/packages/shared/dist packages/shared/dist
COPY --from=build /app/apps/api/dist apps/api/dist
RUN mkdir -p /data/storage && chown node:node /data/storage
USER node
WORKDIR /app/apps/api
EXPOSE 4000
CMD ["node", "dist/server.js"]
