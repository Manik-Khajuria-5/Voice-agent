FROM node:24-slim AS base
ENV NEXT_TELEMETRY_DISABLED=1
RUN npm install -g pnpm@12.26.0
WORKDIR /repo

FROM base AS deps
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/web/package.json apps/web/
COPY packages/agent/package.json packages/agent/
COPY packages/db/package.json packages/db/
COPY packages/shared/package.json packages/shared/
RUN pnpm install --frozen-lockfile

FROM deps AS source
COPY . .

FROM source AS migrate
WORKDIR /repo/packages/db
CMD ["pnpm", "migrate"]

FROM source AS agent-build
RUN pnpm --filter @voice-agent/agent build

FROM node:24-slim AS agent
ENV NODE_ENV=production PORT=8080
WORKDIR /app
COPY --from=agent-build /repo/packages/agent/dist/agent.mjs ./agent.mjs
USER node
EXPOSE 8080
CMD ["node", "agent.mjs"]

FROM source AS web-build
RUN DATABASE_URL=postgres://build:build@localhost/build pnpm --filter web build

FROM node:24-slim AS web
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0
WORKDIR /app
COPY --from=web-build --chown=node:node /repo/apps/web/.next/standalone ./
COPY --from=web-build --chown=node:node /repo/apps/web/.next/static ./apps/web/.next/static
COPY --from=web-build --chown=node:node /repo/apps/web/public ./apps/web/public
USER node
EXPOSE 3000
CMD ["node", "apps/web/server.js"]
