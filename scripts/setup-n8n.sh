#!/usr/bin/env bash
# Настройка уже установленного (или нового) стека n8n из https://get.n8n.io
# для работы за Caddy TimbaGram на https://n8n.timgram.ru.
#
# Что делает скрипт:
#   1. Находит каталог n8n (по запущенному/остановленному контейнеру или в типичных путях;
#      с флагом --install сначала скачивает стек через официальный get.n8n.io --no-start).
#   2. Прописывает в .env домен n8n.timgram.ru, HTTPS, URL вебхуков и N8N_PROXY_HOPS=1
#      (существующие секреты песочницы и версия N8N_VERSION не затрагиваются).
#   3. В compose.yml закрывает порт 5678 снаружи (127.0.0.1:5678:5678), добавляет
#      restart: unless-stopped и подключает контейнер n8n во внешнюю сеть
#      timbagram_default с фиксированным адресом 10.250.87.14 (как ожидает Caddyfile).
#      Внутренние контейнеры n8n (runners, sandbox-*, searxng) остаются в своей сети.
#   4. Перезапускает стек n8n и ждёт ответа /healthz.
#
# Повторный запуск безопасен (идемпотентен), а будущие обновления
# `curl -fsSL https://get.n8n.io | sh -s -- --upgrade` сохраняют все эти настройки.

set -Eeuo pipefail

N8N_DOMAIN="${N8N_DOMAIN:-n8n.timgram.ru}"
N8N_NETWORK="${N8N_NETWORK:-timbagram_default}"
N8N_IP="${N8N_IP:-10.250.87.14}"
N8N_LOCAL_PORT="${N8N_LOCAL_PORT:-5678}"
N8N_TZ="${N8N_TZ:-Europe/Moscow}"

DO_INSTALL=0
NO_START=0
TARGET_DIR="${N8N_DIR:-}"

usage() {
  cat <<EOF
Использование:
  bash scripts/setup-n8n.sh [опции] [каталог-n8n]

Опции:
  --install     Если n8n ещё не установлен — скачать стек через https://get.n8n.io
                в указанный каталог (по умолчанию /opt/n8n) и сразу настроить.
  --no-start    Обновить .env и compose.yml, но не запускать контейнеры.
  -h, --help    Показать эту справку.

Примеры:
  bash /opt/TimbaGram-source/scripts/setup-n8n.sh
  bash /opt/TimbaGram-source/scripts/setup-n8n.sh ~/n8n
  bash /opt/TimbaGram-source/scripts/setup-n8n.sh --install /opt/n8n
EOF
}

while [ $# -gt 0 ]; do
  case "$1" in
    --install) DO_INSTALL=1 ;;
    --no-start) NO_START=1 ;;
    -h|--help) usage; exit 0 ;;
    -*)
      echo "Неизвестная опция: $1" >&2
      usage >&2
      exit 1
      ;;
    *)
      if [ -n "$TARGET_DIR" ]; then
        echo "Лишний аргумент: $1 (каталог уже задан: $TARGET_DIR)" >&2
        exit 1
      fi
      TARGET_DIR="$1"
      ;;
  esac
  shift
done

compose_file_in() {
  local dir="$1"
  if [ -f "$dir/compose.yml" ]; then
    printf '%s\n' "$dir/compose.yml"
  elif [ -f "$dir/docker-compose.yml" ]; then
    printf '%s\n' "$dir/docker-compose.yml"
  elif [ -f "$dir/compose.yaml" ]; then
    printf '%s\n' "$dir/compose.yaml"
  elif [ -f "$dir/docker-compose.yaml" ]; then
    printf '%s\n' "$dir/docker-compose.yaml"
  else
    return 1
  fi
}

is_n8n_compose_dir() {
  local dir="$1" cf
  [ -d "$dir" ] || return 1
  cf="$(compose_file_in "$dir")" || return 1
  grep -Eq '^  n8n:[[:space:]]*$' "$cf"
}

