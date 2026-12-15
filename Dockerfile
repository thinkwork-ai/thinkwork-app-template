# syntax=docker/dockerfile:1

FROM node:24-bookworm-slim AS deps
ENV AGENT_NATIVE_TELEMETRY_DISABLED=1
WORKDIR /app
RUN corepack enable

COPY package.json pnpm-lock.yaml ./
COPY patches ./patches
RUN pnpm install --frozen-lockfile

FROM deps AS build
COPY . .
RUN pnpm build && node scripts/bundle-runtime-scripts.mjs

FROM node:24-bookworm-slim AS runtime
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3000 \
    AUTH_SIGNUP=invited \
    ORG_CREATION=closed \
    AGENT_ENGINE=anthropic-bedrock \
    AGENT_NATIVE_SKIP_ENSURE_TABLES=1 \
    AGENT_NATIVE_DISABLE_AUTO_DEV_ACCOUNT=1 \
    AGENT_NATIVE_DISABLE_DESKTOP_SSO_FALLBACK=1 \
    AGENT_NATIVE_TELEMETRY_DISABLED=1

WORKDIR /app
COPY --from=build --chown=node:node /app/package.json ./package.json
COPY --from=build --chown=node:node /app/thinkwork-app.json ./thinkwork-app.json
COPY --from=build --chown=node:node /app/.output ./.output
COPY --from=build --chown=node:node /app/.aws-scripts/scripts ./scripts
COPY --from=build --chown=node:node /app/.aws-scripts/bin/tsx ./node_modules/.bin/tsx
COPY --from=build --chown=node:node /app/server/db/migrations ./server/db/migrations

USER node
EXPOSE 3000

HEALTHCHECK --interval=15s --timeout=5s --start-period=30s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:3000/_agent-native/ping').then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"]

CMD ["node", ".output/server/index.mjs"]
