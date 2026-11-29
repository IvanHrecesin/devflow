# syntax=docker/dockerfile:1
# Build from the repository root:  docker build -f apps/web/Dockerfile .

FROM node:24-bookworm-slim AS build
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH CI=true
RUN corepack enable
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/web/package.json apps/web/
RUN pnpm install --frozen-lockfile --filter @devflow/web...
COPY packages/shared packages/shared
COPY apps/web apps/web
RUN pnpm --filter @devflow/web build

# Static files plus a reverse proxy to the API, all on one origin, so the
# refresh cookie stays first-party and no CORS is involved.
FROM nginx:1.29-alpine
COPY apps/web/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/apps/web/dist /usr/share/nginx/html
EXPOSE 80
