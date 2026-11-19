import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { createServer } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

test('npm test switches exact snapshots and installs dependencies only when they change', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'timba-panel-dev-'));
  const fixture = path.join(dir, 'docker.json');
  const repo = path.join(dir, 'repo');
  fs.mkdirSync(repo);
  const git = (...args: string[]) => execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8' }).trim();
  const commit = () => {
    git('add', '.');
    git('-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '-qm', 'Fixture');
    return git('rev-parse', 'HEAD');
  };
  fs.writeFileSync(fixture, JSON.stringify({ builds: 0, current: null }));
  fs.writeFileSync(path.join(dir, 'docker'), `#!${process.execPath}
const fs = require('node:fs');
const path = require('node:path');
const file = ${JSON.stringify(fixture)};
const status = JSON.parse(fs.readFileSync(file));
const args = process.argv.slice(2);
if (args[0] === 'inspect') {
  if (!status.current) { console.error('No such container'); process.exit(1); }
  console.log(JSON.stringify([{ Config: { Image: 'timbagram-dev-npm:latest', Labels: { 'timbagram.dev-sha': status.current } }, State: { Running: status.running } }]));
} else if (args[0] === 'image' && args[1] === 'inspect') {
  if (!status.deps) process.exit(1);
  console.log(status.deps);
} else if (args[0] === 'build') {
  status.builds++;
  status.deps = args[args.indexOf('--label') + 1].split('=')[1];
} else if (args[0] === 'compose' && args.at(-1) === 'timbagram-dev') {
  status.composeFiles = args.flatMap((arg, i) => arg === '-f' ? [args[i + 1]] : []);
  status.override = fs.readFileSync(status.composeFiles[1], 'utf8');
  status.current = process.env.PANEL_DEV_SHA;
  status.checkout = process.env.PANEL_DEV_CHECKOUT;
  status.source = fs.readFileSync(path.join(status.checkout, 'marker'), 'utf8');
  status.running = true;
} else { process.exit(99); }
fs.writeFileSync(file, JSON.stringify(status));
`, { mode: 0o755 });
  git('init', '-q');
  for (const file of ['package.json', 'package-lock.json', 'shared/package.json', 'server/package.json',
    'client/package.json', 'docs/package.json', 'panel/package.json']) {
    fs.mkdirSync(path.dirname(path.join(repo, file)), { recursive: true });
    fs.writeFileSync(path.join(repo, file), '{}');
  }
  const marker = path.join(repo, 'marker');
  fs.writeFileSync(marker, 'first');
  const first = commit();
  fs.writeFileSync(marker, 'second');
  const second = commit();
  fs.writeFileSync(path.join(repo, 'package-lock.json'), '{"lockfileVersion":3}');
  const third = commit();
  fs.writeFileSync(marker, 'uncommitted');

  const app = createServer((_req, res) => res.end('{"version":"fixture"}'));
  await new Promise<void>(resolve => app.listen(0, '127.0.0.1', resolve));
  const address = app.address();
  assert.ok(address && typeof address !== 'string');
  const overrides = {
    PATH: `${dir}${path.delimiter}${process.env.PATH}`,
    PANEL_SOURCE_DIR: repo,
    PANEL_DATA_ROOT: path.join(dir, 'data'),
    PANEL_DATA_DIR: path.join(dir, 'state'),
    PANEL_DEV_INTERNAL: `http://127.0.0.1:${address.port}`,
  };
  const previous = Object.fromEntries(Object.keys(overrides).map(key => [key, process.env[key]]));
  Object.assign(process.env, overrides);
  try {
    const ops = await import('../src/ops.ts');
    const read = () => JSON.parse(fs.readFileSync(fixture, 'utf8'));
    assert.equal((await ops.prepareDev(first.slice(0, 7), () => {})).sha, first);
    assert.equal(read().builds, 1);
    assert.equal(read().source, 'first');
    assert.equal(read().composeFiles[0], path.join(repo, 'docker-compose.yml'));
    assert.equal(path.basename(read().composeFiles[1]), 'compose.dev.yml');
    assert.match(read().override, /image: timbagram-dev-npm:latest/);
    assert.equal((await ops.prepareDev(second, () => {})).sha, second);
    assert.equal(read().builds, 1);
    assert.equal(read().source, 'second');
    assert.equal((await ops.containerStatus('dev')).sha, second);
    assert.equal((await ops.prepareDev(third, () => {})).sha, third);
    assert.equal(read().builds, 2);
    assert.equal(read().source, 'second');
    assert.equal(fs.readFileSync(marker, 'utf8'), 'uncommitted');
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    await new Promise<void>(resolve => app.close(() => resolve()));
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
