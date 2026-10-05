// Packs timbabot/ into a wheel and puts it next to the docs site, so that
//   pip install https://<site>/site/timbabot-<version>-py3-none-any.whl
// works without PyPI. Plain Node, no Python needed at build time.
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { crc32, deflateRawSync } from 'node:zlib';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const lib = join(root, 'timbabot');
const outDir = join(root, 'client', 'dist', 'site');

const pyproject = readFileSync(join(lib, 'pyproject.toml'), 'utf8');
const field = (name) => pyproject.match(new RegExp(`^${name}\\s*=\\s*"([^"]*)"`, 'm'))?.[1];
const name = field('name');
const version = field('version');
const requires = field('requires-python');
const description = field('description');
const deps = [...(pyproject.match(/^dependencies\s*=\s*\[(.*)\]/m)?.[1] ?? '').matchAll(/"([^"]+)"/g)].map((m) => m[1]);
if (!name || !version) throw new Error('timbabot/pyproject.toml: no name or version');

const files = new Map();
for (const f of readdirSync(join(lib, 'timbabot')).filter((f) => f.endsWith('.py'))) {
  files.set(`${name}/${f}`, readFileSync(join(lib, 'timbabot', f)));
}

const info = `${name}-${version}.dist-info`;
const meta = [
  'Metadata-Version: 2.1',
  `Name: ${name}`,
  `Version: ${version}`,
  `Summary: ${description}`,
  'Description-Content-Type: text/markdown',
  `Requires-Python: ${requires}`,
  ...deps.map((d) => `Requires-Dist: ${d}`),
  '',
  readFileSync(join(lib, 'README.md'), 'utf8'),
].join('\n');
files.set(`${info}/METADATA`, Buffer.from(meta));
files.set(`${info}/WHEEL`, Buffer.from('Wheel-Version: 1.0\nGenerator: pack-timbabot\nRoot-Is-Purelib: true\nTag: py3-none-any\n'));
files.set(`${info}/top_level.txt`, Buffer.from(`${name}\n`));

const record = [...files].map(([p, data]) => `${p},sha256=${createHash('sha256').update(data).digest('base64url')},${data.length}`);
record.push(`${info}/RECORD,,`);
files.set(`${info}/RECORD`, Buffer.from(record.join('\n') + '\n'));

// zip: one deflated entry per file, fixed timestamp so the same sources give the same wheel
const parts = [];
const central = [];
let offset = 0;
const DOS_TIME = 0;
const DOS_DATE = ((2024 - 1980) << 9) | (1 << 5) | 1;
for (const [path, data] of files) {
  const nameBuf = Buffer.from(path);
  const packed = deflateRawSync(data);
  const crc = crc32(data);
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(20, 4);
  local.writeUInt16LE(0x0800, 6); // utf-8 names
  local.writeUInt16LE(8, 8);
  local.writeUInt16LE(DOS_TIME, 10);
  local.writeUInt16LE(DOS_DATE, 12);
  local.writeUInt32LE(crc, 14);
  local.writeUInt32LE(packed.length, 18);
  local.writeUInt32LE(data.length, 22);
  local.writeUInt16LE(nameBuf.length, 26);
  parts.push(local, nameBuf, packed);
  const entry = Buffer.alloc(46);
  entry.writeUInt32LE(0x02014b50, 0);
  entry.writeUInt16LE(20, 4);
  entry.writeUInt16LE(20, 6);
  entry.writeUInt16LE(0x0800, 8);
  entry.writeUInt16LE(8, 10);
  entry.writeUInt16LE(DOS_TIME, 12);
  entry.writeUInt16LE(DOS_DATE, 14);
  entry.writeUInt32LE(crc, 16);
  entry.writeUInt32LE(packed.length, 20);
  entry.writeUInt32LE(data.length, 24);
  entry.writeUInt16LE(nameBuf.length, 28);
  entry.writeUInt32LE(offset, 42);
  central.push(entry, nameBuf);
  offset += local.length + nameBuf.length + packed.length;
}
const centralSize = central.reduce((n, b) => n + b.length, 0);
const end = Buffer.alloc(22);
end.writeUInt32LE(0x06054b50, 0);
end.writeUInt16LE(files.size, 8);
end.writeUInt16LE(files.size, 10);
end.writeUInt32LE(centralSize, 12);
end.writeUInt32LE(offset, 16);

mkdirSync(outDir, { recursive: true });
const wheel = `${name}-${version}-py3-none-any.whl`;
writeFileSync(join(outDir, wheel), Buffer.concat([...parts, ...central, end]));
console.log(`timbabot: ${join('client/dist/site', wheel)}`);
