import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import * as auth from './auth.ts';
import { config, type TargetName } from './config.ts';
import * as gh from './github.ts';
import { jobs } from './jobs.ts';
import * as ops from './ops.ts';
import * as store from './store.ts';

/**
 * HTTP-сервер панели. Без фреймворка и без сборки: Node 24 сам исполняет TypeScript, поэтому
 * контейнеру панели не нужны node_modules — только docker CLI и git.
 *
 * Все изменяющие запросы требуют cookie устройства (вход по коду) и заголовок x-panel-action:
 * чужой сайт не сможет ни нажать «В прод», ни остановить прод через браузер владельца.
 */

const PANEL_VERSION = '1.0.0';
const PUBLIC_DIR = path.resolve(import.meta.dirname, '../public');
const TEST_ACCOUNTS = [
  { username: 'alice', password: 'test12345', name: 'Алиса Иванова' },
  { username: 'bob', password: 'test12345', name: 'Борис Петров' },
  { username: 'carol', password: 'test12345', name: 'Карина Смирнова' },
];

let dockerOk = false;
let sourceOk = false;

// ---------- SSE ----------

const clients = new Set<http.ServerResponse>();

function broadcast(type: string, data: unknown = null) {
  const payload = `data: ${JSON.stringify({ type, data })}\n\n`;
  for (const client of clients) {
    try {
      client.write(payload);
    } catch {
      clients.delete(client);
    }
  }
}

jobs.onEvent((job) => {
  invalidateState();
  broadcast('job', job);
});

// ---------- ответы ----------

function commonHeaders(res: http.ServerResponse) {
  res.setHeader('x-content-type-options', 'nosniff');
  res.setHeader('x-frame-options', 'DENY');
  res.setHeader('referrer-policy', 'no-referrer');
  res.setHeader('permissions-policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader(
    'content-security-policy',
    "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
  );
  res.setHeader('cache-control', 'no-store');
}

function sendJson(res: http.ServerResponse, status: number, data: unknown, headers: Record<string, string> = {}) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(body),
    ...headers,
  });
  res.end(body);
}

function sendError(res: http.ServerResponse, status: number, message: string, extra: Record<string, unknown> = {}) {
  sendJson(res, status, { error: true, message, ...extra });
}

async function readJson<T = Record<string, unknown>>(req: http.IncomingMessage, limit = 64 * 1024): Promise<T> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    const buffer = chunk as Buffer;
    size += buffer.length;
    if (size > limit) throw new Error('Слишком большой запрос');
    chunks.push(buffer);
  }
  if (!size) return {} as T;
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8')) as T;
  } catch {
    throw new Error('Некорректный JSON');
  }
}

const requireCsrf = (req: http.IncomingMessage) => req.headers['x-panel-action'] === '1';

// ---------- состояние ----------

function safeStatus(target: TargetName) {
  return ops.containerStatus(target).catch((error) => ({
    name: config[target].name,
    exists: false,
    running: false,
    status: 'unknown',
    startedAt: null,
    uptimeSec: null,
    image: '',
    imageId: '',
    sha: null,
    restartCount: 0,
    health: null,
    url: config[target].url,
    internalUrl: config[target].internal,
    error: (error as Error).message,
  }));
}

interface RunsCache {
  at: number;
  runs: gh.GhRun[];
}

let runsCache: RunsCache = { at: 0, runs: [] };
let runsError = '';

async function githubRuns(): Promise<gh.GhRun[]> {
  if (!gh.githubReady()) return [];
  if (Date.now() - runsCache.at < 30_000) return runsCache.runs;
  try {
    const runs = await gh.listRuns(8);
    runsCache = { at: Date.now(), runs };
    runsError = '';
    return runs;
  } catch (error) {
    runsError = (error as Error).message;
    return runsCache.runs;
  }
}

let snapshotCache: { at: number; data: unknown } | null = null;
let snapshotInFlight: Promise<unknown> | null = null;
let snapshotVersion = 0;

/** Любое изменение состояния сбрасывает снимок: UI не должен пять секунд видеть старые данные. */
function invalidateState() {
  snapshotCache = null;
  snapshotVersion++;
}

function stateChanged() {
  invalidateState();
  broadcast('state');
}

