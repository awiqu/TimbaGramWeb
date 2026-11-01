import crypto from 'node:crypto';
import type { TargetName } from './config.ts';

/**
 * Долгие операции (сборка образа, запуск контейнера, сброс базы) выполняются по очереди для
 * прода и теста отдельно: две сборки одного теста одновременно бессмысленны. Панель отдаёт
 * журнал операции в браузер по SSE, поэтому видно, на чём именно остановилась сборка.
 */

export type JobStatus = 'queued' | 'running' | 'success' | 'failure';

export interface Job {
  id: string;
  target: TargetName | 'panel';
  title: string;
  status: JobStatus;
  lines: string[];
  startedAt: number;
  finishedAt: number | null;
  error: string | null;
}

const MAX_LINES = 400;
const MAX_JOBS = 20;

type Listener = (job: Job) => void;

class JobQueue {
  private jobs: Job[] = [];
  private chains: Record<string, Promise<void>> = {};
  private listeners: Listener[] = [];
  private pending = new Set<string>();
  private timers = new Set<ReturnType<typeof setTimeout>>();

  onEvent(listener: Listener) {
    this.listeners.push(listener);
    return () => {
      this.listeners = this.listeners.filter((l) => l !== listener);
    };
  }

  private emit(job: Job) {
    // docker build сыплет строками: браузер получает журнал не чаще ~5 раз в секунду
    if (this.pending.has(job.id)) return;
    this.pending.add(job.id);
    const timer = setTimeout(() => {
      this.timers.delete(timer);
      this.pending.delete(job.id);
      for (const listener of this.listeners) listener({ ...job, lines: [...job.lines] });
    }, 200);
    this.timers.add(timer);
  }

  private prune() {
    const active = this.jobs.filter((j) => j.status === 'queued' || j.status === 'running');
    const finished = this.jobs.filter((j) => j.status === 'success' || j.status === 'failure');
    this.jobs = [...active, ...finished.slice(0, MAX_JOBS)];
  }

  /**
   * Ставит задачу в очередь. `task` получает функцию журнала; брошенная ошибка означает провал,
   * а возвращённая строка добавляется в журнал последней (например, «Готово: образ …»).
   */
  start(target: TargetName | 'panel', title: string, task: (log: (line: string) => void) => Promise<string | void>): Job {
    const job: Job = {
      id: crypto.randomBytes(8).toString('base64url'),
      target,
      title,
      status: 'queued',
      lines: [],
      startedAt: Date.now(),
      finishedAt: null,
      error: null,
    };
    this.jobs.unshift(job);
    this.prune();
    this.emit(job);

    const log = (line: string) => {
      for (const raw of String(line).split('\n')) {
        const clean = raw.trimEnd();
        if (!clean) continue;
        job.lines.push(clean.slice(0, 600));
      }
      if (job.lines.length > MAX_LINES) job.lines = job.lines.slice(-MAX_LINES);
      this.emit(job);
    };

    const previous = this.chains[target] ?? Promise.resolve();
    const run = previous
      .catch(() => {})
      .then(async () => {
        job.status = 'running';
        job.startedAt = Date.now();
        log(`▶ ${title}`);
        this.emit(job);
        try {
          const result = await task(log);
          job.status = 'success';
          if (typeof result === 'string' && result) log(result);
          log('✓ Готово');
        } catch (error) {
          job.status = 'failure';
          job.error = (error as Error).message || 'Неизвестная ошибка';
          log(`✗ ${job.error}`);
        } finally {
          job.finishedAt = Date.now();
          this.emit(job);
        }
      });

    this.chains[target] = run;
    return job;
  }

  get(id: string): Job | null {
    return this.jobs.find((j) => j.id === id) ?? null;
  }

  list(): Job[] {
    return this.jobs.map((j) => ({ ...j, lines: [...j.lines] }));
  }

  active(): Job[] {
    return this.list().filter((j) => j.status === 'queued' || j.status === 'running');
  }
}

export const jobs = new JobQueue();
