# syntax=docker/dockerfile:1.7
# Imagen de producción de la API de AhorritosRD (Fastify + Prisma + PostgreSQL).
# El contexto de build es la raíz del monorepo:
#   docker build -f apps/api/Dockerfile -t ahorritosrd-api .

FROM node:22-bookworm-slim AS base
ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME:$PATH"
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0
# Prisma necesita libssl en Debian slim.
RUN apt-get update -y \
  && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/* \
  && corepack enable
WORKDIR /app

# ── Dependencias ─────────────────────────────────────────────────────────
FROM base AS deps
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages/shared/package.json packages/shared/
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
# Solo la API y sus dependencias internas (@ahorritosrd/shared).
RUN pnpm install --frozen-lockfile --filter @ahorritosrd/api...

# ── Build ────────────────────────────────────────────────────────────────
FROM base AS build
COPY --from=deps /app/node_modules ./node_modules
COPY --from=deps /app/apps/api/node_modules ./apps/api/node_modules
COPY --from=deps /app/packages/shared/node_modules ./packages/shared/node_modules
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/shared ./packages/shared
COPY apps/api ./apps/api
COPY apps/web/package.json ./apps/web/package.json
RUN pnpm --filter @ahorritosrd/shared build \
  && pnpm --filter @ahorritosrd/api exec prisma generate \
  && pnpm --filter @ahorritosrd/api build

# ── Runtime ──────────────────────────────────────────────────────────────
FROM base AS runner
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/apps/api/node_modules ./apps/api/node_modules
COPY --from=build /app/packages/shared/package.json ./packages/shared/package.json
COPY --from=build /app/apps/api/package.json ./apps/api/package.json
COPY --from=build /app/apps/api/prisma ./apps/api/prisma
COPY --from=build /app/apps/api/dist ./apps/api/dist

WORKDIR /app/apps/api
# Usuario sin privilegios (la imagen oficial de Node ya incluye el usuario "node").
RUN chown -R node:node /app
USER node

ENV HOST=0.0.0.0
ENV PORT=3000
EXPOSE 3000

# Aplica las migraciones pendientes y arranca el servidor.
CMD ["sh", "-c", "node_modules/.bin/prisma migrate deploy && node dist/index.js"]