async function snapshot(force = false): Promise<unknown> {
  if (!force && snapshotCache && Date.now() - snapshotCache.at < 4000) return snapshotCache.data;
  if (snapshotInFlight) return snapshotInFlight;
  const version = snapshotVersion;
  snapshotInFlight = buildSnapshot()
    .then((data) => {
      // если во время сборки что-то изменилось, не кладём устаревший снимок в кэш
      if (version === snapshotVersion) snapshotCache = { at: Date.now(), data };
      return data;
    })
    .finally(() => {
      snapshotInFlight = null;
    });
  return snapshotInFlight;
}

async function buildSnapshot() {
  const [prod, dev, repo, images] = await Promise.all([
    safeStatus('prod'),
    safeStatus('dev'),
    ops.repoInfo().catch((error) => ({ ok: false, branch: '', head: '', dirty: false, error: (error as Error).message })),
    ops.shaImages().catch(() => [] as string[]),
  ]);
  sourceOk = repo.ok;
  const state = store.get();
  if (!prod.sha && prod.exists) {
    const lastSuccess = state.deployments.find(
      (d) => d.status === 'success' && /^[0-9a-f]{7,40}$/i.test(d.sha),
    );
    if (lastSuccess) {
      prod.sha = lastSuccess.sha;
    } else if (repo.ok && /^[0-9a-f]{7,40}$/i.test(repo.head)) {
      prod.sha = repo.head;
    }
  }
  const main = ops.cachedMain();
  const runs = await githubRuns();
  const active = state.deployments.filter((d) => d.status === 'queued' || d.status === 'running');

  const statusOf = (n: store.PanelNotification): string => {
    if (n.deployedAt) return 'deployed';
    if (active.some((d) => d.notificationId === n.id)) return 'deploying';
    const failed = state.deployments.find(
      (d) => d.notificationId === n.id && (d.status === 'failure' || d.status === 'cancelled'),
    );
    if (failed) return 'failed';
    if (n.testedOk && n.testedSha && (n.sha.startsWith(n.testedSha) || n.testedSha.startsWith(n.sha))) return 'tested';
    return 'new';
  };
  const deployErrorOf = (n: store.PanelNotification): string =>
    state.deployments.find((d) => d.notificationId === n.id && (d.status === 'failure' || d.status === 'cancelled'))?.error ?? '';

  const [prodAhead, devAhead] = await Promise.all([
    prod.sha && main.commit ? ops.commitsBetween(prod.sha, main.commit.sha) : Promise.resolve(null),
    dev.sha && main.commit ? ops.commitsBetween(dev.sha, main.commit.sha) : Promise.resolve(null),
  ]);

  return {
    panel: {
      version: PANEL_VERSION,
      now: Date.now(),
      urls: { prod: config.prod.url, dev: config.dev.url, repo: `https://github.com/${config.repository}` },
      githubReady: gh.githubReady(),
      runsError,
      ciReady: Boolean(config.ciToken),
      dockerOk,
      sourceOk,
      gitError: repo.error,
      mainError: main.error,
      accounts: TEST_ACCOUNTS,
      tested: state.devTested,
      images,
    },
    prod: { ...prod, behind: prodAhead },
    dev: { ...dev, behind: devAhead },
    git: {
      main: main.commit,
      fetchedAt: main.fetchedAt,
      error: main.error,
      branch: repo.branch,
      head: repo.head,
      dirty: repo.dirty,
      repoOk: repo.ok,
    },
    runs,
    notifications: state.notifications
      .filter((n) => !n.dismissedAt)
      .slice(0, 60)
      .map((n) => {
        const status = statusOf(n);
        return { ...n, status, deployError: status === 'failed' ? deployErrorOf(n) : '' };
      }),
    deployments: state.deployments,
    devices: state.devices,
    session: { deviceId: '', deviceName: '' },
    jobs: jobs
      .list()
      .slice(0, 6)
      .map((job) => ({ ...job, lines: job.lines.slice(-40) })),
    unread: state.notifications.filter((n) => !n.dismissedAt && !n.readAt).length,
  };
}

// ---------- фоновые задачи ----------

let refreshingMain = false;

async function refreshMain(): Promise<void> {
  if (refreshingMain) return;
  refreshingMain = true;
  try {
    await ops.fetchMain();
    const repo = await ops.repoInfo();
    sourceOk = repo.ok;
    stateChanged();
  } catch (error) {
    console.warn('panel: не удалось проверить GitHub —', (error as Error).message);
  } finally {
    refreshingMain = false;
  }
}

let tickingDeployments = false;

