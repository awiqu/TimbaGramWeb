# Панель деплоя: Node 24 исполняет TypeScript сам, поэтому node_modules ей не нужны.
# Docker CLI и compose нужны панели, чтобы запускать прод и тестовый сервер и создавать
# контейнеры из docker-compose.yml; доступ к демону даёт проброшенный docker.sock.
FROM docker:27-cli AS dockercli

FROM node:24-bookworm-slim

RUN apt-get update \
    && apt-get install -y --no-install-recommends git ca-certificates tar \
    && rm -rf /var/lib/apt/lists/*

COPY --from=dockercli /usr/local/bin/docker /usr/local/bin/docker
COPY --from=dockercli /usr/local/libexec/docker/cli-plugins/ /usr/local/libexec/docker/cli-plugins/

WORKDIR /app
COPY panel/ /app/panel/

ENV NODE_ENV=production \
    DOCKER_CLI_PLUGIN_EXTRA_DIRS=/usr/local/libexec/docker/cli-plugins \
    PANEL_PORT=4000 \
    PANEL_HOST=0.0.0.0 \
    PANEL_DATA_DIR=/panel-data

EXPOSE 4000

# node:24 запускает .ts напрямую (type stripping), сборка панели не нужна
CMD ["node", "/app/panel/src/server.ts"]
