import path from 'node:path';

/**
 * Настройки панели. Всё, что зависит от сервера, задаётся в /opt/TimbaGram/.env и передаётся
 * контейнеру панели в docker-compose.yml. Значения по умолчанию рассчитаны на домашний сервер
 * с доменом timgram.ru, поэтому панель работает и без единой новой переменной.
 */
const env = process.env;

const positive = (value: string | undefined, fallback: number): number => {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : fallback;
};

const text = (value: string | undefined, fallback: string): string => value?.trim() || fallback;

/** Каталог с исходниками: его обновляют панель (git fetch) и GitHub Actions (git pull). */
const sourceDir = path.resolve(text(env.PANEL_SOURCE_DIR, '/opt/TimbaGram-source'));
/** Каталог с постоянными данными: .env, база прода, тестовая база, состояние панели. */
const dataRoot = path.resolve(text(env.PANEL_DATA_ROOT, '/opt/TimbaGram'));
/** состояние панели; в контейнере задаётся как /panel-data (том), локально — ./panel-data */
const dataDir = path.resolve(text(env.PANEL_DATA_DIR, path.join(process.cwd(), 'panel-data')));

export const config = {
  port: positive(env.PANEL_PORT, 4000),
  host: text(env.PANEL_HOST, '0.0.0.0'),
  /** код доступа к панели; 5638, пока не задан PANEL_CODE */
  code: text(env.PANEL_CODE, '5638'),
  /** секрет, которым GitHub Actions доказывает, что уведомление от него */
  ciToken: env.PANEL_CI_TOKEN?.trim() ?? '',
  /** GitHub token с правом Actions: write (кнопка «В прод» запускает workflow) */
  githubToken: env.PANEL_GITHUB_TOKEN?.trim() ?? '',
  repository: text(env.PANEL_GITHUB_REPO, 'awiqu/TimbaGramWeb'),
  workflow: text(env.PANEL_WORKFLOW, 'docker.yml'),
  /** публичный адрес репозитория: по нему панель забирает исходники без ключей */
  gitUrl: text(env.PANEL_GIT_URL, 'https://github.com/awiqu/TimbaGramWeb.git'),
  sourceDir,
  dataRoot,
  dataDir,
  buildsDir: path.resolve(text(env.PANEL_BUILDS_DIR, path.join(dataDir, 'builds'))),
  composeFile: path.resolve(text(env.PANEL_COMPOSE_FILE, path.join(sourceDir, 'docker-compose.yml'))),
  /** сколько дней помнить устройство, на котором ввели код */
  cookieDays: positive(env.PANEL_COOKIE_DAYS, 180),
  /** сколько неверных кодов можно ввести за окно, прежде чем устройство/адрес попадёт под блокировку */
  maxAttempts: positive(env.PANEL_MAX_ATTEMPTS, 5),
  attemptWindowMs: positive(env.PANEL_ATTEMPT_WINDOW_MIN, 10) * 60_000,
  blockMs: positive(env.PANEL_BLOCK_MIN, 15) * 60_000,
  /** как часто панель сама проверяет новые коммиты в main (минуты) */
  gitRefreshMs: positive(env.PANEL_GIT_REFRESH_MIN, 5) * 60_000,
  prod: {
    name: text(env.PANEL_PROD_CONTAINER, 'timbagram'),
    service: text(env.PANEL_PROD_SERVICE, 'timbagram'),
    url: text(env.PANEL_PROD_URL, 'https://timgram.ru').replace(/\/+$/, ''),
    internal: text(env.PANEL_PROD_INTERNAL, 'http://10.250.87.10:3000').replace(/\/+$/, ''),
  },
  dev: {
    name: 'timbagram-dev',
    url: text(env.PANEL_DEV_URL, 'https://dev.timgram.ru').replace(/\/+$/, ''),
    internal: text(env.PANEL_DEV_INTERNAL, 'http://127.0.0.1:5180').replace(/\/+$/, ''),
    runtimeDir: path.join(dataRoot, 'dev-runtime'),
    socketPath: path.join(dataRoot, 'dev-runtime', 'control.sock'),
    webHost: text(env.PANEL_DEV_WEB_HOST, '127.0.0.1'),
    webPort: positive(env.PANEL_DEV_WEB_PORT, 5180),
    apiPort: positive(env.PANEL_DEV_API_PORT, 5181),
    docsPort: positive(env.PANEL_DEV_DOCS_PORT, 5182),
    /** отдельная база тестового сервера — её и стирает кнопка сброса */
    dataDir: path.resolve(text(env.PANEL_DEV_DATA, path.join(dataRoot, 'data-dev-npm'))),
  },
} as const;

export type TargetName = 'prod' | 'dev';