/** Следит за запусками GitHub Actions, которые панель отправила деплоить проверенный коммит. */
async function tickDeployments(): Promise<void> {
  if (tickingDeployments) return;
  const allActive = store.activeDeployments();
  // Откат выполняется в панели, а не в GitHub Actions: если панель перезапустили посреди
  // отката, запись не должна висеть «в процессе» и блокировать следующие деплои.
  for (const operation of allActive) {
    if (operation.trigger === 'rollback' && Date.now() - operation.startedAt > 15 * 60_000) {
      store.updateDeployment(operation.id, {
        status: 'failure',
        finishedAt: Date.now(),
        error: 'Панель перезапустилась во время отката — проверьте состояние прода',
      });
    }
  }
  const active = allActive.filter((d) => d.trigger !== 'rollback');
  if (!active.length) return;
  tickingDeployments = true;
  let changed = false;
  try {
    let runs: gh.GhRun[];
    try {
      runs = await gh.listRuns(10);
    } catch (error) {
      // Если GitHub API временно недоступен, нельзя объявлять деплой неудачным:
      // Actions может спокойно работать. Просто повторим проверку через 10 секунд.
      console.warn('panel: не удалось проверить запуски GitHub —', (error as Error).message);
      return;
    }
    for (const deployment of active) {
      if (Date.now() - deployment.startedAt > 45 * 60_000) {
        store.updateDeployment(deployment.id, {
          status: 'failure',
          finishedAt: Date.now(),
          error: 'Деплой не завершился за 45 минут',
        });
        changed = true;
        continue;
      }
      const run = deployment.runId
        ? (runs.find((r) => r.id === deployment.runId) ?? null)
        : gh.matchRun(runs, deployment.sha, deployment.startedAt);
      if (!run) {
        if (Date.now() - deployment.startedAt > 3 * 60_000) {
          store.updateDeployment(deployment.id, {
            status: 'failure',
            finishedAt: Date.now(),
            error: 'GitHub Actions не создал запуск за 3 минуты — проверьте, что workflow и token настроены',
          });
          changed = true;
        }
        continue;
      }
      const patch: Partial<store.PanelDeployment> = { runId: run.id, runUrl: run.url };
      if (run.status !== 'completed') {
        patch.status = run.status === 'in_progress' ? 'running' : 'queued';
      } else {
        patch.finishedAt = Date.now();
        if (run.conclusion === 'success') {
          patch.status = 'success';
          const health = await ops.probe(config.prod.internal);
          if (!health.ok) {
            patch.status = 'failure';
            patch.error = `GitHub Actions завершил деплой, но прод не отвечает: ${health.error ?? 'нет ответа'}. Можно откатиться кнопкой «Откатить».`;
          }
        } else {
          patch.status = run.conclusion === 'cancelled' ? 'cancelled' : 'failure';
          patch.error = `GitHub Actions: ${run.conclusion ?? 'запуск завершился без результата'}`;
        }
      }
      const updated = store.updateDeployment(deployment.id, patch);
      if (updated?.notificationId && updated.status === 'success') {
        store.updateNotification(updated.notificationId, { deployedAt: Date.now(), deploymentId: updated.id });
      }
      changed = true;
    }
    if (changed) stateChanged();
  } catch (error) {
    console.warn('panel: не удалось проверить деплой —', (error as Error).message);
  } finally {
    tickingDeployments = false;
  }
}

// ---------- действия ----------

function startJob(
  res: http.ServerResponse,
  target: TargetName | 'panel',
  title: string,
  task: (log: (line: string) => void) => Promise<string | void>,
) {
  // Одна операция на цель за раз: второй сборке того же теста нечего делать, а
  // «стоп» посреди сборки только запутал бы. Очередь в jobs остаётся страховкой.
  const busy = jobs.active().find((job) => job.target === target);
  if (busy) {
    return sendError(res, 409, `Сейчас выполняется «${busy.title}» — дождитесь окончания`);
  }
  const job = jobs.start(target, title, task);
  sendJson(res, 202, { ok: true, job });
  stateChanged();
}

async function currentProdSha(): Promise<string | null> {
  try {
    const st = await ops.containerStatus('prod');
    if (st.sha) return st.sha;
    const lastSuccess = store
      .get()
      .deployments.find((d) => d.status === 'success' && /^[0-9a-f]{7,40}$/i.test(d.sha));
    if (lastSuccess) return lastSuccess.sha;
    const repo = await ops.repoInfo();
    if (repo.ok && /^[0-9a-f]{7,40}$/i.test(repo.head)) return repo.head;
    return null;
  } catch {
    return null;
  }
}

