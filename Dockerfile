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
RUN npm ci

COPY . .
RUN npm run build && npm prune --omit=dev

# ---------- runtime ----------
FROM node:24-bookworm-slim
WORKDIR /app

# ffmpeg: videos are probed, get a preview frame and are made quick to start (FFMPEG=off turns it off).
# Two static binaries (~170 MB) instead of the apt package with its 260 dependencies (~500 MB): the disk of a small VPS is tight.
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
# `docker ps` shows "healthy" only while the server answers; the image has no curl, Node asks itself
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/api/app/status').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
CMD ["node", "--import", "tsx", "server/src/index.ts"]
