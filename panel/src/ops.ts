import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config, type TargetName } from './config.ts';
import { commandError, runCommand, tail } from './exec.ts';

/**
 * Всё, что панель делает с сервером: контейнеры (docker), исходники (git) и проверка
 * «жив ли сайт» (HTTP). Команды выполняются в контейнере панели, которому проброшены
 * docker.sock, каталог исходников и каталог данных — поэтому пути внутри панели совпадают
 * с путями на хосте и docker compose работает точно так же, как из ssh.
 */

const SHA_RE = /^[0-9a-f]{7,40}$/i;

export interface Health {
  ok: boolean;
  ms: number;
  checkedAt: number;
  version: string | null;
  buildId: number | null;
  maintenance: boolean;
  error: string | null;
}

export interface ContainerStatus {
  name: string;
  exists: boolean;
  running: boolean;
  status: string;
  startedAt: number | null;
  uptimeSec: number | null;
  image: string;
  imageId: string;
  /** короткий коммит, из которого собран образ (null, если образ собран не панелью и не помечен) */
  sha: string | null;
  restartCount: number;
  health: Health | null;
  url: string;
  internalUrl: string;
  error: string | null;
}

interface InspectResult {
  State?: { Status?: string; Running?: boolean; StartedAt?: string; RestartCount?: number };
  Config?: { Image?: string; Labels?: Record<string, string> };
  Image?: string;
}

const dockerError = (stderr: string) =>
  /spawn docker ENOENT|docker: not found|executable file not found/i.test(stderr)
    ? 'Docker CLI не найден в контейнере панели — проверьте образ панели и /var/run/docker.sock.'
    : /permission denied/i.test(stderr)
    ? 'У панели нет доступа к Docker. Проверьте, что в docker-compose.yml проброшен /var/run/docker.sock.'
    : /cannot connect to the docker daemon/i.test(stderr)
      ? 'Docker недоступен из контейнера панели: пробросьте /var/run/docker.sock.'
      : stderr.trim() || 'Docker вернул ошибку';

export async function dockerAvailable(): Promise<boolean> {
  const result = await runCommand('docker', ['version', '--format', '{{.Server.Version}}'], { timeoutMs: 15_000 });
  return result.code === 0;
}

async function inspect(name: string): Promise<InspectResult | null> {
  const result = await runCommand('docker', ['inspect', name], { timeoutMs: 20_000 });
  if (result.code !== 0) {
    if (/no such (object|container)/i.test(result.stderr)) return null;
    throw new Error(dockerError(result.stderr));
  }
  const parsed = JSON.parse(result.stdout) as InspectResult[];
  return parsed[0] ?? null;
}

function devSha(container: InspectResult | null): string | null {
  const sha = container?.Config?.Labels?.['timbagram.dev-sha'];
  return sha && /^[0-9a-f]{40}$/.test(sha) ? sha : null;
}

async function imageSha(imageId: string): Promise<string | null> {
  if (!imageId) return null;
  const result = await runCommand(
    'docker',
    ['image', 'inspect', imageId, '--format', '{{json .RepoTags}}\n{{json .Config.Labels}}'],
    { timeoutMs: 20_000 },
  );
  if (result.code !== 0) return null;
  const [rawTags, rawLabels] = result.stdout.trim().split('\n');
  try {
    const tags = JSON.parse(rawTags || '[]') as (string | null)[] | null;
    for (const tag of tags ?? []) {
      const match = /(?:^|\/)timbagram:sha-([0-9a-f]{7,40})$/i.exec(tag ?? '');
      if (match) return match[1]!.toLowerCase();
    }
  } catch {
    // образ без тегов (dangling)
  }
  try {
    const labels = JSON.parse(rawLabels || '{}') as Record<string, string | undefined> | null;
    const labelSha = (labels?.['timbagram.sha'] || labels?.['org.opencontainers.image.revision'] || '').trim();
    if (SHA_RE.test(labelSha)) return labelSha.toLowerCase();
  } catch {
    // метки отсутствуют
  }
  return null;
}

