import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import { createServer } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { test } from 'node:test';

async function freePort() {
  const server = createServer();
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  await new Promise<void>(resolve => server.close(() => resolve()));
  return address.port;
}

test('panel controls the host npm process and switches snapshots without Docker', { timeout: 30_000 }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'timba-panel-dev-'));
  const repo = path.join(dir, 'repo');
  const data = path.join(dir, 'data-dev-npm');
  const installs = path.join(dir, 'installs');
  fs.mkdirSync(repo);
  const git = (...args: string[]) => execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8' }).trim();
  function commit(value: string) {
    fs.writeFileSync(path.join(repo, 'marker'), value);
    git('add', '.');
    git('-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '-qm', 'Fixture');
    return git('rev-parse', 'HEAD');
  }
  git('init', '-q');
  const first = commit('first');
  const second = commit('second');
  fs.writeFileSync(path.join(repo, 'marker'), 'uncommitted');

  const npm = `#!${process.execPath}
const fs = require('node:fs');
const assert = require('node:assert/strict');
assert.deepEqual(process.argv.slice(2), ['ci', '--include=dev']);
fs.appendFileSync(${JSON.stringify(installs)}, 'npm ci\\n');
fs.mkdirSync('node_modules/.bin', {recursive:true});
fs.copyFileSync(${JSON.stringify(path.join(dir, 'runner'))}, 'node_modules/.bin/concurrently');
fs.chmodSync('node_modules/.bin/concurrently', 0o755);
`;
  const runner = `#!${process.execPath}
const fs = require('node:fs');
const assert = require('node:assert/strict');
assert.equal(process.env.TEST_DATA, '1');
assert.equal(process.env.DATA_DIR, ${JSON.stringify(data)});
assert.equal(process.env.MESSAGE_KEY, '');
assert.equal(process.env.TURN_SECRET_FILE, '');
const command = process.argv.find(value => value.includes('vite --port'));
const port = Number(/--port (\\d+)/.exec(command)[1]);
const marker = fs.readFileSync('marker', 'utf8');
console.log('running ' + marker);
require('node:http').createServer((_req, res) => res.end(JSON.stringify({version: marker})))
  .listen(port, process.env.TIMBA_DEV_WEB_HOST);
`;
  fs.writeFileSync(path.join(dir, 'npm'), npm, { mode: 0o755 });
  fs.writeFileSync(path.join(dir, 'runner'), runner, { mode: 0o755 });
  // Any Docker usage is an error even on hosts that happen to have it installed.
  fs.writeFileSync(path.join(dir, 'docker'), '#!/bin/sh\nexit 99\n', { mode: 0o755 });
  const [web, api, docs] = await Promise.all([freePort(), freePort(), freePort()]);
  const vars = {
    PATH: dir + path.delimiter + process.env.PATH,
    PANEL_SOURCE_DIR: repo,
    PANEL_DATA_ROOT: dir,
    PANEL_DEV_INTERNAL: `http://127.0.0.1:${web}`,
    PANEL_DEV_WEB_PORT: String(web),
    PANEL_DEV_API_PORT: String(api),
    PANEL_DEV_DOCS_PORT: String(docs),
  };
  const previous = Object.fromEntries(Object.keys(vars).map(key => [key, process.env[key]]));
  Object.assign(process.env, vars);
  const controller = spawn(process.execPath, [path.resolve('panel/src/devHost.ts')], { env: process.env, stdio: ['ignore', 'ignore', 'pipe'] });
  const exited = new Promise<void>(resolve => controller.once('exit', () => resolve()));
  let error = '';
  controller.stderr.on('data', chunk => { error += chunk; });
  try {
    for (let i = 0; !fs.existsSync(path.join(dir, 'dev-runtime/control.sock')); i++) {
      assert.ok(i < 100 && controller.exitCode === null, error);
      await delay(25);
    }
    const ops = await import('../src/ops.ts');
    const job: string[] = [];
    const log = (line: string) => job.push(line);
    assert.equal((await ops.prepareDev(first.slice(0, 7), log)).sha, first);
    assert.ok(job.some(line => line.includes('npm ci')));
    assert.equal((await ops.containerStatus('dev')).health?.version, 'first');
    assert.match(await ops.containerLogs('dev'), /running first/);
    assert.equal((await ops.prepareDev(second, log)).sha, second);
    assert.equal((await ops.containerStatus('dev')).sha, second);
    assert.equal((await ops.containerStatus('dev')).health?.version, 'second');
    await ops.restartContainer('dev', log);
    assert.equal(fs.readFileSync(installs, 'utf8'), 'npm ci\nnpm ci\n');
    fs.writeFileSync(path.join(data, 'sentinel'), 'dev data');
    await ops.resetDevData(log);
    assert.equal(fs.existsSync(path.join(data, 'sentinel')), false);
    assert.equal((await ops.containerStatus('dev')).sha, second);
    await ops.stopContainer('dev', log);
    assert.equal((await ops.containerStatus('dev')).running, false);
    await ops.startContainer('dev', log);
    assert.equal((await ops.containerStatus('dev')).health?.version, 'second');
    assert.equal(fs.readFileSync(path.join(repo, 'marker'), 'utf8'), 'uncommitted');
  } finally {
    controller.kill('SIGTERM');
    await exited;
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
