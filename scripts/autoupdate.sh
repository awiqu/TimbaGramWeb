#!/usr/bin/env bash
# Автообновление на VPS: проверяет, вышел ли новый образ (его собирает GitHub Actions),
# и если вышел — обновляет приложение и шлёт уведомление.
#
# Запуск раз в 2 минуты (crontab -e):
#   */2 * * * * /root/TimbaGramWeb/scripts/autoupdate.sh >> /var/log/tgupd.log 2>&1
#
# Уведомления (нужно что-то одно, настройки — в файле ~/.tgupd.env):
#   NTFY_TOPIC=длинное-случайное-имя        # приложение ntfy на iPhone, бесплатно, без аккаунта
#   TG_TOKEN=123:abc  TG_CHAT=12345678      # или Telegram-бот
set -u

main() {
  cd "$(dirname "$0")/.." || exit 1
  # только один запуск за раз: сборка обновления может занять больше 2 минут
  exec 9>/tmp/tgupd.lock
  flock -n 9 || exit 0

  [ -f "$HOME/.tgupd.env" ] && . "$HOME/.tgupd.env"

  local image before after
  image=$(docker compose config --images 2>/dev/null | head -n1)
  [ -n "$image" ] || { log "не удалось определить образ"; exit 1; }
  before=$(docker image inspect "$image" --format '{{.Id}}' 2>/dev/null || echo none)

  # нет сети или реестр недоступен — просто попробуем через 2 минуты
  if ! docker compose pull -q >/dev/null 2>&1; then
    # не скачалось: нет сети или не хватает места; во втором случае помогает убрать неиспользуемое и обнулить журналы контейнеров
    for f in $(docker ps -aq | xargs -r docker inspect --format '{{.LogPath}}' 2>/dev/null); do [ -f "$f" ] && truncate -s 0 "$f"; done
    docker system prune -af >/dev/null 2>&1 || true
    docker compose pull -q >/dev/null 2>&1 || exit 0
  fi
  after=$(docker image inspect "$image" --format '{{.Id}}' 2>/dev/null || echo none)
  # из cron тишина, а при ручном запуске понятно, что проверка прошла
  if [ "$after" = "$before" ]; then
    [ -t 1 ] && log "новой версии нет, уже стоит последняя"
    exit 0
  fi

  log "вышла новая версия ${after:7:12}, обновляю"
  # docker-compose.yml мог измениться в репозитории; если не получилось — не страшно
  git pull -q --ff-only >/dev/null 2>&1 || true

  if ! docker compose up -d >/dev/null 2>&1; then
    notify "❌ Обновление не запустилось" "docker compose up -d завершился с ошибкой. Смотрите /var/log/tgupd.log"
    exit 1
  fi

  # ждём, пока приложение начнёт отвечать (до 90 секунд)
  local i
  for i in $(seq 1 30); do
    if timeout 15 docker exec timbagram node -e "fetch('http://localhost:3000/api/app/status',{signal:AbortSignal.timeout(5000)}).then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))" >/dev/null 2>&1; then
      log "обновлено, приложение отвечает"
      notify "✅ TimbaGram обновлён" "Новая версия ${after:7:12} запущена."
      docker image prune -f >/dev/null 2>&1 || true
      exit 0
    fi
    sleep 3
  done
  log "после обновления приложение не отвечает"
  notify "⚠️ TimbaGram не отвечает после обновления" "Проверьте: docker compose logs --tail 50"
  exit 1
}

log() { echo "$(date '+%F %T') $*"; }

notify() {
  local title=$1 text=$2
  if [ -n "${NTFY_TOPIC:-}" ]; then
    # JSON, чтобы кириллица и эмодзи в заголовке дошли без искажений
    curl -fsS -m 10 -H "Content-Type: application/json" \
      -d "{\"topic\":\"$NTFY_TOPIC\",\"title\":\"$title\",\"message\":\"$text\",\"priority\":4}" \
      "https://ntfy.sh" >/dev/null 2>&1 || log "ntfy не отправился"
  fi
  if [ -n "${TG_TOKEN:-}" ] && [ -n "${TG_CHAT:-}" ]; then
    curl -fsS -m 10 "https://api.telegram.org/bot$TG_TOKEN/sendMessage" --data-urlencode "chat_id=$TG_CHAT" --data-urlencode "text=$title
$text" >/dev/null 2>&1 || log "telegram не отправился"
  fi
}

main "$@"
exit $?