/** Проверка сайта: /api/app/status отвечает даже во время техработ и не требует входа. */
export async function probe(baseUrl: string): Promise<Health> {
  const started = Date.now();
  const health: Health = {
    ok: false,
    ms: 0,
    checkedAt: started,
    version: null,
    buildId: null,
    maintenance: false,
    error: null,
  };
  try {
    const response = await fetch(`${baseUrl}/api/app/status`, {
      signal: AbortSignal.timeout(5000),
      headers: { 'user-agent': 'TimbaGram-Panel/1.0' },
    });
    health.ms = Date.now() - started;
    if (!response.ok) {
      health.error = `HTTP ${response.status}`;
      return health;
    }
    const data = (await response.json()) as { version?: string; buildId?: number; maintenance?: boolean };
    health.ok = true;
    health.version = data.version ?? null;
    health.buildId = typeof data.buildId === 'number' ? data.buildId : null;
    health.maintenance = Boolean(data.maintenance);
  } catch (error) {
    health.ms = Date.now() - started;
    health.error = (error as Error).name === 'TimeoutError' ? 'нет ответа за 5 секунд' : (error as Error).message;
  }
  return health;
}

export async function containerStatus(target: TargetName): Promise<ContainerStatus> {
  const t = config[target];
  const status: ContainerStatus = {
    name: t.name,
    exists: false,
    running: false,
    status: 'missing',
    startedAt: null,
    uptimeSec: null,
    image: '',
    imageId: '',
    sha: null,
    restartCount: 0,
    health: null,
    url: t.url,
    internalUrl: t.internal,
    error: null,
  };
  try {
    const data = await inspect(t.name);
    if (!data) {
      status.error = null;
      return status;
    }
    status.exists = true;
    status.running = Boolean(data.State?.Running);
    status.status = data.State?.Status ?? (status.running ? 'running' : 'exited');
    status.restartCount = data.State?.RestartCount ?? 0;
    status.image = data.Config?.Image ?? '';
    status.imageId = data.Image ?? '';
    const startedAt = data.State?.StartedAt ? Date.parse(data.State.StartedAt) : NaN;
    status.startedAt = Number.isFinite(startedAt) && startedAt > 0 ? startedAt : null;
    status.uptimeSec =
      status.running && status.startedAt ? Math.max(0, Math.round((Date.now() - status.startedAt) / 1000)) : null;
    status.sha = devSha(data) ?? await imageSha(status.imageId);
    if (status.running) status.health = await probe(t.internal);
  } catch (error) {
    status.error = (error as Error).message;
  }
  return status;
}

async function composeUp(service: string, options: {
  forceRecreate?: boolean;
  dev?: { sha: string; checkout: string };
  log?: (line: string) => void;
} = {}) {
  const args = ['compose', '-f', config.composeFile];
  // Пользовательский сервис со своим именем задаёт параметры npm в PANEL_COMPOSE_FILE.
  if (options.dev && service === 'timbagram-dev') {
    args.push('-f', fileURLToPath(new URL('../compose.dev.yml', import.meta.url)));
  }
  args.push('up', '-d', '--no-deps');
  if (options.forceRecreate) args.push('--force-recreate');
  args.push(service);
  const result = await runCommand('docker', args, {
    cwd: config.sourceDir,
    timeoutMs: 5 * 60_000,
    env: options.dev && {
      PANEL_DEV_SHA: options.dev.sha,
      PANEL_DEV_CHECKOUT: options.dev.checkout,
    },
    onLine: options.log,
  });
  if (result.code !== 0) throw commandError(result, `docker compose up ${service}`);
}

export async function waitHealthy(
  baseUrl: string,
  seconds: number,
  log: (line: string) => void,
): Promise<Health> {
  const deadline = Date.now() + seconds * 1000;
  let last = await probe(baseUrl);
  const started = Date.now();
  while (!last.ok && Date.now() < deadline) {
    if (Date.now() - started > 10_000 && Math.round((Date.now() - started) / 1000) % 10 === 0) {
      log(`… жду ответа ${baseUrl} (${Math.round((Date.now() - started) / 1000)} с)`);
    }
    await new Promise((resolve) => setTimeout(resolve, 2000));
    last = await probe(baseUrl);
  }
  return last;
}