async function monitorDeploymentJob(
  deploymentId: string,
  fullSha: string,
  commitMsg: string,
  log: (line: string) => void,
): Promise<string> {
  const short = fullSha.slice(0, 7);
  log(`Отправлен запрос workflow_dispatch для коммита ${short} — «${commitMsg}»`);
  log('Ожидаю регистрацию запуска в GitHub Actions…');

  let announcedRunId = 0;
  let announcedRunning = false;
  const seenStepStates = new Map<number, string>();
  let lastHeartbeatAt = Date.now();

  while (true) {
    await new Promise((r) => setTimeout(r, 5000));
    runsCache = { at: 0, runs: [] };
    await tickDeployments();

    const dep = store.get().deployments.find((d) => d.id === deploymentId);
    if (!dep) throw new Error('Запись о деплое не найдена');

    if (dep.runId && dep.runId !== announcedRunId) {
      announcedRunId = dep.runId;
      log(`Запуск GitHub Actions #${dep.runId}: ${dep.runUrl || 'создан'}`);
    }

    if (dep.status === 'running' && !announcedRunning) {
      announcedRunning = true;
      log('Runner запущен — выполняется подключение по SSH и сборка образа на сервере…');
    }

    if (dep.runId && (dep.status === 'running' || dep.status === 'queued')) {
      try {
        const steps = await gh.listRunSteps(dep.runId);
        for (const step of steps) {
          const prev = seenStepStates.get(step.number);
          const cur = `${step.status}:${step.conclusion ?? ''}`;
          if (cur === prev) continue;
          seenStepStates.set(step.number, cur);
          if (step.status === 'in_progress') {
            log(`⏳ Шаг ${step.number}: ${step.name}…`);
            lastHeartbeatAt = Date.now();
          } else if (step.status === 'completed') {
            if (step.conclusion === 'success') {
              log(`✓ Шаг ${step.number}: ${step.name}`);
              lastHeartbeatAt = Date.now();
            } else if (step.conclusion && step.conclusion !== 'skipped') {
              log(`✕ Шаг ${step.number}: ${step.name} (${step.conclusion})`);
              lastHeartbeatAt = Date.now();
            }
          }
        }
      } catch {
        // Ошибка чтения шагов не должна прерывать ожидание деплоя
      }
    }

    if (dep.status === 'success') {
      return `✅ Прод успешно обновлён до ${short} и отвечает!`;
    }
    if (dep.status === 'failure' || dep.status === 'cancelled') {
      throw new Error(dep.error || `Деплой завершился со статусом ${dep.status}`);
    }

    if (Date.now() - lastHeartbeatAt >= 20_000) {
      const elapsedSec = Math.round((Date.now() - dep.startedAt) / 1000);
      log(
        dep.runId
          ? `… выполняется деплой на сервере (${elapsedSec} с)…`
          : `… ожидаю старт GitHub Actions (${elapsedSec} с)…`,
      );
      lastHeartbeatAt = Date.now();
    }
  }
}

