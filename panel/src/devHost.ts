import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import { createServer, type IncomingMessage } from 'node:http';
import { createConnection, createServer as createTcpServer } from 'node:net';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { config } from './config.ts';
import type { DevStatus } from './devClient.ts';
import { commandError, runCommand } from './exec.ts';

type Log = (line: string) => void;
const { runtimeDir, socketPath, apiPort, webHost, webPort, docsPort, dataDir } = config.dev;
const snapshots = path.join(runtimeDir, 'source');
const selection = path.join(runtimeDir, 'selected');
const viteConfig = new URL('../dev-vite.config.mjs', import.meta.url);
const shaPattern = /^[a-f0-9]{40}$/;
const portMap = [[apiPort, '127.0.0.1'], [docsPort, '127.0.0.1'], [webPort, webHost]] as const;

let child: ChildProcess | undefined;
let startedAt: number | null = null;
let busy = false;
let logs = '';
function selected() {
  if (!fs.existsSync(selection)) return null;
  const sha = fs.readFileSync(selection, 'utf8').trim();
  return shaPattern.test(sha) ? sha : null;
}
const status = (): DevStatus => ({ sha: selected(), running: startedAt !== null && !!child && child.exitCode === null && child.signalCode === null, startedAt });

async function prepare(sha: string, log: Log) {
  const checkout = path.join(snapshots, sha);
  const installed = path.join(checkout, '.npm-ready');
  // A snapshot includes its own workspace links. npm shares only its download cache.
  const currentRuntime = [process.version, process.platform, process.arch].join(' ');
  if (fs.existsSync(installed) && fs.readFileSync(installed, 'utf8') === currentRuntime &&
      fs.existsSync(path.join(checkout, 'node_modules/.bin/concurrently'))) return checkout;

  const stage = fs.mkdtempSync(path.join(snapshots, '.checkout-'));
  const archive = path.join(stage, 'source.tar');
  const source = path.join(stage, 'app');
  fs.mkdirSync(source);
  try {
    log(`Распаковываю точный коммит ${sha.slice(0, 7)}…`);
    const packed = await runCommand('git', ['-C', config.sourceDir, 'archive', '--format=tar', `--output=${archive}`, sha], { timeoutMs: 180_000 });
    if (packed.code) throw commandError(packed, 'git archive');
    const extracted = await runCommand('tar', ['-xf', archive, '-C', source], { timeoutMs: 180_000 });
    if (extracted.code) throw commandError(extracted, 'tar');
    log('Устанавливаю зависимости npm ci…');
    const npm = await runCommand('npm', ['ci', '--include=dev'], { cwd: source, timeoutMs: 15 * 60_000, onLine: log });
    if (npm.code) throw commandError(npm, 'npm ci');
    fs.writeFileSync(path.join(source, '.npm-ready'), currentRuntime);
    fs.rmSync(checkout, { recursive: true, force: true });
    fs.renameSync(source, checkout);
    return checkout;
  } finally {
    fs.rmSync(stage, { recursive: true, force: true });
  }
}

async function stop() {
  if (!child?.pid) return;
  const processGroup = -child.pid;
  const exited = new Promise<void>(resolve => child!.once('close', () => resolve()));
  const signal = (kind: NodeJS.Signals) => {
    try { process.kill(processGroup, kind); } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ESRCH') throw error;
    }
  };
  signal('SIGTERM');
  const timeout = setTimeout(() => signal('SIGKILL'), 5000);
  try { await exited; } finally { clearTimeout(timeout); }
}

async function freePort(port: number, host: string) {
  await new Promise<void>((resolve, reject) => {
    const listener = createTcpServer();
    listener.once('error', reject);
    listener.listen(port, host, () => listener.close(error => error ? reject(error) : resolve()));
  });
}