export async function startContainer(target: TargetName, log: (line: string) => void): Promise<void> {
  const t = config[target];
  const data = await inspect(t.name);
  if (data) {
    log(`Запускаю существующий контейнер ${t.name}…`);
    const result = await runCommand('docker', ['start', t.name], { timeoutMs: 60_000 });
    if (result.code !== 0) throw commandError(result, `docker start ${t.name}`);
  } else {
    log(`Контейнера ${t.name} ещё нет — создаю из docker-compose.yml…`);
    await composeUp(t.service, { log });
  }
  const health = await waitHealthy(t.internal, 180, log);
  if (!health.ok) throw new Error(`Сайт ${t.internal} не ответил после запуска: ${health.error ?? 'нет ответа'}`);
  log(`Сайт отвечает (${health.ms} мс)`);
}

export async function stopContainer(target: TargetName, log: (line: string) => void): Promise<void> {
  const t = config[target];
  const data = await inspect(t.name);
  if (!data) {
    log(`Контейнера ${t.name} нет — останавливать нечего`);
    return;
  }
  if (!data.State?.Running) {
    log(`Контейнер ${t.name} уже остановлен`);
    return;
  }
  const result = await runCommand('docker', ['stop', t.name], { timeoutMs: 90_000 });
  if (result.code !== 0) throw commandError(result, `docker stop ${t.name}`);
  log(`Контейнер ${t.name} остановлен`);
}

export async function restartContainer(target: TargetName, log: (line: string) => void): Promise<void> {
  const t = config[target];
  const data = await inspect(t.name);
  if (target === 'dev' && !devSha(data)) {
    await startDev(log);
    return;
  }
  if (!data) {
    await startContainer(target, log);
    return;
  }
  const result = await runCommand('docker', ['restart', t.name], { timeoutMs: 120_000 });
  if (result.code !== 0) throw commandError(result, `docker restart ${t.name}`);
  const health = await waitHealthy(t.internal, 180, log);
  if (!health.ok) throw new Error(`Сайт не ответил после перезапуска: ${health.error ?? 'нет ответа'}`);
  log(`Сайт отвечает (${health.ms} мс)`);
}

export async function containerLogs(target: TargetName, lines = 250): Promise<string> {
  const result = await runCommand('docker', ['logs', '--tail', String(lines), '--timestamps', config[target].name], {
    timeoutMs: 30_000,
  });
  const text = `${result.stdout}\n${result.stderr}`.trim();
  if (!text) return result.code === 0 ? '(журнал пуст)' : dockerError(result.stderr);
  return text.slice(-80_000);
}

// ---------- git ----------

export interface CommitInfo {
  sha: string;
  shortSha: string;
  author: string;
  date: string;
  message: string;
  url: string;
}

interface MainCache {
  commit: CommitInfo | null;
  fetchedAt: number;
  error: string;
}

let mainCache: MainCache = { commit: null, fetchedAt: 0, error: '' };

export const cachedMain = (): MainCache => mainCache;

/**
 * Git с недавних версий отказывается работать с репозиторием, принадлежащим другому
 * пользователю (dubious ownership): контейнер панели работает от root, а каталог исходников
 * на хосте обычно принадлежит kir. Доверяем ровно этот каталог через environment-конфиг Git —
 * без chown и без изменения глобальных настроек на хосте.
 */
const gitEnv = {
  GIT_CONFIG_COUNT: '1',
  GIT_CONFIG_KEY_0: 'safe.directory',
  GIT_CONFIG_VALUE_0: config.sourceDir,
};

async function git(args: string[], timeoutMs = 60_000) {
  return runCommand('git', ['-C', config.sourceDir, ...args], { timeoutMs, env: gitEnv });
}