async function handleAction(req: http.IncomingMessage, res: http.ServerResponse, device: store.PanelDevice) {
  if (!requireCsrf(req)) return sendError(res, 403, 'Нет заголовка x-panel-action');
  const body = await readJson<Record<string, unknown>>(req);
  const action = String(body.action ?? '');
  const text = (key: string) => (typeof body[key] === 'string' ? (body[key] as string) : '');
  const notificationId = text('notificationId');
  const cleanupRunning = () => jobs.active().some(job => job.title === 'Очистка старых образов');
  if (cleanupRunning() && /^(prod\.|dev\.|deploy\.|images\.)/.test(action)) {
    return sendError(res, 409, 'Идёт очистка образов — дождитесь окончания');
  }

  const deploymentRunning = () => {
    const active = store.activeDeployments()[0];
    if (!active) return false;
    sendError(res, 409, `Сейчас идёт деплой ${active.shortSha} — дождитесь окончания`);
    return true;
  };

  switch (action) {
    case 'images.cleanup': {
      if (store.activeDeployments().length || jobs.active().some(job => job.target === 'prod' || job.target === 'dev')) {
        return sendError(res, 409, 'Идёт сборка или деплой — дождитесь окончания');
      }
      const previous = store.get().deployments.find(d => d.previousSha)?.previousSha;
      return startJob(res, 'panel', 'Очистка старых образов', log => ops.cleanupImages(log, 2, previous));
    }
    case 'prod.start': {
      const busy = deploymentRunning();
      if (busy) return busy;
      return startJob(res, 'prod', 'Запуск прода', async (log) => {
        await ops.startContainer('prod', log);
      });
    }
    case 'prod.stop': {
      const busy = deploymentRunning();
      if (busy) return busy;
      return startJob(res, 'prod', 'Остановка прода', async (log) => {
        await ops.stopContainer('prod', log);
      });
    }
    case 'prod.restart': {
      const busy = deploymentRunning();
      if (busy) return busy;
      return startJob(res, 'prod', 'Перезапуск прода', async (log) => {
        await ops.restartContainer('prod', log);
      });
    }
    case 'prod.rollback': {
      const busy = deploymentRunning();
      if (busy) return busy;
      const prev = text('sha') || store.get().deployments.find((d) => d.previousSha)?.previousSha || null;
      return startJob(res, 'prod', `Откат прода${prev ? ` на ${prev.slice(0, 7)}` : ''}`, async (log) => {
        const deployment = store.addDeployment({
          sha: prev ?? '',
          message: 'Откат на предыдущую версию',
          trigger: 'rollback',
          previousSha: null,
          notificationId: null,
        });
        store.updateDeployment(deployment.id, { status: 'running' });
        try {
          const tag = await ops.rollbackProd(prev, log);
          const sha = /sha-([0-9a-f]{7,40})/i.exec(tag)?.[1]?.toLowerCase() ?? prev ?? '';
          store.updateDeployment(deployment.id, {
            status: 'success',
            finishedAt: Date.now(),
            sha,
            shortSha: sha.slice(0, 7),
            message: `Откат на ${tag}`,
          });
        } catch (error) {
          store.updateDeployment(deployment.id, {
            status: 'failure',
            finishedAt: Date.now(),
            error: (error as Error).message,
          });
          throw error;
        }
      });
    }
    case 'dev.start':
      return startJob(res, 'dev', 'Запуск тестового сервера', async (log) => {
        if (!(await ops.imageExists('timbagram-dev:latest'))) {
          log('Тестового образа ещё нет — собираю последний main из GitHub…');
          const main = await ops.fetchMain(log);
          const commit = await ops.prepareDev(main.sha, log);
          store.setDevTested(commit.sha);
          return `Тест запущен на ${commit.shortSha}`;
        }
        // Тест должен показывать свежий main: если собранный образ отстал, пересобираем его.
        let main = null;
        try {
          main = await ops.fetchMain(log);
        } catch (error) {
          log(`Не удалось проверить GitHub (${(error as Error).message}) — запускаю уже собранный образ`);
        }
        const built = await ops.imageCommit('timbagram-dev:latest');
        if (main && built && !main.sha.startsWith(built) && !built.startsWith(main.sha)) {
          log(`Собранный тест ${built.slice(0, 7)} отстал от main ${main.shortSha} — собираю свежий…`);
          const commit = await ops.prepareDev(main.sha, log);
          store.setDevTested(commit.sha);
          return `Тест запущен на ${commit.shortSha}`;
        }
        await ops.startContainer('dev', log);
      });
    case 'dev.stop':
      return startJob(res, 'dev', 'Остановка тестового сервера', async (log) => {
        await ops.stopContainer('dev', log);
      });
    case 'dev.restart':
      return startJob(res, 'dev', 'Перезапуск тестового сервера', async (log) => {
        await ops.restartContainer('dev', log);
      });
    case 'dev.reset':
      return startJob(res, 'dev', 'Сброс тестовой базы', async (log) => {
        await ops.resetDevData(log);
      });
    case 'dev.build': {
      const requested = text('sha');
      return startJob(res, 'dev', requested ? `Тест коммита ${requested.slice(0, 7)}` : 'Тест последнего main', async (log) => {
        const main = requested ? null : await ops.fetchMain(log);
        const sha = requested || main!.sha;
        const commit = await ops.prepareDev(sha, log);
        store.setDevTested(commit.sha);
        if (notificationId) {
          store.updateNotification(notificationId, {
            testedAt: Date.now(),
            testedSha: commit.sha,
            testedOk: true,
            readAt: Date.now(),
          });
        }
        stateChanged();
        return `Проверяйте: ${config.dev.url}`;
      });
    }
    case 'deploy.start': {
      const requested = text('sha');
      if (!requested) return sendError(res, 400, 'Не указан коммит для деплоя');
      if (!/^[0-9a-f]{7,40}$/i.test(requested)) return sendError(res, 400, 'Некорректный хеш коммита');
      if (store.activeDeployments().length) return sendError(res, 409, 'Деплой уже идёт — дождитесь его окончания');
      const busy = jobs.active().find((job) => job.target === 'dev' || job.target === 'prod');
      if (busy) return sendError(res, 409, `Сейчас выполняется «${busy.title}» — дождитесь окончания`);
      let full = requested;
      try {
        full = await ops.ensureCommit(requested);
      } catch {
        // пусть решает GitHub Actions: возможно, коммит есть у него, хотя локально его нет
      }
      const previousSha = await currentProdSha();
      let message = 'Деплой из панели';
      try {
        message = (await ops.commitInfo(full)).message;
      } catch {
        // нет локального коммита — сообщение не критично
      }
      // Повторная проверка после await: два одновременных нажатия не должны запустить два деплоя.
      const racedJob = jobs.active().find(job => job.target === 'dev' || job.target === 'prod' || job.title === 'Очистка старых образов');
      if (racedJob) return sendError(res, 409, `Сейчас выполняется «${racedJob.title}» — дождитесь окончания`);
      const raced = store.activeDeployments()[0];
      if (raced) return sendError(res, 409, `Деплой ${raced.shortSha} уже идёт — дождитесь его окончания`);
      const deployment = store.addDeployment({
        sha: full,
        message,
        trigger: 'panel',
        previousSha,
        notificationId: notificationId || null,
      });
      try {
        await gh.dispatchDeploy(full);
      } catch (error) {
        store.updateDeployment(deployment.id, {
          status: 'failure',
          finishedAt: Date.now(),
          error: (error as Error).message,
        });
        return sendError(res, 502, (error as Error).message, { deployment });
      }
      const job = jobs.start('prod', `Деплой в прод ${full.slice(0, 7)}`, (log) =>
        monitorDeploymentJob(deployment.id, full, message, log),
      );
      stateChanged();
      return sendJson(res, 202, { ok: true, deployment, job });
    }
    case 'notif.read':
      if (notificationId) store.updateNotification(notificationId, { readAt: Date.now() });
      else store.markRead('all');
      stateChanged();
      return sendJson(res, 200, { ok: true });
    case 'notif.readAll':
      store.markRead('all');
      stateChanged();
      return sendJson(res, 200, { ok: true });
    case 'notif.dismiss':
      if (!notificationId) return sendError(res, 400, 'Не указано уведомление');
      store.dismissNotification(notificationId);
      stateChanged();
      return sendJson(res, 200, { ok: true });
    case 'devices.revoke': {
      const id = text('id');
      if (!id) return sendError(res, 400, 'Не указано устройство');
      if (id === device.id) return sendError(res, 400, 'Это устройство нельзя завершить здесь — используйте «Выйти»');
      store.revokeDevice(id);
      stateChanged();
      return sendJson(res, 200, { ok: true });
    }
    case 'devices.revokeAll': {
      const count = store.revokeOtherDevices(device.id);
      stateChanged();
      return sendJson(res, 200, { ok: true, count });
    }
    case 'panel.refresh':
      return startJob(res, 'panel', 'Проверка GitHub', async (log) => {
        const main = await ops.fetchMain(log);
        runsCache = { at: 0, runs: [] };
        return `main: ${main.shortSha} — ${main.message}`;
      });
    default:
      return sendError(res, 400, `Неизвестное действие: ${action}`);
  }
}

