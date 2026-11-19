# Reusable npm runtime for dev.timgram.ru. The checkout is mounted at /source.
FROM node:24-bookworm-slim AS deps
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./
COPY shared/package.json shared/
COPY server/package.json server/
COPY client/package.json client/
COPY docs/package.json docs/
COPY panel/package.json panel/
RUN npm ci

FROM node:24-bookworm-slim
WORKDIR /app
COPY --from=mwader/static-ffmpeg:7.1 /ffmpeg /ffprobe /usr/local/bin/
COPY --from=deps /app /app
COPY dev-vite.config.mjs ./dev-vite.config.mjs
CMD ["sh", "-ec", "cp -a /source/. /app/\nexec ./node_modules/.bin/concurrently --kill-others --names server,client,docs 'npm run dev -w server' 'npm run dev -w client -- --host 0.0.0.0 --port 3000 --strictPort --config /app/dev-vite.config.mjs' 'npm run dev -w docs -- --host 127.0.0.1 --port 3002 --strictPort'"]