async function start(sha: string, log: Log) {
  const checkout = await prepare(sha, log);
  await stop();
  for (const [port, host] of portMap) await freePort(port, host);

  checkDataDir();
  fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  const localConfig = path.join(checkout, '.timba-dev-vite.config.mjs');
  fs.copyFileSync(viteConfig, localConfig);
  logs = '';
  log(`Запускаю npm dev на ${sha.slice(0, 7)}…`);
  const proc = spawn(path.join(checkout, 'node_modules/.bin/concurrently'), [
    '--kill-others', '--names', 'server,client,docs',
    'npm run dev -w server',
    `npm exec -w client -- vite --port ${webPort} --strictPort --config ../.timba-dev-vite.config.mjs`,
    `npm run dev -w docs -- --host 127.0.0.1 --port ${docsPort} --strictPort`,
  ], {
    cwd: checkout, detached: true, stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      ...process.env,
      NODE_ENV: 'development', HOST: '127.0.0.1', PORT: String(apiPort), DATA_DIR: dataDir,
      PUBLIC_DIR: path.join(checkout, 'client', 'dist'), PUBLIC_URL: config.dev.url,
      TEST_DATA: '1', MESSAGE_KEY: '', TURN_SECRET_FILE: '', TURN_SECRET: '',
      API_URL: `http://127.0.0.1:${apiPort}`, VITE_API_URL: '',
      TIMBA_DEV_WEB_HOST: webHost, TIMBA_DEV_DOCS_PORT: String(docsPort),
      __VITE_ADDITIONAL_SERVER_ALLOWED_HOSTS: new URL(config.dev.url).hostname,
    },
  });
  child = proc;
  // Status only reports the selected SHA after the new process starts.
  const write = (chunk: Buffer) => {
    logs = (logs + chunk.toString()).slice(-80_000);
    if (initialSha) process.stdout.write(chunk);
  };
  proc.stdout?.on('data', write);
  proc.stderr?.on('data', write);
  proc.on('error', error => write(Buffer.from(error.message + '\n')));
  proc.once('close', () => { child = undefined; startedAt = null; });
  const deadline = Date.now() + 90_000;
  const web = `http://${webHost}:${webPort}`;
  while (child === proc && Date.now() < deadline) {
    const results = await Promise.allSettled([
      fetch(web + '/api/health', { signal: AbortSignal.timeout(2000) }).then(async result => {
        await result.body?.cancel();
        if (result.status !== 404) return result.ok;
        const legacy = await fetch(web + '/api/app/status', { signal: AbortSignal.timeout(2000) });
        await legacy.body?.cancel();
        return legacy.ok;
      }),
      fetch(web + '/site/', { method: 'HEAD', signal: AbortSignal.timeout(2000) })
        .then(result => result.ok || result.status === 403),
    ]);
    const ready = results.every(result => result.status === 'fulfilled' && result.value);
    if (ready && child === proc && proc.exitCode === null) {
      try {
        fs.writeFileSync(selection + '.tmp', sha + '\n', { mode: 0o600 });
        fs.renameSync(selection + '.tmp', selection);
      } catch (error) {
        await stop();
        throw error;
      }
      startedAt = Date.now();
      log('Fastify, Vite и VitePress отвечают.');
      break;
    }
    await delay(1000);
  }
  if (!status().running) {
    await stop();
    for (const line of logs.trimEnd().split('\n').slice(-40)) log(line);
    throw new Error('npm dev не прошёл проверку готовности. Смотрите журнал.');
  }
  // Keep the active snapshot and one previous snapshot.
  try {
    const now = new Date();
    fs.utimesSync(checkout, now, now);
    const older = fs.readdirSync(snapshots, { withFileTypes: true })
      .filter(entry => entry.isDirectory() && shaPattern.test(entry.name) && entry.name !== sha)
      .map(entry => path.join(snapshots, entry.name))
      .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs);
    for (const stale of older.slice(1)) fs.rmSync(stale, { recursive: true, force: true });
  } catch (error) {
    log(`Не удалось очистить старые снимки: ${(error as Error).message}`);
  }
}

