import { request } from 'node:http';
import { config } from './config.ts';

export interface DevStatus {
  sha: string | null;
  running: boolean;
  startedAt: number | null;
}

export type DevAction = 'status' | 'build' | 'start' | 'stop' | 'restart' | 'reset' | 'logs';

export function devRequest(action: DevAction, input: { sha?: string; lines?: number } = {},
  log?: (line: string) => void): Promise<{ status: DevStatus; logs?: string }> {
  return new Promise((resolve, reject) => {
    const req = request({ socketPath: config.dev.socketPath, path: '/' + action, method: 'POST' }, res => {
      // Event stream: log entries are forwarded while npm is installing.
      res.setEncoding('utf8');
      let buffer = '';
      let answer: { status: DevStatus; logs?: string } | undefined;
      res.on('data', chunk => {
        buffer += chunk;
        for (let end = buffer.indexOf('\n'); end !== -1; end = buffer.indexOf('\n')) {
          const row = buffer.slice(0, end);
          buffer = buffer.slice(end + 1);
          try {
            const event = JSON.parse(row) as { line?: string; error?: string; result?: typeof answer };
            if (event.line) log?.(event.line);
            if (event.error) reject(new Error(event.error));
            if (event.result) answer = event.result;
          } catch (error) {
            reject(error);
          }
        }
      });
      res.on('error', reject);
      res.on('end', () => answer ? resolve(answer) : reject(new Error('Dev-процесс не вернул результат')));
    });
    req.setTimeout(action === 'status' || action === 'logs' ? 5000 : 25 * 60_000, () => req.destroy(new Error('Истекло время ожидания dev-процесса')));
    req.on('error', (error: NodeJS.ErrnoException) => {
      if (['ENOENT', 'ECONNREFUSED', 'EACCES'].includes(error.code ?? '')) {
        reject(new Error(`Нет доступа к npm dev-процессу на хосте (${error.code}). Проверьте timbagram-dev.service.`));
      } else reject(error);
    });
    req.end(JSON.stringify(input));
  });
}
