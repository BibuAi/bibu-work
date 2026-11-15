FROM node:24-bookworm-slim AS base
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH CI=true NEXT_TELEMETRY_DISABLED=1
RUN npm install -g pnpm@11.4.0
WORKDIR /repo

FROM base AS deps
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
COPY apps/core/package.json apps/core/
COPY apps/runner/package.json apps/runner/
COPY apps/web/package.json apps/web/
COPY packages/db/package.json packages/db/
COPY packages/shared/package.json packages/shared/
RUN pnpm install --frozen-lockfile

FROM deps AS build
COPY . .
RUN pnpm --filter @bibu/core build && pnpm --filter @bibu/runner build && pnpm --filter @bibu/web build

FROM base AS prod
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
COPY apps/core/package.json apps/core/
COPY apps/runner/package.json apps/runner/
COPY apps/web/package.json apps/web/
COPY packages/db/package.json packages/db/
COPY packages/shared/package.json packages/shared/
RUN pnpm install --frozen-lockfile --prod --filter @bibu/core... --filter @bibu/runner...
COPY packages ./packages
COPY --from=build /repo/apps/core/dist ./apps/core/dist
COPY --from=build /repo/apps/runner/dist ./apps/runner/dist

FROM node:24-bookworm-slim AS core
ENV NODE_ENV=production MIGRATIONS_DIR=/repo/packages/db/migrations DATA_DIR=/data CORE_PORT=4000
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates curl && rm -rf /var/lib/apt/lists/*
WORKDIR /repo
COPY --from=prod /repo/node_modules ./node_modules
COPY --from=prod /repo/packages ./packages
COPY --from=prod /repo/apps/core/node_modules ./apps/core/node_modules
COPY --from=prod /repo/apps/core/dist ./apps/core/dist
COPY --from=prod /repo/apps/core/package.json ./apps/core/package.json
WORKDIR /repo/apps/core
EXPOSE 4000
HEALTHCHECK --interval=15s --timeout=5s --start-period=40s --retries=5 CMD curl -fsS http://localhost:4000/health || exit 1
CMD ["node", "--enable-source-maps", "dist/index.js"]

FROM node:24-bookworm-slim AS runner
ENV NODE_ENV=production DATA_DIR=/data BOX_BUILD_CONTEXT=/repo/box
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates curl && rm -rf /var/lib/apt/lists/*
WORKDIR /repo
COPY --from=prod /repo/node_modules ./node_modules
COPY --from=prod /repo/packages ./packages
COPY --from=prod /repo/apps/runner/node_modules ./apps/runner/node_modules
COPY --from=prod /repo/apps/runner/dist ./apps/runner/dist
COPY --from=prod /repo/apps/runner/package.json ./apps/runner/package.json
COPY box ./box
WORKDIR /repo/apps/runner
HEALTHCHECK --interval=15s --timeout=5s --start-period=30s --retries=5 CMD curl -fsS http://localhost:4100/health || exit 1
CMD ["node", "--enable-source-maps", "dist/index.js"]

FROM node:24-bookworm-slim AS web
ENV NODE_ENV=production HOSTNAME=0.0.0.0 PORT=3000 NEXT_TELEMETRY_DISABLED=1
WORKDIR /app
COPY --from=build /repo/apps/web/.next/standalone ./
COPY --from=build /repo/apps/web/.next/static ./apps/web/.next/static
COPY --from=build /repo/apps/web/public ./apps/web/public
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=5s --start-period=30s --retries=5 CMD node -e "fetch('http://localhost:3000/login').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "apps/web/server.js"]