function checkDataDir() {
  const existing = fs.lstatSync(dataDir, { throwIfNoEntry: false });
  if (path.dirname(dataDir) !== config.dataRoot || !path.basename(dataDir).startsWith('data-dev') ||
      (existing && !existing.isDirectory())) {
    throw new Error('Каталог данных dev должен быть отдельным каталогом data-dev* внутри PANEL_DATA_ROOT.');
  }
}

async function reset(sha: string, log: Log) {
  checkDataDir();
  await stop();
  const backup = fs.mkdtempSync(path.join(config.dataRoot, '.dev-reset-'));
  const previous = path.join(backup, 'data');
  if (fs.existsSync(dataDir)) fs.renameSync(dataDir, previous);
  try {
    await start(sha, log);
  } catch (error) {
    await stop();
    fs.rmSync(dataDir, { recursive: true, force: true });
    if (fs.existsSync(previous)) fs.renameSync(previous, dataDir);
    throw error;
  } finally {
    if (!fs.existsSync(previous) || child) fs.rmSync(backup, { recursive: true, force: true });
  }
}

async function body(req: IncomingMessage): Promise<{ sha?: string; lines?: number }> {
  let input = '';
  for await (const chunk of req) {
    input += chunk;
    if (input.length > 1024) throw new Error('Слишком большой запрос dev');
  }
  return JSON.parse(input || '{}');
}

const server = createServer(async (req, res) => {
  res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
  const write = (event: object) => { if (!res.destroyed) res.write(JSON.stringify(event) + '\n'); };
  const log = (line: string) => write({ line });
  let locked = false;
  try {
    if (req.method !== 'POST') throw new Error('Ожидается POST');
    const input = await body(req);
    const route = req.url;
    if (route === '/logs') write({ result: { status: status(), logs: logs.split('\n').slice(-(input.lines || 250)).join('\n') } });
    else if (route === '/status') write({ result: { status: status() } });
    else {
      if (busy) throw new Error('Уже выполняется операция dev');
      busy = locked = true;
      const sha = route === '/build' ? input.sha : selected();
      if (route === '/stop') await stop();
      else if (!sha || !shaPattern.test(sha)) throw new Error('Сначала выберите коммит для npm dev');
      else if (route === '/reset') await reset(sha, log);
      else if (route === '/build' || route === '/restart' || route === '/start') {
        if (route !== '/start' || !status().running) await start(sha, log);
      } else throw new Error('Неизвестная операция dev');
      write({ result: { status: status() } });
    }
  } catch (error) {
    write({ error: (error as Error).message });
  } finally {
    if (locked) busy = false;
    res.end();
  }
});

const initialSha = process.argv[2];
if (initialSha && !shaPattern.test(initialSha)) throw new Error('Укажите полный SHA коммита для npm dev');
checkDataDir();
fs.mkdirSync(snapshots, { recursive: true, mode: 0o750 });
if (fs.existsSync(socketPath)) {
  const active = await new Promise<boolean>((resolve, reject) => {
    const socket = createConnection(socketPath);
    socket.once('connect', () => { socket.destroy(); resolve(true); });
    socket.once('error', (error: NodeJS.ErrnoException) => error.code === 'ECONNREFUSED' ? resolve(false) : reject(error));
  });
  if (active || !fs.lstatSync(socketPath).isSocket()) throw new Error('Путь управляющего сокета dev уже занят');
  fs.unlinkSync(socketPath);
}
process.umask(0o007);
server.listen(socketPath, () => {
  fs.chmodSync(socketPath, 0o660);
  console.log(`npm dev controller: ${socketPath}`);
  if (initialSha) {
    busy = true;
    void start(initialSha, console.log).catch(error => {
      console.error(error);
      process.exitCode = 1;
      server.close();
    }).finally(() => { busy = false; });
  }
});
let shuttingDown = false;
for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.on(signal, () => {
    if (shuttingDown) return;
    shuttingDown = true;
    server.close();
    void stop().finally(() => process.exit());
  });
}