// ---------- HTTP ----------

function serveStatic(req: http.IncomingMessage, res: http.ServerResponse, pathname: string) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return sendError(res, 405, 'Метод не поддерживается');
  }
  const relative = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  const file = path.resolve(PUBLIC_DIR, relative);
  if (!file.startsWith(`${PUBLIC_DIR}${path.sep}`) && file !== path.join(PUBLIC_DIR, 'index.html')) {
    return sendError(res, 403, 'Нет доступа');
  }
  let data: Buffer;
  try {
    data = fs.readFileSync(file);
  } catch {
    return sendError(res, 404, 'Файл не найден');
  }
  const ext = path.extname(file).toLowerCase();
  const type: Record<string, string> = {
    '.html': 'text/html; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.ico': 'image/x-icon',
    '.json': 'application/json; charset=utf-8',
    '.webmanifest': 'application/manifest+json',
  };
  res.setHeader('cache-control', ext === '.html' ? 'no-cache' : 'no-cache');
  res.writeHead(200, {
    'content-type': type[ext] ?? 'application/octet-stream',
    'content-length': data.length,
  });
  res.end(req.method === 'HEAD' ? undefined : data);
}

async function handleApi(req: http.IncomingMessage, res: http.ServerResponse, url: URL) {
  const pathname = url.pathname;

  if (pathname === '/api/health') {
    return sendJson(res, 200, {
      ok: true,
      version: PANEL_VERSION,
      uptimeSec: Math.round(process.uptime()),
      docker: dockerOk,
      source: sourceOk,
    });
  }

  if (pathname === '/api/login' && req.method === 'POST') {
    const ip = auth.clientIp(req);
    const blocked = auth.blockedInfo(ip);
    if (blocked.blocked) {
      return sendError(res, 429, `Слишком много неверных кодов. Попробуйте через ${Math.ceil(blocked.retryAfterSec / 60)} мин.`, {
        retryAfter: blocked.retryAfterSec,
      });
    }
    let body: { code?: string };
    try {
      body = await readJson<{ code?: string }>(req);
    } catch (error) {
      return sendError(res, 400, (error as Error).message);
    }
    const credentials = auth.credentials(req, String(body.code ?? ''));
    if (!credentials) {
      const failure = store.recordFailedAttempt(ip, config.maxAttempts, config.attemptWindowMs, config.blockMs);
      if (failure.blockedUntil > Date.now()) {
        const retryAfter = Math.ceil((failure.blockedUntil - Date.now()) / 1000);
        return sendError(res, 429, `Неверный код. Вход заблокирован на ${Math.ceil(retryAfter / 60)} мин.`, { retryAfter });
      }
      return sendError(res, 403, `Неверный код. Осталось попыток: ${failure.left}`, { left: failure.left });
    }
    store.clearAttempts(ip);
    invalidateState();
    res.setHeader('set-cookie', auth.setCookie(req, credentials.cookie));
    return sendJson(res, 200, { ok: true, device: { id: credentials.device.id, name: credentials.device.name } });
  }

  if (pathname === '/api/ci/push' && req.method === 'POST') {
    if (!config.ciToken) return sendError(res, 503, 'PANEL_CI_TOKEN не задан: уведомления из GitHub Actions не принимаются');
    const header = String(req.headers.authorization ?? '');
    const token = header.replace(/^Bearer\s+/i, '').trim();
    const a = crypto.createHash('sha256').update(token).digest();
    const b = crypto.createHash('sha256').update(config.ciToken).digest();
    if (!crypto.timingSafeEqual(a, b)) return sendError(res, 401, 'Неверный токен уведомления');
    let body: Record<string, unknown>;
    try {
      body = await readJson(req);
    } catch (error) {
      return sendError(res, 400, (error as Error).message);
    }
    const sha = String(body.sha ?? '');
    if (!/^[0-9a-f]{7,40}$/i.test(sha)) return sendError(res, 400, 'Некорректный sha');
    const files = Array.isArray(body.files) ? body.files.map(String).slice(0, 100) : [];
    const stats = (body.stats ?? {}) as Record<string, unknown>;
    const count = (value: unknown) => (Number.isFinite(Number(value)) ? Number(value) : 0);
    const notification = store.addNotification({
      sha: sha.toLowerCase(),
      message: String(body.message ?? '').slice(0, 500) || '(без сообщения)',
      author: String(body.author ?? '').slice(0, 120),
      branch: String(body.branch ?? 'main').slice(0, 80),
      commitUrl: String(body.commitUrl ?? '').slice(0, 500),
      compareUrl: String(body.compareUrl ?? '').slice(0, 500),
      files,
      stats: { added: count(stats.added), modified: count(stats.modified), removed: count(stats.removed) },
    });
    broadcast('notification', notification);
    stateChanged();
    console.log(`panel: уведомление о ${sha.slice(0, 7)} — ${notification.message}`);
    return sendJson(res, 200, { ok: true, id: notification.id });
  }

  const device = auth.currentDevice(req);
  if (!device) return sendError(res, 401, 'Нужен код доступа');

  if (pathname === '/api/session' && req.method === 'GET') {
    return sendJson(res, 200, {
      ok: true,
      version: PANEL_VERSION,
      device: { id: device.id, name: device.name },
    });
  }

  if (pathname === '/api/state' && req.method === 'GET') {
    const data = (await snapshot()) as Record<string, unknown>;
    data.session = { deviceId: device.id, deviceName: device.name };
    return sendJson(res, 200, data);
  }

  if (pathname === '/api/logs' && req.method === 'GET') {
    const target = url.searchParams.get('target') === 'dev' ? 'dev' : 'prod';
    const lines = Math.min(500, Math.max(20, Number(url.searchParams.get('lines') ?? 250) || 250));
    const text = await ops.containerLogs(target, lines);
    return sendJson(res, 200, { text, target });
  }

  if (pathname === '/api/events' && req.method === 'GET') {
    res.writeHead(200, {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-cache, no-transform',
      connection: 'keep-alive',
      'x-accel-buffering': 'no',
    });
    res.write('retry: 5000\n\n');
    res.write(`data: ${JSON.stringify({ type: 'hello', data: { version: PANEL_VERSION } })}\n\n`);
    clients.add(res);
    req.on('close', () => clients.delete(res));
    res.on('close', () => clients.delete(res));
    return;
  }

  if (pathname === '/api/action' && req.method === 'POST') {
    try {
      return await handleAction(req, res, device);
    } catch (error) {
      console.error('panel: действие не выполнено —', (error as Error).message);
      return sendError(res, 500, (error as Error).message);
    }
  }

  if (pathname === '/api/logout' && req.method === 'POST') {
    if (!requireCsrf(req)) return sendError(res, 403, 'Нет заголовка x-panel-action');
    store.revokeDevice(device.id);
    res.setHeader('set-cookie', auth.clearCookie(req));
    stateChanged();
    return sendJson(res, 200, { ok: true });
  }

  return sendError(res, 404, 'Не найдено');
}

