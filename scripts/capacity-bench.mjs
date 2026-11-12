// Isolated real HTTP + Socket.IO + on-disk SQLite workload. Never targets an existing server.
// node --import tsx scripts/capacity-bench.mjs
import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { monitorEventLoopDelay, performance } from 'node:perf_hooks';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

if (process.argv.includes('--worker')) {
  // Reject direct invocation before importing config: even config may create runtime files.
  const workerDir = process.env.BENCH_WORKER_DIR;
  const workerToken = process.env.BENCH_WORKER_TOKEN;
  assert.ok(process.send && process.connected && workerDir && workerToken,
    'Internal benchmark worker requires its parent IPC channel and isolated directory');
  assert.ok(path.isAbsolute(workerDir) && process.env.DATA_DIR === workerDir
    && /^timba-capacity-[A-Za-z0-9]+$/.test(path.basename(workerDir))
    && fs.realpathSync(path.dirname(workerDir)) === fs.realpathSync(os.tmpdir())
    && fs.lstatSync(workerDir).isDirectory() && !fs.lstatSync(workerDir).isSymbolicLink(),
  'Benchmark worker directory must be a fresh directory under the system temp directory');
  const marker = path.join(workerDir, '.benchmark-worker');
  assert.ok(/^[0-9a-f]{64}$/.test(workerToken) && fs.readFileSync(marker, 'utf8') === workerToken
    && fs.readdirSync(workerDir).length === 1, 'Invalid or reused benchmark worker directory');
  fs.unlinkSync(marker);
  // The parent supplies a verified empty directory before config (and .env) are imported.
  const { config } = await import('../server/src/config.ts');
  const { buildApp } = await import('../server/src/app.ts');
  const { attachSocket } = await import('../server/src/socket.ts');
  const database = await import('../server/src/db.ts');
  config.dataDir = workerDir;
  config.publicDir = path.join(workerDir, 'public');
  config.testData = false;
  config.smtpPass = config.gigachatKey = config.transcribeKey = config.polzaKey = config.aiKey = '';
  const app = await buildApp({ dbFile: path.join(config.dataDir, 'benchmark.db') });
  const io = attachSocket(app.server);
  await app.listen({ port: 0, host: '127.0.0.1' });
  const lag = monitorEventLoopDelay({ resolution: 10 });
  lag.enable();
  let cpu = process.cpuUsage(), since = performance.now(), peakRss = process.memoryUsage().rss;
  const sampler = setInterval(() => { peakRss = Math.max(peakRss, process.memoryUsage().rss); }, 100);
  process.on('message', async message => {
    if (message === 'reset') {
      cpu = process.cpuUsage(); since = performance.now(); peakRss = process.memoryUsage().rss; lag.reset();
      process.send({ type: 'reset' });
    } else if (message === 'stats') {
      const used = process.cpuUsage(cpu), elapsed = performance.now() - since;
      process.send({ type: 'stats', data: {
        cpuPercentOfOneCore: +((used.user + used.system) / (elapsed * 10)).toFixed(1),
        rssMiB: +(process.memoryUsage().rss / 1048576).toFixed(1),
        peakRssMiB: +(Math.max(peakRss, process.memoryUsage().rss) / 1048576).toFixed(1),
        eventLoopP95Ms: +(lag.percentile(95) / 1e6).toFixed(1),
        eventLoopMaxMs: +(lag.max / 1e6).toFixed(1),
      } });
    } else if (message === 'stop') {
      clearInterval(sampler); lag.disable();
      await new Promise(resolve => io.close(resolve));
      await app.close(); database.db.close(); process.disconnect();
    }
  });
  process.send({ type: 'ready', base: `http://127.0.0.1:${app.server.address().port}` });
} else {
  const integer = (name, fallback, min, max) => {
    const value = Number(process.env[name] ?? fallback);
    assert.ok(Number.isInteger(value) && value >= min && value <= max, `${name}: integer ${min}..${max}`);
    return value;
  };
  const users = integer('BENCH_USERS', 25, 2, 200);
  const seconds = integer('BENCH_SECONDS', 15, 1, 120);
  const intervalMs = integer('BENCH_INTERVAL_MS', 1000, 100, 60000);
  const p95BudgetMs = integer('BENCH_P95_MS', 500, 1, 60000);
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'timba-capacity-'));
  const workerToken = crypto.randomBytes(32).toString('hex');
  fs.writeFileSync(path.join(temp, '.benchmark-worker'), workerToken, { mode: 0o600, flag: 'wx' });
  const sockets = [];
  let child;
  const waitFor = type => new Promise((resolve, reject) => {
    const timer = setTimeout(() => finish(new Error(`Worker timeout: ${type}`)), 120000);
    const onMessage = message => { if (message.type === type) finish(null, message); };
    const onExit = code => finish(new Error(`Worker exited before ${type}: ${code}`));
    const finish = (error, value) => {
      clearTimeout(timer); child.off('message', onMessage); child.off('exit', onExit);
      if (error) reject(error); else resolve(value);
    };
    child.on('message', onMessage); child.once('exit', onExit);
  });
  try {
    child = fork(fileURLToPath(import.meta.url), ['--worker'], {
      cwd: path.resolve(fileURLToPath(new URL('..', import.meta.url))),
      env: { ...process.env, DATA_DIR: temp, PUBLIC_DIR: path.join(temp, 'public'),
        BENCH_WORKER_DIR: temp, BENCH_WORKER_TOKEN: workerToken,
        MESSAGE_KEY: crypto.randomBytes(32).toString('hex'), ADMIN_PASSWORD: crypto.randomBytes(24).toString('hex'),
        TEST_DATA: '0', TURN_SECRET: 'benchmark-local-only', TURN_SECRET_FILE: '',
        SMTP_PASS: '', GC_API: '', GIGACHAT_KEY: '', TRANSCRIBE_API_KEY: '', POLZA_API_KEY: '', POLZA_KEY: '', GROQ_API_KEY: '', AI_API_KEY: '' },
      stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
    });
    const { base } = await waitFor('ready');
    const { io } = await import('socket.io-client');
    const request = async (cookie, method, url, body, ip) => {
      const response = await fetch(base + url, { method, signal: AbortSignal.timeout(15000),
        headers: { cookie, 'content-type': 'application/json', ...(ip ? { 'x-forwarded-for': ip } : {}) },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
      const json = await response.json();
      return { response, json };
    };
    const clients = [];
    const setupStart = performance.now();
    for (let i = 0; i < users; i++) {
      // Distinct simulated IPs preserve the real per-IP registration limiter.
      const { response, json } = await request('', 'POST', '/api/auth/register', {
        username: `bench_${i}`, firstName: `Bench ${i}`, password: 'benchmark-password-123',
      }, `10.240.0.${i + 1}`);
      assert.equal(response.status, 200, JSON.stringify(json));
      clients.push({ id: json.id, cookie: response.headers.getSetCookie().map(c => c.split(';')[0]).join('; ') });
    }
    const group = await request(clients[0].cookie, 'POST', '/api/chats/group', {
      title: 'Isolated capacity benchmark', memberIds: clients.slice(1).map(c => c.id),
    });
    assert.equal(group.response.status, 200, JSON.stringify(group.json));
    const chatId = group.json.id;
    let deliveries = 0, disconnects = 0;
    const deliveryMs = [];
    for (const client of clients) {
      const socket = io(base, { transports: ['websocket'], reconnection: false, extraHeaders: { Cookie: client.cookie } });
      sockets.push(socket);
      await new Promise((resolve, reject) => {
        socket.once('connect', resolve); socket.once('connect_error', reject);
      });
      socket.emit('client:active', { active: true });
      socket.on('disconnect', () => { disconnects++; });
      socket.on('message:new', message => {
        const marker = /^benchmark:(\d+):/.exec(message.text ?? '');
        if (marker) { deliveries++; deliveryMs.push(Date.now() - Number(marker[1])); }
      });
    }
    // Small history warm-up (excluded from statistics).
    for (let i = 0; i < 10; i++) {
      const result = await request(clients[0].cookie, 'POST', `/api/chats/${chatId}/messages`, { text: `History ${i}` });
      assert.equal(result.response.status, 200);
    }
    const setupSeconds = +((performance.now() - setupStart) / 1000).toFixed(2);
    const reset = waitFor('reset'); child.send('reset'); await reset;
    const latencies = [], failures = {}, counts = { reads: 0, messages: 0 };
    let missedStarts = 0;
    const started = performance.now(), until = started + seconds * 1000;
    await Promise.all(clients.map(async (client, index) => {
      let iteration = 0, next = started + index * intervalMs / users;
      while (next < until) {
        await delay(Math.max(0, next - performance.now()));
        if (performance.now() > until) { missedStarts++; break; }
        const write = iteration % 5 === 0;
        const begin = performance.now();
        try {
          const result = await request(client.cookie, write ? 'POST' : 'GET',
            write ? `/api/chats/${chatId}/messages` : iteration % 2 ? '/api/chats' : `/api/chats/${chatId}/messages?limit=30`,
            write ? { text: `benchmark:${Date.now()}:${index}:${iteration} — тест доставки` } : undefined);
          latencies.push(performance.now() - begin);
          if (result.response.ok) counts[write ? 'messages' : 'reads']++;
          else failures[result.response.status] = (failures[result.response.status] ?? 0) + 1;
        } catch (error) { failures[error.name] = (failures[error.name] ?? 0) + 1; }
        iteration++; next += intervalMs;
        // Never build an unbounded catch-up queue if the server becomes saturated.
        if (next < performance.now()) { missedStarts++; next = performance.now() + intervalMs; }
      }
    }));
    // Include the final pacing interval rather than inflating throughput in short runs.
    await delay(Math.max(0, until - performance.now()));
    const elapsed = (performance.now() - started) / 1000;
    const stats = waitFor('stats'); child.send('stats'); const server = (await stats).data;
    await delay(300); // allow already emitted Socket.IO packets to arrive before comparing counts
    const distribution = values => {
      const sorted = values.toSorted((a, b) => a - b);
      const at = p => sorted.length ? +sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * p) - 1)].toFixed(1) : null;
      return { p50: at(.5), p95: at(.95), p99: at(.99) };
    };
    const readQuota = name => { try { return fs.readFileSync(`/sys/fs/cgroup/${name}`, 'utf8').trim(); } catch { return 'unavailable'; } };
    const httpLatencyMs = distribution(latencies);
    const withinBudget = !Object.keys(failures).length && !disconnects && !missedStarts
      && deliveries === counts.messages * users && httpLatencyMs.p95 !== null && httpLatencyMs.p95 <= p95BudgetMs;
    console.log(JSON.stringify({
      environment: { node: process.version, cpu: os.cpus()[0]?.model, availableParallelism: os.availableParallelism(),
        totalMemoryMiB: Math.round(os.totalmem() / 1048576), cgroupCpuMax: readQuota('cpu.max'), cgroupMemoryMax: readQuota('memory.max') },
      workload: { users, seconds, intervalMs, writeEvery: 5, groupMembers: users, setupSeconds, p95BudgetMs,
        storage: 'temporary on-disk SQLite WAL', transport: 'real loopback HTTP + WebSocket', tls: false },
      result: { withinBudget, elapsedSeconds: +elapsed.toFixed(2), ...counts, failures, missedStarts,
        requestsPerSecond: +((counts.reads + counts.messages) / elapsed).toFixed(1),
        httpLatencyMs, socketDeliveryMs: distribution(deliveryMs),
        deliveries, expectedDeliveries: counts.messages * users, disconnects, server },
      limitations: ['Fresh small DB; no uploads, calls/TURN, full-text search, AI or browser rendering.',
        'Registration/setup time excluded. Server and load generator share the host CPU.',
        'One group fans each message out to every user. This is not a maximum-users measurement.'],
    }, null, 2));
    if (!withinBudget) process.exitCode = 1;
  } finally {
    for (const socket of sockets) socket.disconnect();
    if (child && child.exitCode === null && child.connected) {
      const exited = new Promise(resolve => child.once('exit', code => {
        if (code !== 0) process.exitCode = 1;
        resolve();
      }));
      child.send('stop');
      const kill = setTimeout(() => child.kill('SIGKILL'), 5000);
      await exited; clearTimeout(kill);
    }
    fs.rmSync(temp, { recursive: true, force: true });
  }
}