export async function repoInfo(): Promise<{ ok: boolean; branch: string; head: string; dirty: boolean; error: string }> {
  const info = { ok: false, branch: '', head: '', dirty: false, error: '' };
  const inside = await git(['rev-parse', '--is-inside-work-tree'], 15_000);
  if (inside.code !== 0) {
    info.error = `Каталог ${config.sourceDir} не является git-репозиторием`;
    return info;
  }
  const branch = await git(['symbolic-ref', '--short', '-q', 'HEAD'], 15_000);
  const head = await git(['rev-parse', 'HEAD'], 15_000);
  const dirty = await git(['status', '--porcelain'], 30_000);
  info.ok = true;
  info.branch = branch.stdout.trim();
  info.head = head.stdout.trim();
  info.dirty = Boolean(dirty.stdout.trim());
  return info;
}

export async function commitInfo(sha: string): Promise<CommitInfo> {
  const result = await git(['show', '-s', '--format=%H%n%an%n%aI%n%s', '--no-patch', sha], 30_000);
  if (result.code !== 0) throw new Error(`Коммит ${sha.slice(0, 7)} не найден в ${config.sourceDir}`);
  const [full, author, date, ...rest] = result.stdout.trim().split('\n');
  return {
    sha: full ?? sha,
    shortSha: (full ?? sha).slice(0, 7),
    author: author ?? '',
    date: date ?? '',
    message: rest.join(' ').trim(),
    url: `https://github.com/${config.repository}/commit/${full ?? sha}`,
  };
}

/** Забирает main из GitHub без ключей (репозиторий публичный) и запоминает, где он теперь. */
export async function fetchMain(log?: (line: string) => void): Promise<CommitInfo> {
  log?.('Проверяю GitHub…');
  // Свой ref, а не FETCH_HEAD: панель может проверять GitHub, пока идёт сборка другого коммита.
  const fetched = await git(
    ['fetch', '--prune', '--force', '--no-tags', config.gitUrl, '+refs/heads/main:refs/timbagram-panel/main'],
    180_000,
  );
  if (fetched.code !== 0) {
    const error = `Не удалось получить main из GitHub: ${tail(fetched)}`;
    mainCache = { ...mainCache, error };
    throw new Error(error);
  }
  const sha = (await git(['rev-parse', 'refs/timbagram-panel/main'], 15_000)).stdout.trim();
  const commit = await commitInfo(sha);
  mainCache = { commit, fetchedAt: Date.now(), error: '' };
  log?.(`GitHub main: ${commit.shortSha} — ${commit.message}`);
  return commit;
}

/** Есть ли коммит локально; если нет — пробует забрать его по хешу. */
export async function ensureCommit(sha: string): Promise<string> {
  if (!SHA_RE.test(sha)) throw new Error('Некорректный хеш коммита');
  const known = await git(['cat-file', '-e', `${sha}^{commit}`], 15_000);
  if (known.code === 0) {
    return (await git(['rev-parse', `${sha}^{commit}`], 15_000)).stdout.trim();
  }
  const fetched = await git(['fetch', '--force', '--no-tags', '--no-write-fetch-head', config.gitUrl, sha], 180_000);
  if (fetched.code !== 0) {
    throw new Error(
      `Коммита ${sha.slice(0, 7)} нет на сервере и GitHub не отдал его. Возможно, main переписали (force push).`,
    );
  }
  const resolved = await git(['rev-parse', `${sha}^{commit}`], 15_000);
  return resolved.stdout.trim();
}

/** Сколько коммитов между версиями (null — одна из них неизвестна серверу). */
export async function commitsBetween(fromSha: string, toSha: string): Promise<number | null> {
  if (!SHA_RE.test(fromSha) || !SHA_RE.test(toSha)) return null;
  const result = await git(['rev-list', '--count', `${fromSha}..${toSha}`], 30_000);
  if (result.code !== 0) return null;
  const count = Number(result.stdout.trim());
  return Number.isFinite(count) ? count : null;
}

