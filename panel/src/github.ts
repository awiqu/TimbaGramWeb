import { config } from './config.ts';

/**
 * GitHub API: панель запускает workflow_dispatch «deploy» ровно для проверенного коммита и следит
 * за ходом запуска. Сборка и замена контейнера остаются в GitHub Actions (ssh на домашний сервер),
 * поэтому пароли и ключи по-прежнему живут только в секретах Actions.
 *
 * Нужен fine-grained token: Actions — Read and write, Contents — Read (достаточно для публичного
 * репозитория; прав на запись в код панель не просит).
 */

export interface GhRun {
  id: number;
  name: string;
  event: string;
  status: string;
  conclusion: string | null;
  createdAt: number;
  updatedAt: number;
  url: string;
  headSha: string;
}

interface RawRun {
  id: number;
  name?: string;
  event?: string;
  status?: string;
  conclusion?: string | null;
  created_at?: string;
  updated_at?: string;
  html_url?: string;
  head_sha?: string;
}

export const githubReady = () => Boolean(config.githubToken);

export class GithubError extends Error {
  status: number;
  constructor(message: string, status = 0) {
    super(message);
    this.status = status;
  }
}

async function api<T>(pathname: string, init: RequestInit = {}): Promise<T> {
  if (!config.githubToken) {
    throw new GithubError('Не задан PANEL_GITHUB_TOKEN — панель не может запускать деплой в GitHub', 0);
  }
  let response: Response;
  try {
    response = await fetch(`https://api.github.com${pathname}`, {
      ...init,
      signal: AbortSignal.timeout(20_000),
      headers: {
        accept: 'application/vnd.github+json',
        authorization: `Bearer ${config.githubToken}`,
        'x-github-api-version': '2022-11-28',
        'user-agent': 'TimbaGram-Panel/1.0',
        ...(init.body ? { 'content-type': 'application/json' } : {}),
        ...(init.headers ?? {}),
      },
    });
  } catch (error) {
    throw new GithubError(`GitHub недоступен: ${(error as Error).message}`);
  }
  if (response.status === 204) return undefined as T;
  const text = await response.text();
  if (!response.ok) {
    let message = `GitHub ответил ${response.status}`;
    try {
      const parsed = JSON.parse(text) as { message?: string };
      if (parsed.message) message = parsed.message;
    } catch {
      // не JSON — оставляем код
    }
    if (response.status === 401) message = 'GitHub token недействителен или истёк (PANEL_GITHUB_TOKEN)';
    if (response.status === 403) message = `GitHub запретил действие: ${message}. Проверьте права token (Actions: Read and write)`;
    if (response.status === 404) message = `Workflow ${config.workflow} не найден в main репозитория ${config.repository}`;
    throw new GithubError(message, response.status);
  }
  try {
    return JSON.parse(text) as T;
  } catch {
    return undefined as T;
  }
}

/** Запуск деплоя: тот же workflow, что и раньше, но с точным коммитом в input. */
export async function dispatchDeploy(sha: string): Promise<void> {
  await api(`/repos/${config.repository}/actions/workflows/${config.workflow}/dispatches`, {
    method: 'POST',
    body: JSON.stringify({ ref: 'main', inputs: { action: 'deploy', sha } }),
  });
}

export const shortSha = (sha: string) => sha.slice(0, 7);

export async function listRuns(limit = 8): Promise<GhRun[]> {
  if (!config.githubToken) return [];
  const data = await api<{ workflow_runs?: RawRun[] }>(
    `/repos/${config.repository}/actions/workflows/${config.workflow}/runs?per_page=${limit}&exclude_pull_requests=true`,
  );
  return (data.workflow_runs ?? []).map((run) => ({
    id: run.id,
    name: run.name ?? '',
    event: run.event ?? '',
    status: run.status ?? '',
    conclusion: run.conclusion ?? null,
    createdAt: run.created_at ? Date.parse(run.created_at) : 0,
    updatedAt: run.updated_at ? Date.parse(run.updated_at) : 0,
    url: run.html_url ?? '',
    headSha: run.head_sha ?? '',
  }));
}

/**
 * Находит запуск, созданный после нажатия кнопки: у workflow_dispatch имя запуска содержит
 * короткий хеш (run-name в docker.yml), поэтому его видно и без поля inputs в API.
 */
export function matchRun(runs: GhRun[], sha: string, since: number): GhRun | null {
  const found = runs.find(
    (run) =>
      run.event === 'workflow_dispatch' &&
      run.createdAt >= since - 60_000 &&
      run.name.startsWith('deploy') &&
      run.name.includes(shortSha(sha)),
  );
  return found ?? null;
}

export interface GhStep {
  number: number;
  name: string;
  status: string;
  conclusion: string | null;
}

interface RawRunJob {
  name?: string;
  status?: string;
  conclusion?: string | null;
  steps?: {
    number?: number;
    name?: string;
    status?: string;
    conclusion?: string | null;
  }[];
}

export async function listRunSteps(runId: number): Promise<GhStep[]> {
  if (!config.githubToken || !runId) return [];
  const data = await api<{ jobs?: RawRunJob[] }>(
    `/repos/${config.repository}/actions/runs/${runId}/jobs?per_page=10`,
  );
  const deployJob =
    (data.jobs ?? []).find((j) => /deploy/i.test(j.name ?? '')) ?? (data.jobs ?? [])[0];
  return (deployJob?.steps ?? []).map((s, idx) => ({
    number: s.number ?? idx + 1,
    name: s.name ?? `Шаг ${idx + 1}`,
    status: s.status ?? '',
    conclusion: s.conclusion ?? null,
  }));
}
