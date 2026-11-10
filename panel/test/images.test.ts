import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { cleanupImages } from '../src/ops.ts';

// Run the real command adapter against a fake CLI. Never connect to Docker.
test('image cleanup preserves containers, aliases, rollback and two unique reserve images', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'timba-image-test-'));
  const oldPath = process.env.PATH;
  const oldFixture = process.env.PANEL_IMAGE_FIXTURE;
  const fixture = path.join(dir, 'fixture.json');
  const calls = path.join(dir, 'calls.jsonl');
  fs.writeFileSync(path.join(dir, 'docker'), `#!${process.execPath}
const fs=require('node:fs');
const a=process.argv.slice(2), f=JSON.parse(fs.readFileSync(process.env.PANEL_IMAGE_FIXTURE));
fs.appendFileSync(${JSON.stringify(calls)},JSON.stringify(a)+'\\n');
if(a[0]==='ps') { if(f.inspectFailure) process.exit(1); console.log('stopped-container'); }
else if(a[0]==='inspect') console.log('sha256:3');
else if(a[1]==='ls' && a.includes('reference=timbagram-dev:latest')) console.log('sha256:4');
else if(a[1]==='ls') console.log(f.images.map(x=>JSON.stringify(x)).join('\\n'));
else if(a[1]==='rm') { if(f.removeFailure) process.exit(1); console.log('Untagged: '+a[2]); }
else process.exit(99);
`, { mode: 0o755 });
  const image = (id: number, tag: string) => ({ ID: `sha256:${id}`, Repository: 'timbagram', Tag: tag });
  const images = [image(5,'sha-5555555'), image(5,'sha-55555555'), image(6,'sha-6666666'), image(7,'sha-7777777'), image(8,'sha-8888888'), image(1,'sha-1111111'), image(1,'latest'), image(2,'sha-2222222'), image(2,'prev'), image(3,'sha-3333333'), image(4,'sha-4444444'), image(9,'sha-9999999'), image(10,'custom')];
  process.env.PATH = `${dir}${path.delimiter}${oldPath}`;
  process.env.PANEL_IMAGE_FIXTURE = fixture;
  try {
    fs.writeFileSync(fixture, JSON.stringify({ images }));
    const lines: string[] = [];
    await cleanupImages(line => lines.push(line), 2, '9999999');
    const commands = () => fs.readFileSync(calls, 'utf8').trim().split('\n').map(line => JSON.parse(line) as string[]);
    assert.deepEqual(commands().filter(a => a[1] === 'rm'), [['image','rm','timbagram:sha-7777777'],['image','rm','timbagram:sha-8888888']]);
    assert.ok(lines.some(line => line.includes('Удалено старых тегов: 2')));
    fs.writeFileSync(calls, '');
    fs.writeFileSync(fixture, JSON.stringify({ images, inspectFailure: true }));
    await assert.rejects(cleanupImages(() => {}), /Список контейнеров/);
    assert.ok(!commands().some(a => a[1] === 'rm'), 'failure to inventory containers aborts before deletion');
    fs.writeFileSync(fixture, JSON.stringify({ images, removeFailure: true }));
    await assert.rejects(cleanupImages(() => {}), /Не удалось удалить образов/);
    // Real panel HTTP/auth and queue guards, still using only the fake Docker CLI.
    fs.writeFileSync(fixture, JSON.stringify({ images }));
    const socket = createServer();
    await new Promise<void>(resolve => socket.listen(0, '127.0.0.1', resolve));
    const address = socket.address();
    assert.ok(address && typeof address !== 'string');
    const port = address.port;
    await new Promise<void>(resolve => socket.close(() => resolve()));
    const panel = spawn(process.execPath, [path.resolve('panel/src/server.ts')], {
      env: { ...process.env, PANEL_PORT: String(port), PANEL_HOST: '127.0.0.1', PANEL_CODE: 'test-cleanup', PANEL_DATA_DIR: path.join(dir, 'state'), PANEL_SOURCE_DIR: dir, PANEL_GITHUB_TOKEN: '', PANEL_CI_TOKEN: '' },
      stdio: 'ignore',
    });
    try {
      const base = `http://127.0.0.1:${port}`;
      for (let i = 0; i < 100; i++) {
        try { if ((await fetch(`${base}/api/health`)).ok) break; } catch {}
        await new Promise(resolve => setTimeout(resolve, 20));
      }
      const login = await fetch(`${base}/api/login`, { method: 'POST', body: JSON.stringify({ code: 'test-cleanup' }) });
      assert.equal(login.status, 200);
      const cookie = login.headers.get('set-cookie')!.split(';')[0];
      const action = (name: string, headers: Record<string, string>) => fetch(`${base}/api/action`, { method: 'POST', headers, body: JSON.stringify({ action: name, sha: '7777777' }) });
      assert.equal((await action('images.cleanup', { 'x-panel-action': '1' })).status, 401);
      assert.equal((await action('images.cleanup', { cookie })).status, 403);
      const headers = { cookie, 'x-panel-action': '1' };
      assert.equal((await action('images.cleanup', headers)).status, 202);
      assert.equal((await action('images.cleanup', headers)).status, 409);
      assert.equal((await action('prod.start', headers)).status, 409);
      assert.equal((await action('dev.build', headers)).status, 409);
      assert.equal((await action('deploy.start', headers)).status, 409);
    } finally {
      panel.kill('SIGTERM');
      await new Promise(resolve => panel.once('exit', resolve));
    }
  } finally {
    process.env.PATH = oldPath;
    if (oldFixture === undefined) delete process.env.PANEL_IMAGE_FIXTURE; else process.env.PANEL_IMAGE_FIXTURE = oldFixture;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