detect_n8n_dir() {
  local dir=""
  # 1. По меткам Docker Compose у существующего контейнера n8n (даже остановленного).
  if command -v docker >/dev/null 2>&1 && docker info >/dev/null 2>&1; then
    while IFS=$'\t' read -r svc workdir image; do
      if { [ "$svc" = "n8n" ] || printf '%s' "$image" | grep -qi 'n8nio/n8n'; } && [ -n "$workdir" ]; then
        if is_n8n_compose_dir "$workdir"; then
          printf '%s\n' "$workdir"
          return 0
        fi
      fi
    done < <(docker ps -a --format '{{.Label "com.docker.compose.service"}}	{{.Label "com.docker.compose.project.working_dir"}}	{{.Image}}' 2>/dev/null || true)
  fi

  # 2. По стандартным путям, куда обычно запускают `curl -fsSL https://get.n8n.io | sh`.
  local sudo_home=""
  if [ -n "${SUDO_USER:-}" ] && command -v getent >/dev/null 2>&1; then
    sudo_home="$(getent passwd "$SUDO_USER" | cut -d: -f6 || true)"
  fi

  local candidates=("/opt/n8n")
  [ -n "$sudo_home" ] && candidates+=("$sudo_home/n8n")
  [ -n "${HOME:-}" ] && candidates+=("$HOME/n8n")
  candidates+=("/root/n8n")
  for d in /home/*/n8n; do
    [ -d "$d" ] && candidates+=("$d")
  done

  for dir in "${candidates[@]}"; do
    if is_n8n_compose_dir "$dir"; then
      printf '%s\n' "$dir"
      return 0
    fi
  done
  return 1
}

check_standalone_container() {
  command -v docker >/dev/null 2>&1 && docker info >/dev/null 2>&1 || return 1
  local name image workdir found_name="" found_image=""
  while IFS=$'\t' read -r name image workdir; do
    if printf '%s' "$image" | grep -qi 'n8nio/n8n' && [ -z "$workdir" ]; then
      found_name="$name"
      found_image="$image"
      break
    fi
  done < <(docker ps -a --format '{{.Names}}	{{.Image}}	{{.Label "com.docker.compose.project.working_dir"}}' 2>/dev/null || true)

  [ -n "$found_name" ] || return 1
  local mount_src=""
  mount_src="$(docker inspect "$found_name" --format '{{range .Mounts}}{{if eq .Destination "/home/node/.n8n"}}{{if eq .Type "volume"}}{{.Name}}{{else}}{{.Source}}{{end}}{{end}}{{end}}' 2>/dev/null || true)"
  [ -n "$mount_src" ] || mount_src="n8n_data"

  cat >&2 <<EOF
Найден одиночный контейнер '$found_name' ($found_image), запущенный через 'docker run' без compose.yml.
Данные лежат в: $mount_src

Чтобы перевести его на https://${N8N_DOMAIN} без потери данных, пересоздайте контейнер в сети ${N8N_NETWORK}:

  docker stop ${found_name} && docker rm ${found_name}
  docker run -d --name n8n --restart unless-stopped \\
    --network ${N8N_NETWORK} --ip ${N8N_IP} \\
    -p 127.0.0.1:${N8N_LOCAL_PORT}:5678 \\
    -e N8N_HOST=${N8N_DOMAIN} \\
    -e N8N_PORT=5678 \\
    -e N8N_PROTOCOL=https \\
    -e N8N_EDITOR_BASE_URL=https://${N8N_DOMAIN} \\
    -e N8N_WEBHOOK_URL=https://${N8N_DOMAIN}/ \\
    -e WEBHOOK_URL=https://${N8N_DOMAIN}/ \\
    -e N8N_PROXY_HOPS=1 \\
    -e TZ=${N8N_TZ} \\
    -e GENERIC_TIMEZONE=${N8N_TZ} \\
    -e N8N_ENFORCE_SETTINGS_FILE_PERMISSIONS=true \\
    -v ${mount_src}:/home/node/.n8n \\
    ${found_image}
EOF
  return 0
}

if [ -z "$TARGET_DIR" ]; then
  if detected="$(detect_n8n_dir)"; then
    TARGET_DIR="$detected"
  elif [ "$DO_INSTALL" -eq 1 ]; then
    TARGET_DIR="/opt/n8n"
  else
    if check_standalone_container; then
      exit 1
    fi
    cat >&2 <<EOF
Не найден установленный стек n8n (compose.yml от get.n8n.io).

• Если он лежит в нестандартной папке — укажите путь явно:
    bash $0 /путь/к/n8n

• Если n8n ещё не установлен (или запускался временным контейнером с --rm) —
  установите официальный стек в /opt/n8n и сразу настройте одной командой:
    bash $0 --install /opt/n8n
EOF
    exit 1
  fi
fi

if [ "$DO_INSTALL" -eq 1 ] && ! is_n8n_compose_dir "$TARGET_DIR"; then
  echo "Устанавливаю официальный стек n8n (get.n8n.io --no-start) в $TARGET_DIR…"
  mkdir -p "$(dirname "$TARGET_DIR")"
  curl -fsSL https://get.n8n.io | N8N_DIR="$TARGET_DIR" DO_NOT_TRACK=1 sh -s -- --no-start
fi

if ! is_n8n_compose_dir "$TARGET_DIR"; then
  echo "В каталоге $TARGET_DIR не найден compose.yml с сервисом n8n." >&2
  exit 1
fi

TARGET_DIR="$(cd "$TARGET_DIR" && pwd)"
COMPOSE_FILE="$(compose_file_in "$TARGET_DIR")"
ENV_FILE="$TARGET_DIR/.env"

echo "Каталог n8n: $TARGET_DIR"
echo "Файл Compose: $COMPOSE_FILE"

touch "$ENV_FILE"
chmod 600 "$ENV_FILE"

set_env_kv() {
  local key="$1" val="$2" tmp
  tmp="$(mktemp "$TARGET_DIR/.env.tmp.XXXXXX")"
  if grep -q "^${key}=" "$ENV_FILE"; then
    awk -v k="$key" -v v="$val" '
      index($0, k "=") == 1 { print k "=" v; next }
      { print }
    ' "$ENV_FILE" >"$tmp"
  else
    cat "$ENV_FILE" >"$tmp"
    if [ -s "$tmp" ] && [ "$(tail -c1 "$tmp" | wc -l)" -eq 0 ]; then
      printf '\n' >>"$tmp"
    fi
    if ! grep -q '^# --- TimbaGram Caddy' "$tmp"; then
      printf '\n# --- TimbaGram Caddy (https://%s) ---\n' "$N8N_DOMAIN" >>"$tmp"
    fi
    printf '%s=%s\n' "$key" "$val" >>"$tmp"
  fi
  chmod 600 "$tmp"
  mv "$tmp" "$ENV_FILE"
}

set_env_default() {
  local key="$1" val="$2"
  if ! grep -q "^${key}=" "$ENV_FILE"; then
    set_env_kv "$key" "$val"
  fi
}

# В n8n >= 2.30 переменная N8N_WEBHOOK_URL заменила устаревшую WEBHOOK_URL.
n8n_ver="$(sed -n 's/^N8N_VERSION=//p' "$ENV_FILE" | head -n1 | tr -d '[:space:]"'\''')"
webhook_var="N8N_WEBHOOK_URL"
case "$n8n_ver" in
  1.*|2.[0-9].*|2.[12][0-9].*)
    webhook_var="WEBHOOK_URL"
    ;;
esac

set_env_kv "N8N_HOST" "$N8N_DOMAIN"
set_env_kv "N8N_PORT" "5678"
set_env_kv "N8N_PROTOCOL" "https"
set_env_kv "N8N_EDITOR_BASE_URL" "https://${N8N_DOMAIN}"
set_env_kv "$webhook_var" "https://${N8N_DOMAIN}/"
set_env_kv "N8N_PROXY_HOPS" "1"
set_env_default "TZ" "$N8N_TZ"
set_env_default "GENERIC_TIMEZONE" "$N8N_TZ"

echo "✓ Обновлён $ENV_FILE (домен https://${N8N_DOMAIN}, N8N_PROXY_HOPS=1)"

TMP_COMPOSE="$(mktemp "$TARGET_DIR/.compose.tmp.XXXXXX")"
trap 'rm -f "$TMP_COMPOSE"' EXIT

awk -v net_ext="$N8N_NETWORK" -v ip="$N8N_IP" -v lport="$N8N_LOCAL_PORT" -v domain="$N8N_DOMAIN" '
  # ---------- Проход 1: изучаем структуру compose.yml ----------
  NR == FNR {
    if ($0 ~ /^[a-zA-Z0-9_-]+:/) {
      top = $1
      sub(/:.*/, "", top)
      svc = ""
      sub4 = ""
      dep_svc = ""
      if (top == "networks") has_top_networks = 1
      next
    }
    if (top == "networks" && $0 ~ /^  timbagram:[[:space:]]*$/) {
      has_top_timbagram = 1
    }
    if (top == "services") {
      if ($0 ~ /^  [a-zA-Z0-9_-]+:[[:space:]]*$/) {
        svc = $1
        sub(/:.*/, "", svc)
        sub4 = ""
        dep_svc = ""
        if (svc == "sandbox-certs") is_oneshot[svc] = 1
        next
      }
      if (svc != "" && $0 ~ /^    [a-zA-Z0-9_-]+:/) {
        sub4 = $1
        sub(/:.*/, "", sub4)
        dep_svc = ""
        if (sub4 == "restart") has_restart[svc] = 1
        if (svc == "n8n" && sub4 == "networks") n8n_has_networks = 1
        next
      }
      if (svc != "" && sub4 == "depends_on") {
        if ($0 ~ /^      [a-zA-Z0-9_-]+:[[:space:]]*$/) {
          dep_svc = $1
          sub(/:.*/, "", dep_svc)
        } else if (dep_svc != "" && $0 ~ /condition:[[:space:]]*service_completed_successfully/) {
          is_oneshot[dep_svc] = 1
        }
      }
      if (svc == "n8n" && sub4 == "networks") {
        if ($0 ~ /^      timbagram:/) n8n_has_timbagram = 1
        if ($0 ~ /^      -[[:space:]]+[a-zA-Z0-9_-]+[[:space:]]*$/) n8n_net_list = 1
      }
    }
    next
  }

  # ---------- Проход 2: аккуратно формируем обновлённый compose.yml ----------
  function flush_n8n_tail(    i) {
    if (!in_n8n) return
    if (!n8n_has_networks && !emitted_n8n_net) {
      print "    networks:"
      print "      default: {}"
      print "      timbagram:"
      print "        ipv4_address: " ip
      emitted_n8n_net = 1
    }
    for (i = 1; i <= tail_n; i++) print tail_buf[i]
    tail_n = 0
    in_n8n = 0
  }

  {
    if (in_n8n) {
      # Пока мы внутри services.n8n, откладываем завершающие пустые строки и комментарии,
      # чтобы блок networks встал ровно в конец сервиса n8n перед разделителем.
      if ($0 ~ /^[[:space:]]*$/ || $0 ~ /^    #/ || $0 ~ /^  #/) {
        tail_buf[++tail_n] = $0
        next
      }
      if ($0 ~ /^[a-zA-Z0-9_-]+:/ || $0 ~ /^  [a-zA-Z0-9_-]+:[[:space:]]*$/) {
        flush_n8n_tail()
      } else {
        for (bi = 1; bi <= tail_n; bi++) print tail_buf[bi]
        tail_n = 0
      }
    }

    if ($0 ~ /^[a-zA-Z0-9_-]+:/) {
      top2 = $1
      sub(/:.*/, "", top2)
      svc2 = ""
      sub4_2 = ""
      print $0
      if (top2 == "networks" && !has_top_timbagram && !emitted_top_timbagram) {
        print "  timbagram:"
        print "    external: true"
        print "    name: " net_ext
        emitted_top_timbagram = 1
      }
      next
    }

    if (top2 == "services" && $0 ~ /^  [a-zA-Z0-9_-]+:[[:space:]]*$/) {
      svc2 = $1
      sub(/:.*/, "", svc2)
      sub4_2 = ""
      if (svc2 == "n8n") in_n8n = 1
      print $0
      next
    }

    if (top2 == "services" && svc2 != "" && $0 ~ /^    [a-zA-Z0-9_-]+:/) {
      sub4_2 = $1
      sub(/:.*/, "", sub4_2)
      print $0
      if (sub4_2 == "image" && !has_restart[svc2] && !is_oneshot[svc2] && !emitted_restart[svc2]) {
        print "    restart: unless-stopped"
        emitted_restart[svc2] = 1
      }
      if (svc2 == "n8n" && sub4_2 == "networks" && n8n_has_networks && !n8n_has_timbagram && !emitted_n8n_net) {
        print "      timbagram:"
        print "        ipv4_address: " ip
        emitted_n8n_net = 1
      }
      next
    }

    # Если в кастомном compose.yml networks сервиса n8n был списком (- default),
    # приводим элементы списка к словарю (default: {}), чтобы соседствовать с ipv4_address.
    if (top2 == "services" && svc2 == "n8n" && sub4_2 == "networks" && n8n_net_list) {
      if ($0 ~ /^      -[[:space:]]+[a-zA-Z0-9_-]+[[:space:]]*$/) {
        net_item = $0
        sub(/^      -[[:space:]]+/, "", net_item)
        sub(/[[:space:]]*$/, "", net_item)
        print "      " net_item ": {}"
        next
      }
    }

    # В services.n8n.ports закрываем внешний порт 5678 до локального 127.0.0.1.
    if (top2 == "services" && svc2 == "n8n" && sub4_2 == "ports") {
      if ($0 ~ /^[[:space:]]*-[[:space:]]*['\''"]?(0\.0\.0\.0:)?[0-9]+:5678['\''"]?([[:space:]]*(#.*)?)?$/) {
        print "      - '\''127.0.0.1:" lport ":5678'\'' # снаружи — только через Caddy (https://" domain ")"
        next
      }
    }

    print $0
  }

  END {
    flush_n8n_tail()
    if (!has_top_networks) {
      print ""
      print "networks:"
      print "  timbagram:"
      print "    external: true"
      print "    name: " net_ext
    }
  }
' "$COMPOSE_FILE" "$COMPOSE_FILE" >"$TMP_COMPOSE"

if command -v docker >/dev/null 2>&1 && docker compose version >/dev/null 2>&1; then
  if ! docker compose --project-directory "$TARGET_DIR" --env-file "$ENV_FILE" -f "$TMP_COMPOSE" config -q; then
    echo "Ошибка проверки сгенерированного $COMPOSE_FILE через 'docker compose config' — исходный файл не изменён." >&2
    exit 1
  fi
fi

if ! cmp -s "$COMPOSE_FILE" "$TMP_COMPOSE"; then
  if [ ! -f "${COMPOSE_FILE}.bak" ]; then
    cp -p "$COMPOSE_FILE" "${COMPOSE_FILE}.bak"
    echo "✓ Сохранена резервная копия ${COMPOSE_FILE}.bak"
  fi
  mv "$TMP_COMPOSE" "$COMPOSE_FILE"
  echo "✓ Обновлён $COMPOSE_FILE (сеть ${N8N_NETWORK} → ${N8N_IP}, порт 127.0.0.1:${N8N_LOCAL_PORT}, restart: unless-stopped)"
else
  rm -f "$TMP_COMPOSE"
  echo "✓ $COMPOSE_FILE уже настроен"
fi

if [ "$NO_START" -eq 1 ]; then
  echo "Готово (--no-start). Для запуска выполните:"
  echo "  docker compose -f \"$COMPOSE_FILE\" up -d"
  exit 0
fi

if ! command -v docker >/dev/null 2>&1 || ! docker info >/dev/null 2>&1; then
  echo "Docker недоступен — файлы обновлены, запустите стек вручную: docker compose -f \"$COMPOSE_FILE\" up -d" >&2
  exit 1
fi

if ! docker network inspect "$N8N_NETWORK" >/dev/null 2>&1; then
  echo "Сеть Docker '$N8N_NETWORK' не найдена. Сначала поднимите стек TimbaGram (/opt/TimbaGram-source)." >&2
  exit 1
fi

occupied_by="$(docker network inspect "$N8N_NETWORK" \
  --format '{{range .Containers}}{{.IPv4Address}} {{.Name}}{{"\n"}}{{end}}' 2>/dev/null \
  | awk -v ip="$N8N_IP" '$1 ~ ("^" ip "/") { print $2; exit }' || true)"
if [ -n "$occupied_by" ] && ! printf '%s' "$occupied_by" | grep -qi 'n8n'; then
  echo "Адрес ${N8N_IP} в сети ${N8N_NETWORK} уже занят контейнером '${occupied_by}'." >&2
  exit 1
fi

echo "Запускаю стек n8n…"
docker compose -f "$COMPOSE_FILE" up -d

printf 'Жду готовности n8n на http://127.0.0.1:%s/healthz ' "$N8N_LOCAL_PORT"
for _ in $(seq 1 60); do
  if curl -fsS -m 3 --noproxy '*' "http://127.0.0.1:${N8N_LOCAL_PORT}/healthz" >/dev/null 2>&1; then
    echo "✓"
    echo "n8n отвечает локально и подключён к ${N8N_NETWORK} (${N8N_IP}:5678)."
    echo "Если Caddy ещё не перезапущен с новым Caddyfile:"
    echo "  cd /opt/TimbaGram-source && docker compose up -d --force-recreate --no-deps caddy"
    exit 0
  fi
  printf '.'
  sleep 3
done

echo ""
echo "n8n не ответил за 3 минуты — проверьте журнал: docker compose -f \"$COMPOSE_FILE\" logs --tail 100 n8n" >&2
exit 1