const server = http.createServer(async (req, res) => {
  commonHeaders(res);
  let url: URL;
  try {
    url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'panel'}`);
  } catch {
    // битый Host/URL не должен ронять процесс панели
    return sendError(res, 400, 'Некорректный запрос');
  }
  try {
    if (url.pathname.startsWith('/api/')) await handleApi(req, res, url);
    else serveStatic(req, res, url.pathname);
  } catch (error) {
    console.error('panel: ошибка запроса —', (error as Error).message);
    if (!res.headersSent) sendError(res, 500, (error as Error).message);
    else res.end();
  } finally {
    if (url.pathname.startsWith('/api/') && !res.headersSent) {
      res.writeHead(500).end();
    }
  }
});

// ---------- старт ----------

async function start() {
  store.load();
  fs.mkdirSync(config.dataDir, { recursive: true });
  fs.mkdirSync(config.buildsDir, { recursive: true });

  server.listen(config.port, config.host, () => {
    console.log(`\n  TimbaGram · панель ${PANEL_VERSION}\n    http://localhost:${config.port}\n`);
    if (config.code === '5638') console.log('  Код доступа: 5638 (изменяется PANEL_CODE)');
    if (!config.ciToken) console.log('  ⚠ PANEL_CI_TOKEN не задан — GitHub Actions не сможет присылать уведомления');
    if (!config.githubToken) console.log('  ⚠ PANEL_GITHUB_TOKEN не задан — кнопка «В прод» не сможет запустить Actions');
  });

  dockerOk = await ops.dockerAvailable();
  const repo = await ops.repoInfo();
  sourceOk = repo.ok;
  if (!dockerOk) console.warn('panel: Docker недоступен — проверьте /var/run/docker.sock');
  if (!sourceOk) console.warn(`panel: ${repo.error}`);
  setTimeout(() => void refreshMain(), 8000).unref();
  setInterval(() => void refreshMain(), config.gitRefreshMs).unref();
  setInterval(() => void tickDeployments(), 10_000).unref();

  setInterval(() => {
    for (const client of clients) {
      try {
        client.write(': ping\n\n');
      } catch {
        clients.delete(client);
      }
    }
  }, 25_000).unref();
}

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    console.log(`\npanel: ${signal}, останавливаюсь`);
    for (const client of clients) {
      try {
        client.end();
      } catch {
        // уже закрыт
      }
    }
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 3000).unref();
  });
}

start().catch((error) => {
  console.error('panel: не удалось запуститься —', error);
  process.exit(1);
});
