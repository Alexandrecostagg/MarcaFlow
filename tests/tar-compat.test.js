import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createHash } from 'node:crypto';

const require = createRequire(import.meta.url);
const firebaseTar = createRequire(require.resolve('firebase-tools/package.json'))('tar');
const gypTar = createRequire(require.resolve('node-gyp/package.json'))('tar');
async function fixture(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'marcaflow-tar-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const source = path.join(root, 'source'), output = path.join(root, 'output'), file = path.join(root, 'fixture.tgz');
  await fs.mkdir(path.join(source, 'node/include/node'), { recursive: true }); await fs.mkdir(output);
  await fs.writeFile(path.join(source, 'node/include/node/node.h'), 'SYNTHETIC HEADER');
  await fs.writeFile(path.join(source, 'node/include/node/common.gypi'), '{}');
  await fs.writeFile(path.join(source, 'node/ignored.txt'), 'NOT A HEADER');
  await firebaseTar.create({ file, cwd: source, gzip: true, portable: true }, ['node']);
  return { root, source, output, file, bytes: await fs.readFile(file) };
}
function chunks(bytes) { return Array.from({ length: Math.ceil(bytes.length / 17) }, (_, i) => bytes.subarray(i * 17, (i + 1) * 17)); }

test('consumidores Firebase e node-gyp extraem stream com filtros, strip e checksum', async t => {
  const { output, bytes } = await fixture(t), warnings = [], hash = createHash('sha256');
  const sink = gypTar.extract({ cwd: output, strip: 1, filter: name => /\.(h|gypi)$/.test(name), onwarn: (...warning) => warnings.push(warning) });
  await pipeline(Readable.from(chunks(bytes)), new Transform({ transform(chunk, _, done) { hash.update(chunk); done(null, chunk); } }), sink);
  assert.equal(await fs.readFile(path.join(output, 'include/node/node.h'), 'utf8'), 'SYNTHETIC HEADER');
  assert.equal(await fs.readFile(path.join(output, 'include/node/common.gypi'), 'utf8'), '{}');
  await assert.rejects(fs.stat(path.join(output, 'ignored.txt')), { code: 'ENOENT' });
  assert.deepEqual(warnings, []); assert.equal(hash.digest('hex'), createHash('sha256').update(bytes).digest('hex'));
});

test('criação de arquivo usada pelo Firebase e extração por arquivo continuam funcionando', async t => {
  const { output, file } = await fixture(t);
  await gypTar.extract({ file, cwd: output, strip: 1 });
  assert.equal(await fs.readFile(path.join(output, 'ignored.txt'), 'utf8'), 'NOT A HEADER');
});

test('erro da origem interrompe a extração e é propagado ao pipeline', { timeout: 3000 }, async t => {
  const { output, bytes } = await fixture(t);
  const source = Readable.from((async function* () { yield bytes.subarray(0, 30); throw new Error('SYNTHETIC SOURCE FAILURE'); })());
  await assert.rejects(pipeline(source, gypTar.extract({ cwd: output })), /SYNTHETIC SOURCE FAILURE/);
});

test('extração por stream rejeita symlink encadeado que escaparia do destino', async t => {
  const { root, source, output, file } = await fixture(t);
  await fs.writeFile(path.join(root, 'outside.txt'), 'CANARY');
  await fs.symlink('.', path.join(source, 'node/s1'));
  await fs.symlink('s1/../outside.txt', path.join(source, 'node/s2'));
  await firebaseTar.create({ file, cwd: source, gzip: true }, ['node']);
  await assert.rejects(pipeline(Readable.from(chunks(await fs.readFile(file))), gypTar.extract({ cwd: output, strip: 1, strict: true })));
  await assert.rejects(fs.lstat(path.join(output, 's2')), { code: 'ENOENT' });
  assert.equal(await fs.readFile(path.join(root, 'outside.txt'), 'utf8'), 'CANARY');
});