/** Распаковывает ровно тот коммит в чистый каталог: сборка не зависит от того, что сейчас в рабочей копии. */
async function exportCommit(sha: string, dir: string, log: (line: string) => void): Promise<void> {
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  const tar = path.join(config.buildsDir, `src-${process.pid}-${Date.now()}.tar`);
  log(`Распаковываю исходники ${sha.slice(0, 7)}…`);
  const archive = await git(['archive', '--format=tar', `--output=${tar}`, sha], 180_000);
  if (archive.code !== 0) throw commandError(archive, 'git archive');
  try {
    const extract = await runCommand('tar', ['-xf', tar, '-C', dir], { timeoutMs: 180_000 });
    if (extract.code !== 0) throw commandError(extract, 'tar');
  } finally {
    fs.rmSync(tar, { force: true });
  }
}

export async function imageExists(tag: string): Promise<boolean> {
  const result = await runCommand('docker', ['image', 'inspect', tag], { timeoutMs: 20_000 });
  return result.code === 0;
}

/** Образы с коммитами — самые новые первыми (для отката и очистки). */
export async function shaImages(): Promise<string[]> {
  const result = await runCommand('docker', ['image', 'ls', '--format', '{{.Tag}}', '--filter', 'reference=timbagram:sha-*'], {
    timeoutMs: 30_000,
  });
  if (result.code !== 0) return [];
  const tags = result.stdout
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((tag) => /^sha-([0-9a-f]{7,40})$/i.exec(tag)?.[1]?.toLowerCase() ?? null)
    .filter((sha): sha is string => Boolean(sha));
  return [...new Set(tags)];
}

/** Removes only old commit tags belonging to TimbaGram, never forced or daemon-wide. */
export async function cleanupImages(log: (line: string) => void, keep = 2, protectedSha?: string | null): Promise<string> {
  const listed = await runCommand('docker', ['image', 'ls', '--no-trunc', '--filter', 'reference=timbagram:*', '--format', '{{json .}}'], { timeoutMs: 30_000 });
  if (listed.code !== 0) throw commandError(listed, 'Список образов');
  const images = listed.stdout.trim().split('\n').filter(Boolean).map(line => JSON.parse(line) as { ID: string; Repository: string; Tag: string });
  const protectedIds = new Set<string>();
  for (const image of images) {
    if (image.Repository === 'timbagram' && ['latest', 'prev'].includes(image.Tag)) protectedIds.add(image.ID);
    if (protectedSha && /^sha-[0-9a-f]{7,40}$/i.test(image.Tag) && (image.Tag.slice(4).startsWith(protectedSha) || protectedSha.startsWith(image.Tag.slice(4)))) protectedIds.add(image.ID);
  }
  // Stopped containers count too: they must remain startable after cleanup.
  const containers = await runCommand('docker', ['ps', '-aq'], { timeoutMs: 30_000 });
  if (containers.code !== 0) throw commandError(containers, 'Список контейнеров');
  const names = containers.stdout.trim().split(/\s+/).filter(Boolean);
  if (names.length) {
    const used = await runCommand('docker', ['inspect', '--format', '{{.Image}}', ...names], { timeoutMs: 30_000 });
    if (used.code !== 0) throw commandError(used, 'Образы контейнеров');
    for (const id of used.stdout.trim().split(/\s+/)) protectedIds.add(id);
  }
  // The test image may be prepared while its container has not yet been recreated.
  const dev = await runCommand('docker', ['image', 'ls', '--no-trunc', '--filter', 'reference=timbagram-dev:latest', '--format', '{{.ID}}'], { timeoutMs: 30_000 });
  if (dev.code !== 0) throw commandError(dev, 'Образ тестового сервера');
  for (const id of dev.stdout.trim().split(/\s+/).filter(Boolean)) protectedIds.add(id);
  const reserves = new Set<string>();
  let removed = 0;
  const failures: string[] = [];
  // Docker lists images newest first. Count image IDs, not aliases of the same image.
  for (const image of images) {
    if (image.Repository !== 'timbagram' || !/^sha-[0-9a-f]{7,40}$/i.test(image.Tag) || protectedIds.has(image.ID)) continue;
    if (!reserves.has(image.ID) && reserves.size < keep) reserves.add(image.ID);
    if (reserves.has(image.ID)) continue;
    const tag = `timbagram:${image.Tag}`;
    log(`Удаляю ${tag}…`);
    const result = await runCommand('docker', ['image', 'rm', tag], { timeoutMs: 30_000, onLine: log });
    if (result.code !== 0) { failures.push(tag); log(`Не удалось удалить ${tag}: ${tail(result)}`); }
    else removed++;
  }
  log(`Удалено старых тегов: ${removed}. Образы контейнеров, прод, тест и откат сохранены.`);
  if (failures.length) throw new Error(`Не удалось удалить образов: ${failures.length}. Подробности в журнале.`);
  return removed ? `Очистка завершена: удалено ${removed} старых тегов` : 'Старых образов для удаления нет';
}

