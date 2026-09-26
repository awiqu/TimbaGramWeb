// Starts `npm run dev` with this node's folder on PATH (useful when node isn't on the global PATH yet).
import { spawn } from 'node:child_process';
import path from 'node:path';

const nodeDir = path.dirname(process.execPath);
const env = { ...process.env, PATH: `${nodeDir}${path.delimiter}${process.env.PATH ?? process.env.Path ?? ''}` };
delete env.Path;
// the API server must stay on its own port (3000); Vite proxies to it
delete env.PORT;
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const child = spawn(npm, ['run', 'dev'], { stdio: 'inherit', env, shell: process.platform === 'win32' });
child.on('exit', (code) => process.exit(code ?? 0));
