import { spawn } from 'node:child_process';

/**
 * Запуск внешних команд (git, docker) с ограничением по времени и построчной выдачей в журнал
 * панели. Ничего не выполняется через shell: только argv, поэтому пути и сообщения коммитов
 * не могут превратиться в команду.
 */

export interface CommandResult {
  code: number;
  stdout: string;
  stderr: string;
  timedOut: boolean;
  /** сколько миллисекунд выполнялась команда */
  ms: number;
}

export interface RunOptions {
  cwd?: string;
  timeoutMs?: number;
  env?: Record<string, string | undefined>;
  /** каждая строка stdout/stderr сразу попадает сюда (журнал сборки) */
  onLine?: (line: string) => void;
}

const MAX_OUTPUT = 1_000_000;

const stripAnsi = (s: string) => s.replace(/\u001b\[[0-9;?]*[A-Za-z]/g, '').replace(/\r/g, '');

export function runCommand(command: string, args: string[], options: RunOptions = {}): Promise<CommandResult> {
  return new Promise((resolve) => {
    const started = Date.now();
    let stdout = '';
    let stderr = '';
    let timedOut = false;
    let done = false;

    const child = spawn(command, args, {
      cwd: options.cwd,
      env: { ...process.env, GIT_TERMINAL_PROMPT: '0', ...options.env },
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    const timer = setTimeout(
      () => {
        timedOut = true;
        child.kill('SIGKILL');
      },
      options.timeoutMs ?? 60_000,
    );

    const onChunk = (chunk: Buffer, toStdout: boolean) => {
      const value = chunk.toString('utf8');
      if (toStdout) stdout = (stdout + value).slice(-MAX_OUTPUT);
      else stderr = (stderr + value).slice(-MAX_OUTPUT);
      if (!options.onLine) return;
      for (const raw of value.split('\n')) {
        const line = stripAnsi(raw).trimEnd();
        if (line.trim()) options.onLine(line);
      }
    };

    child.stdout?.on('data', (chunk: Buffer) => onChunk(chunk, true));
    child.stderr?.on('data', (chunk: Buffer) => onChunk(chunk, false));

    const finish = (code: number, error?: Error) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      if (error) stderr = (stderr + `\n${error.message}`).slice(-MAX_OUTPUT);
      resolve({ code, stdout, stderr, timedOut, ms: Date.now() - started });
    };

    child.on('error', (error) => finish(127, error));
    child.on('close', (code) => finish(code ?? 1));
  });
}

/** Последние строки вывода — то, что стоит показать человеку вместо всего журнала. */
export function tail(result: CommandResult, lines = 12): string {
  const text = `${result.stdout}\n${result.stderr}`.trim();
  if (!text) return `команда завершилась с кодом ${result.code}`;
  const rows = text.split('\n').filter(Boolean);
  return rows.slice(-lines).join('\n');
}

export function commandError(result: CommandResult, what: string): Error {
  if (result.timedOut) return new Error(`${what}: превышено время ожидания`);
  return new Error(`${what} (код ${result.code}):\n${tail(result)}`);
}