// ---------- тестовый сервер ----------

const DEV_IMAGE = 'timbagram-dev-npm:latest';
const DEV_RUNTIME = ['Dev.Dockerfile', 'dev-vite.config.mjs'].map(file =>
  fileURLToPath(new URL(`../${file}`, import.meta.url)));
const DEV_MANIFESTS = [
  'package.json', 'package-lock.json', 'shared/package.json', 'server/package.json',
  'client/package.json', 'docs/package.json', 'panel/package.json',
];

async function devCheckout(sha: string, log: (line: string) => void): Promise<string> {
  const checkout = path.join(config.dev.sourceDir, sha);
  if (fs.existsSync(checkout)) return checkout;
  fs.mkdirSync(config.dev.sourceDir, { recursive: true });
  fs.mkdirSync(config.buildsDir, { recursive: true });
  const staging = fs.mkdtempSync(path.join(config.dev.sourceDir, '.checkout-'));
  try {
    await exportCommit(sha, staging, log);
    fs.renameSync(staging, checkout);
    return checkout;
  } finally {
    fs.rmSync(staging, { recursive: true, force: true });
  }
}

async function ensureDevDependencies(checkout: string, log: (line: string) => void): Promise<void> {
  const runtime = DEV_RUNTIME.map(file => fs.readFileSync(file));
  const manifests = DEV_MANIFESTS.map(file => fs.readFileSync(path.join(checkout, file)));
  const hash = createHash('sha256');
  for (const file of [...runtime, ...manifests]) hash.update(file).update('\0');
  const fingerprint = hash.digest('hex');
  const label = 'timbagram.dev-deps';
  const current = await runCommand('docker', ['image', 'inspect', DEV_IMAGE, '--format', `{{index .Config.Labels "${label}"}}`], {
    timeoutMs: 20_000,
  });
  if (current.code === 0 && current.stdout.trim() === fingerprint) {
    log('Использую ранее установленные npm-зависимости.');
    return;
  }

  log('Готовлю npm-зависимости для тестового сервера…');
  const context = fs.mkdtempSync(path.join(config.buildsDir, 'npm-'));
  try {
    fs.writeFileSync(path.join(context, 'Dockerfile'), runtime[0]!);
    fs.writeFileSync(path.join(context, 'dev-vite.config.mjs'), runtime[1]!);
    for (const [index, file] of DEV_MANIFESTS.entries()) {
      const dest = path.join(context, file);
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.writeFileSync(dest, manifests[index]!);
    }
    const result = await runCommand('docker', [
      'build', '-t', DEV_IMAGE, '--label', `${label}=${fingerprint}`, context,
    ], { timeoutMs: 15 * 60_000, onLine: log });
    if (result.code !== 0) throw commandError(result, 'Подготовка npm-зависимостей');
  } finally {
    fs.rmSync(context, { recursive: true, force: true });
  }
}

