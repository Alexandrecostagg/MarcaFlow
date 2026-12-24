// Controle pontual; downloads e retomadas são executados pelo alarme em nuvem.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
const option = (name, fallback) => process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : fallback;
const action = option('--action', 'status');
assert.ok(['status', 'start', 'pause', 'resume'].includes(action), 'Ação inválida.');
if (action !== 'status' && !process.argv.includes('--execute')) throw new Error('Use --execute para alterar a carga histórica.');
const base = new URL(option('--base', 'http://127.0.0.1:8899'));
assert.equal(base.protocol, 'http:'); assert.equal(base.hostname, '127.0.0.1'); assert.equal(base.username + base.password + base.search + base.hash, '');
const token = fs.readFileSync(option('--token-file', path.join(os.homedir(), 'Library/Application Support/MarcaFlow/rpi/secrets/inpi-service-token')), 'utf8').trim();
assert.ok(token.length >= 32);
const body = action === 'start' ? { ...(option('--from') ? { from: Number(option('--from')) } : {}), ...(option('--to') ? { to: Number(option('--to')) } : {}) } : {};
const response = await fetch(new URL('/history/' + action, base), { method: action === 'status' ? 'GET' : 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, ...(action === 'status' ? {} : { body: JSON.stringify(body) }), redirect: 'error', signal: AbortSignal.timeout(15000) });
const result = await response.json();
if (!response.ok) throw new Error(`HTTP ${response.status}: ${result.error || 'Falha na operação histórica.'}`);
if (result.recoveryBookmark) {
  fs.mkdirSync('relatorios', { recursive: true });
  const target = 'relatorios/inpi-history-recovery.json';
  fs.writeFileSync(target, JSON.stringify({ checkedAt: new Date().toISOString(), ...result }, null, 2) + '\n', { mode: 0o600 });
  fs.chmodSync(target, 0o600);
}
delete result.recoveryBookmark;
console.log(JSON.stringify({ checkedAt: new Date().toISOString(), ...result }, null, 2));
