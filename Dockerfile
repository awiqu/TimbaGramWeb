# ---------- build ----------
FROM node:24-bookworm-slim AS build
WORKDIR /app

# build tools in case a native module has no prebuilt binary
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ && rm -rf /var/lib/apt/lists/*

COPY package.json package-lock.json ./
COPY shared/package.json shared/
COPY server/package.json server/
COPY client/package.json client/
RUN npm ci

COPY . .
RUN npm run build -w client && npm prune --omit=dev

# ---------- runtime ----------
FROM node:24-bookworm-slim
WORKDIR /app

# ffmpeg: videos are probed, get a preview frame and are made quick to start (FFMPEG=off turns it off)
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg && rm -rf /var/lib/apt/lists/*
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
