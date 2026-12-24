// Operação inicial explícita. Usa somente o proxy Wrangler em loopback.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';

if (!process.argv.includes('--execute')) { console.log('Use --execute --seed data/inpi-cloud-seed após publicar o Worker e iniciar o proxy privado.'); process.exit(0); }
const option = (name, fallback) => process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : fallback;
const base = new URL(option('--base', 'http://127.0.0.1:8899'));
assert.equal(base.protocol, 'http:'); assert.equal(base.hostname, '127.0.0.1'); assert.equal(base.username + base.password, '');
const directory = path.resolve(option('--seed', 'data/inpi-cloud-seed'));
const token = fs.readFileSync(option('--token-file', path.join(os.homedir(), 'Library/Application Support/MarcaFlow/rpi/secrets/inpi-service-token')), 'utf8').trim();
assert.ok(token.length >= 32);
const manifest = JSON.parse(fs.readFileSync(path.join(directory, 'manifest.json'), 'utf8'));
for (const part of manifest.parts) {
  assert.match(part.file, /^\d{4}\.json$/);
  const raw = fs.readFileSync(path.join(directory, part.file));
  assert.equal(createHash('sha256').update(raw).digest('hex'), part.sha256);
  assert.ok(raw.length <= 5 * 1024 * 1024);
}
async function post(route, value) {
  let last;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const response = await fetch(new URL(route, base), { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: value, redirect: 'error', signal: AbortSignal.timeout(60000) });
      const data = await response.json();
      if (!response.ok) { const e = new Error(`Importação HTTP ${response.status}: ${data.error || 'falha'}`); e.retry = response.status >= 500; throw e; }
      return data;
    } catch (error) { last = error; if (error.retry === false || attempt === 2) throw error; }
  }
  throw last;
}
const state = await post('/bootstrap/begin', JSON.stringify(manifest));
for (let part = state.nextPart; part < manifest.parts.length; part++) {
  const result = await post(`/bootstrap/part?generation=${manifest.generation}&part=${part}`, fs.readFileSync(path.join(directory, manifest.parts[part].file)));
  console.log(JSON.stringify({ part: part + 1, totalParts: manifest.parts.length, rowsWritten: result.rowsWritten, dailyRowsWritten: result.dailyRowsWritten }));
}
const result = await post(`/bootstrap/seal?generation=${manifest.generation}`, '{}');
assert.equal(result.totalProcesses, manifest.status.totalProcesses);
const response = await fetch(new URL('/ready', base), { headers: { authorization: `Bearer ${token}` }, redirect: 'error', signal: AbortSignal.timeout(10000) });
assert.equal(response.status, 200); const health = await response.json();
assert.equal(health.macRequired, false); assert.equal(health.hosting, 'cloudflare-sqlite');
fs.writeFileSync('relatorios/inpi-cloud-bootstrap.json', JSON.stringify({ checkedAt: new Date().toISOString(), generation: manifest.generation, ...result, health }, null, 2) + '\n', { mode: 0o600 });
console.log(JSON.stringify({ ok: true, totalProcesses: result.totalProcesses, lastRpi: health.lastRpi, dailyRowsWritten: health.writeBudget.rows }));
