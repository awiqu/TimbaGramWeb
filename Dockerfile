# ---------- build ----------
FROM node:24-bookworm-slim AS build
WORKDIR /app

# build tools in case a native module has no prebuilt binary
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ && rm -rf /var/lib/apt/lists/*

COPY package.json package-lock.json ./
COPY shared/package.json shared/
COPY server/package.json server/
COPY client/package.json client/
COPY docs/package.json docs/
COPY panel/package.json panel/
RUN npm ci

COPY . .
# Автодеплой собирает образ на домашнем мини-ПК: не заменяем работающий контейнер,
# если в новых исходниках не прошли типы, серверные тесты или production-сборка.
RUN npm run typecheck && npm test && npm run build && npm prune --omit=dev

# ---------- runtime ----------
FROM node:24-bookworm-slim
WORKDIR /app
ARG GIT_SHA=""
LABEL timbagram.sha=$GIT_SHA org.opencontainers.image.revision=$GIT_SHA

# ffmpeg: videos are probed, get a preview frame and are made quick to start (FFMPEG=off turns it off).
# Two static binaries (~170 MB) keep the runtime image smaller than the apt package with its ~260 dependencies.
COPY --from=mwader/static-ffmpeg:7.1 /ffmpeg /ffprobe /usr/local/bin/
# the build stops here if the binaries are not what the server needs, instead of shipping a messenger that silently skips videos
RUN ffprobe -version >/dev/null && ffmpeg -hide_banner -encoders | grep -q ' libx264 ' && ffmpeg -hide_banner -encoders | grep -q ' aac '
ENV NODE_ENV=production \
    PORT=3000 \
    HOST=0.0.0.0 \
    DATA_DIR=/app/data

COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/shared ./shared
COPY --from=build /app/server ./server
COPY --from=build /app/client/dist ./client/dist

VOLUME /app/data
EXPOSE 3000
CMD ["node", "--import", "tsx", "server/src/index.ts"]
