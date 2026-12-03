# syntax=docker/dockerfile:1
# One Dockerfile for every RapidMed image. docker-compose.yml picks a stage with `target:`.

# ---- 1. Install all packages once (cached while the lockfile does not change) ----
FROM node:24-slim AS deps
RUN npm install -g pnpm@10.28.0
WORKDIR /repo
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/contracts/package.json packages/contracts/
COPY apps/engine/package.json apps/engine/
COPY apps/paramedic-app/package.json apps/paramedic-app/
COPY apps/portal/package.json apps/portal/
COPY mocks/fake-maps/package.json mocks/fake-maps/
COPY mocks/fake-sanad/package.json mocks/fake-sanad/
RUN pnpm install --frozen-lockfile --ignore-scripts

# ---- 2. Build the contracts, the engine and both web apps ----
FROM deps AS build
COPY . .
RUN pnpm -r build

# ---- Engine: the dispatch and routing engine (NestJS) ----
FROM node:24-slim AS engine
ENV NODE_ENV=production
WORKDIR /repo
COPY --from=build /repo /repo
WORKDIR /repo/apps/engine
EXPOSE 3000
CMD ["node", "dist/main.js"]

# ---- Web: Caddy serves the paramedic app and the portal, and passes API calls to the engine ----
FROM caddy:2-alpine AS web
COPY Caddyfile /etc/caddy/Caddyfile
COPY --from=build /repo/apps/paramedic-app/dist /srv/paramedic-app
COPY --from=build /repo/apps/portal/dist /srv/portal

# ---- Mocks: tiny Node servers with no packages (Node 24 runs TypeScript directly) ----
FROM node:24-slim AS fake-maps
WORKDIR /mock
COPY mocks/fake-maps/ ./
EXPOSE 4001
CMD ["node", "server.ts"]

FROM node:24-slim AS fake-sanad
WORKDIR /mock
COPY mocks/fake-sanad/ ./
EXPOSE 4002
CMD ["node", "server.ts"]