export async function prepareDev(sha: string, log: (line: string) => void): Promise<CommitInfo> {
  const full = await ensureCommit(sha);
  if (!/^[0-9a-f]{40}$/.test(full)) throw new Error('Не удалось определить полный хеш тестового коммита');
  const commit = await commitInfo(full);
  const active = devSha(await inspect(config.dev.name));
  const checkout = await devCheckout(full, log);
  await ensureDevDependencies(checkout, log);

  log(`Запускаю npm dev на ${commit.shortSha}…`);
  await composeUp(config.dev.service, {
    dev: { sha: full, checkout },
    log,
  });
  const health = await waitHealthy(config.dev.internal, 90, log);
  if (!health.ok) {
    const logs = await runCommand('docker', ['logs', '--tail', '80', config.dev.name], { timeoutMs: 20_000, onLine: log });
    if (logs.code !== 0) log(tail(logs));
    throw new Error(`Тестовый сервер не ответил: ${health.error ?? 'нет ответа'}. Журнал: docker logs ${config.dev.name}`);
  }
  log(`Тест отвечает (${health.ms} мс), версия ${health.version ?? '—'}`);
  // Оставляем текущий снимок и предшествующий для повторного запуска.
  for (const entry of fs.readdirSync(config.dev.sourceDir)) {
    if (/^[0-9a-f]{40}$/.test(entry) && entry !== full && entry !== active) {
      fs.rmSync(path.join(config.dev.sourceDir, entry), { recursive: true, force: true });
    }
  }
  return commit;
}

/** Кнопка сброса: стирает только отдельную тестовую базу и запускает тот же коммит. */
export async function resetDevData(log: (line: string) => void): Promise<void> {
  const target = path.resolve(config.dev.dataDir);
  const prod = path.join(config.dataRoot, 'data');
  if (target === prod || target.startsWith(prod + path.sep) ||
      !target.startsWith(config.dataRoot + path.sep) || !path.basename(target).startsWith('data-')) {
    throw new Error(`Отказ: ${target} не похож на каталог данных тестового сервера`);
  }
  if (!devSha(await inspect(config.dev.name))) {
    throw new Error('Сначала запустите npm-тест на выбранном коммите.');
  }
  log('Останавливаю тестовый сервер…');
  await stopContainer('dev', log);
  log(`Удаляю тестовую базу: ${target}`);
  fs.rmSync(target, { recursive: true, force: true });
  fs.mkdirSync(target, { recursive: true });
  log('Запускаю тест с чистой базой — тестовые пользователи и чаты создадутся при старте…');
  await startContainer('dev', log);
  log('Тестовая база создана заново');
}

export async function startDev(log: (line: string) => void): Promise<CommitInfo | null> {
  let main: CommitInfo;
  try {
    main = await fetchMain(log);
  } catch (error) {
    if (!devSha(await inspect(config.dev.name))) throw error;
    log(`Не удалось проверить GitHub (${(error as Error).message}) — запускаю подготовленный коммит.`);
    await startContainer('dev', log);
    return null;
  }
  return prepareDev(main.sha, log);
}

// ---------- откат прода ----------

/**
 * Откат на уже собранный образ (его не надо пересобирать): тег с коммитом становится latest,
 * прод пересоздаётся и проверяется. Если образа нет — честно говорим об этом.
 */
export async function rollbackProd(previousSha: string | null, log: (line: string) => void): Promise<string> {
  const candidates = [
    previousSha ? `timbagram:sha-${previousSha}` : '',
    'timbagram:prev',
  ].filter(Boolean);
  let chosen = '';
  for (const tag of candidates) {
    if (await imageExists(tag)) {
      chosen = tag;
      break;
    }
  }
  if (!chosen) {
    throw new Error(
      `Не нашёл предыдущий образ (${candidates.join(' или ')}). Разверните нужный коммит через обычный деплой.`,
    );
  }
  log(`Откатываюсь на ${chosen}…`);
  const tagged = await runCommand('docker', ['tag', chosen, 'timbagram:latest'], { timeoutMs: 30_000 });
  if (tagged.code !== 0) throw commandError(tagged, 'docker tag');
  await composeUp(config.prod.service, { forceRecreate: true, log });
  const health = await waitHealthy(config.prod.internal, 180, log);
  if (!health.ok) throw new Error(`Прод не ответил после отката: ${health.error ?? 'нет ответа'}`);
  log(`Прод снова отвечает (${health.ms} мс)`);
  return chosen;
}
