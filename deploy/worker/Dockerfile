# syntax=docker/dockerfile:1
# The ENMO OS render worker (docs/RENDER_WORKER.md): the `media` queue's consumer on a machine that
# has what Hostinger's web apps lack, so VIDEO_ASSEMBLER=remotion can render EnmoReel:
#   - ffmpeg (clips cut from footage, transcription audio, the ffmpeg engine if chosen),
#   - Chrome Headless Shell with its shared libraries (the Remotion engine),
#   - the brand fonts (committed in packages/providers/fonts).
#
#   docker compose -f deploy/worker/compose.yaml up -d --build
#
# The same build as the API: one bundle (apps/api/dist), the worker entrypoint.

FROM node:22-bookworm-slim AS build
ENV PNPM_HOME=/pnpm \
    PATH=/pnpm:$PATH \
    COREPACK_ENABLE_DOWNLOAD_PROMPT=0 \
    TURBO_TELEMETRY_DISABLED=1 \
    NEXT_TELEMETRY_DISABLED=1
# pnpm's version comes from package.json's packageManager field.
RUN corepack enable
WORKDIR /app
RUN chown node:node /app
USER node
COPY --chown=node:node . .
RUN pnpm install --frozen-lockfile
# The API bundle, the Prisma client and the Remotion bundle (packages/motion/build).
RUN pnpm turbo run build --filter=@enmo/api...
# Chrome Headless Shell, downloaded once here into node_modules/.remotion, so the first render
# never waits on a download (RemotionAssembler calls ensureBrowser, which then finds it).
WORKDIR /app/apps/api
RUN node -e "import('@remotion/renderer').then((r) => r.ensureBrowser({ logLevel: 'error' }))"

FROM node:22-bookworm-slim
ENV NODE_ENV=production
# ffmpeg, Chrome Headless Shell's shared libraries, and CA certificates for Higgsfield, R2,
# Supabase and Redis Cloud over TLS.
RUN apt-get update \
    && apt-get install -y --no-install-recommends \
        ca-certificates \
        ffmpeg \
        fonts-liberation \
        libasound2 \
        libatk-bridge2.0-0 \
        libatk1.0-0 \
        libcairo2 \
        libcups2 \
        libdbus-1-3 \
        libdrm2 \
        libgbm1 \
        libnss3 \
        libpango-1.0-0 \
        libxcomposite1 \
        libxdamage1 \
        libxfixes3 \
        libxkbcommon0 \
        libxrandr2 \
        libxshmfence1 \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --from=build --chown=node:node /app /app
USER node
WORKDIR /app/apps/api
# The scratch directory Remotion copies clips into, and Chrome's profile, live under /tmp.
CMD ["node", "--enable-source-maps", "dist/worker.js"]
