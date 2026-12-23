import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import http from 'node:http';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const require = createRequire(import.meta.url);
const cliRequire = createRequire(require.resolve('firebase-tools/package.json'));
const staticRequire = createRequire(cliRequire.resolve('superstatic/package.json'));
const re2Require = createRequire(staticRequire.resolve('re2/package.json'));
const gypRoot = path.dirname(re2Require.resolve('node-gyp/package.json'));
const tar = cliRequire('tar');
const execute = promisify(execFile);
const version = '24.15.0';
const archiveName = `node-v${version}-headers.tar.gz`;
const header = '// Header sintético para testar extração do node-gyp\n';
const config = '{"variables": {}}\n';
const library = Buffer.from('Biblioteca sintética; não usada para compilação.');
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
let root, server, base, archive, archivePath;

test.before(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'marcaflow-toolchain-'));
  const source = path.join(root, 'source');
  const include = path.join(source, `node-v${version}`, 'include', 'node');
  await fs.mkdir(include, { recursive: true });
  await fs.writeFile(path.join(include, 'node.h'), header);
  await fs.writeFile(path.join(include, 'config.gypi'), config);
  archivePath = path.join(root, archiveName);
  await tar.create({ cwd: source, file: archivePath, gzip: true }, [`node-v${version}`]);
  archive = await fs.readFile(archivePath);
  server = http.createServer((request, response) => {
    const [mode, release, name, file] = request.url.slice(1).split('/');
    if (release !== `v${version}`) { response.writeHead(404); response.end(); return; }
    if (name === archiveName) {
      response.end(mode === 'truncated' ? archive.subarray(0, Math.floor(archive.length / 2)) : archive);
    } else if (name === 'SHASUMS256.txt') {
      const hash = mode === 'checksum' ? '0'.repeat(64) : digest(archive);
      response.end(`${hash}  ${archiveName}\n${digest(library)}  win-${process.arch}/node.lib\n`);
    } else if (name === `win-${process.arch}` && file === 'node.lib') response.end(library);
    else { response.writeHead(404); response.end(); }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

test.after(async () => {
  if (server) await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  if (root) {
    // Excluir somente o diretório temporário criado por esta suíte.
    assert.equal(await fs.realpath(path.dirname(root)), await fs.realpath(os.tmpdir()));
    assert.ok(path.basename(root).startsWith('marcaflow-toolchain-'));
    await fs.rm(root, { recursive: true, force: true });
  }
});

async function install(mode, fromFile = false) {
  const directory = path.join(root, mode);
  await execute(process.execPath, [path.join(gypRoot, 'bin', 'node-gyp.js'), 'install',
    `--target=${version}`, `--devdir=${directory}`, `--dist-url=${base}/${mode}`,
    ...(fromFile ? [`--tarball=${archivePath}`] : [])], {
    timeout: 15000, windowsHide: true,
    env: { ...process.env, NO_PROXY: '127.0.0.1,localhost', no_proxy: '127.0.0.1,localhost' }
  });
  const installed = path.join(directory, version);
  assert.equal(await fs.readFile(path.join(installed, 'include', 'node', 'node.h'), 'utf8'), header);
  assert.equal(await fs.readFile(path.join(installed, 'include', 'node', 'config.gypi'), 'utf8'), config);
  assert.equal((await fs.readFile(path.join(installed, 'installVersion'), 'utf8')).trim(), '11');
  if (process.platform === 'win32') assert.deepEqual(await fs.readFile(path.join(installed, process.arch, 'node.lib')), library);
}

test('node-gyp baixa e extrai headers por stream HTTP com checksum válido', { timeout: 20000 }, async () => {
  await install('stream');
});

test('node-gyp extrai arquivo local com o mesmo conteúdo do caminho HTTP', { timeout: 20000 }, async () => {
  await install('local', true);
});

test('node-gyp rejeita arquivo truncado e não confirma uma instalação parcial', { timeout: 20000 }, async () => {
  await assert.rejects(install('truncated'), error => error.code !== 'ETIMEDOUT' && /extract|tar|unexpected|gzip|zlib/i.test(error.stderr || error.message));
  await assert.rejects(fs.access(path.join(root, 'truncated', version, 'installVersion')), { code: 'ENOENT' });
});

test('node-gyp mantém a verificação de checksum e rejeita adulteração', { timeout: 20000 }, async () => {
  await assert.rejects(install('checksum'), error => error.code !== 'ETIMEDOUT' && /checksum.*not match remote/i.test(error.stderr || error.message));
  await assert.rejects(fs.access(path.join(root, 'checksum', version, 'installVersion')), { code: 'ENOENT' });
});

test('Firebase CLI continua empacotando arquivos com tar corrigido e mantém RE2', async () => {
  assert.equal(cliRequire('superstatic').RE2mode(), true);
  const { createLocalBuildTarArchive } = cliRequire('./lib/deploy/apphosting/util.js');
  const source = path.join(root, 'apphosting');
  await fs.mkdir(source);
  await fs.writeFile(path.join(source, 'index.html'), '<p>Fixture sintética</p>');
  const packaged = await createLocalBuildTarArchive({ backendId: 'marcaflow-toolchain-test' }, source, ['index.html']);
  try {
    const destination = path.join(root, 'unpacked');
    await fs.mkdir(destination);
    await tar.extract({ cwd: destination, file: packaged });
    assert.equal(await fs.readFile(path.join(destination, 'index.html'), 'utf8'), '<p>Fixture sintética</p>');
  } finally {
    assert.equal(await fs.realpath(path.dirname(packaged)), await fs.realpath(os.tmpdir()));
    assert.ok(path.basename(packaged).startsWith('marcaflow-toolchain-test-'));
    await fs.unlink(packaged);
  }
});
