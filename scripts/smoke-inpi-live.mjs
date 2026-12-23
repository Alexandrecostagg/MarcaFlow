// Ensaio real explícito: cria uma identidade sintética sem dados no Firestore,
// consulta somente registros públicos do INPI e remove a identidade ao finalizar.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomBytes, randomUUID } from 'node:crypto';
import { firebaseConfig } from '../public/firebase-config.js';

if (!process.argv.includes('--execute')) {
  console.log('Use --execute para validar o site com uma conta sintética temporária, removida ao final. Nenhum dado de cliente é gravado.');
  process.exit(0);
}
const base = new URL(process.argv.includes('--base') ? process.argv[process.argv.indexOf('--base') + 1] : 'https://marcaflow.pages.dev');
assert.equal(base.protocol, 'https:');
assert.ok(base.hostname === 'marcaflow.pages.dev' || /^[a-z0-9-]+\.marcaflow\.pages\.dev$/.test(base.hostname), 'Destino fora do projeto MarcaFlow.');
assert.equal(firebaseConfig.projectId, 'marcaflow-inpi');
const report = { checkedAt: new Date().toISOString(), base: base.origin };
const serviceToken = fs.readFileSync(path.join(os.homedir(), 'Library/Application Support/MarcaFlow/rpi/secrets/inpi-service-token'), 'utf8').trim();
const localResponse = await fetch('http://127.0.0.1:8080/search?number=9&limit=1', { headers: { authorization: `Bearer ${serviceToken}` }, signal: AbortSignal.timeout(10000) });
assert.equal(localResponse.status, 200);
const local = await localResponse.json(), number = local.results?.[0]?.number;
assert.match(number || '', /^\d+$/);
const wrongSecret = await fetch('http://127.0.0.1:8080/ready', { headers: { authorization: 'Bearer synthetic-invalid-token' }, signal: AbortSignal.timeout(10000) });
assert.equal(wrongSecret.status, 401);
report.wrongOriginCredential = wrongSecret.status;
const publicHealth = await fetch(new URL('/api/inpi-health', base), { redirect: 'error', signal: AbortSignal.timeout(15000) });
assert.equal(publicHealth.status, 200);
assert.equal((await publicHealth.json()).status, 'ok');
const anonymous = await fetch(new URL('/api/inpi-search?q=a', base), { redirect: 'error', signal: AbortSignal.timeout(10000) });
assert.equal(anonymous.status, 401);
report.anonymousSearch = anonymous.status;

async function identity(action, payload) {
  const response = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:${action}?key=${firebaseConfig.apiKey}`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload), redirect: 'error', signal: AbortSignal.timeout(15000)
  });
  const data = await response.json();
  if (!response.ok) throw new Error(`Firebase Auth ${action}: HTTP ${response.status}; ${data.error?.message || 'falha'}`);
  return data;
}
let account;
try {
  account = await identity('signUp', { email: `qa-inpi-${randomUUID()}@example.invalid`, password: randomBytes(32).toString('base64url'), returnSecureToken: true });
  const headers = { authorization: `Bearer ${account.idToken}`, 'content-type': 'application/json' };
  const response = await fetch(new URL(`/api/inpi-search?number=${number}`, base), { headers, redirect: 'error', signal: AbortSignal.timeout(20000) });
  assert.equal(response.status, 200);
  const results = await response.json();
  assert.equal(results.fallback, false);
  assert.ok(results.results.some(item => item.number === number));
  report.authenticatedSearch = response.status;
  report.knownPublicRecordFound = true;
  report.lastRpi = results.lastRpi;
  const monitor = await fetch(new URL('/api/inpi-monitor', base), { headers, redirect: 'error', signal: AbortSignal.timeout(15000) });
  assert.equal(monitor.status, 200);
  const state = await monitor.json();
  assert.equal(state.configured, true);
  assert.equal(state.ok, true);
  assert.equal(state.authRequired, true);
  report.authenticatedMonitor = monitor.status;
  const analyze = await fetch(new URL('/api/inpi-monitor', base), { method: 'POST', headers, body: JSON.stringify({ processes: [] }), redirect: 'error', signal: AbortSignal.timeout(35000) });
  assert.equal(analyze.status, 200);
  const analysis = await analyze.json();
  assert.equal(analysis.fallback, false);
  assert.equal(analysis.rpi, results.lastRpi);
  report.analysis = analyze.status;
} finally {
  if (account?.idToken) {
    await identity('delete', { idToken: account.idToken });
    report.syntheticAccountRemoved = true;
  }
}
report.ok = true;
fs.writeFileSync('relatorios/inpi-integracao-publica-smoke.json', JSON.stringify(report, null, 2) + '\n', { mode: 0o600 });
console.log(JSON.stringify(report, null, 2));
