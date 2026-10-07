// Leaves .br and .gz copies of the text files of a build next to them. The server (@fastify/static with
// preCompressed) sends those instead of compressing the same file again on every request.
// Usage: node scripts/precompress.mjs <folder>
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import zlib from 'node:zlib';

const brotli = promisify(zlib.brotliCompress);
const gzip = promisify(zlib.gzip);

const root = path.resolve(process.argv[2] ?? 'client/dist');
const TEXT = /\.(?:js|mjs|css|html|svg|json|webmanifest|txt|xml|map|wasm)$/i;
const MIN_BYTES = 1024;

function* walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) yield* walk(p);
    else if (TEXT.test(e.name)) yield p;
  }
}

if (!fs.existsSync(root)) {
  console.error(`precompress: ${root} does not exist`);
  process.exit(1);
}

let files = 0;
let raw = 0;
let packed = 0;
for (const file of walk(root)) {
  const buf = fs.readFileSync(file);
  if (buf.length < MIN_BYTES) continue;
  const [br, gz] = await Promise.all([
    brotli(buf, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 11, [zlib.constants.BROTLI_PARAM_SIZE_HINT]: buf.length } }),
    gzip(buf, { level: 9 }),
  ]);
  // a copy that is not smaller is not worth keeping
  if (br.length < buf.length) fs.writeFileSync(`${file}.br`, br);
  if (gz.length < buf.length) fs.writeFileSync(`${file}.gz`, gz);
  files++;
  raw += buf.length;
  packed += Math.min(br.length, gz.length, buf.length);
}
console.log(`precompress: ${files} files, ${(raw / 1024).toFixed(0)} KB -> ${(packed / 1024).toFixed(0)} KB`);
