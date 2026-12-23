import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { emptyWorkspace } from '../public/workspace.js';
import { encryptBackup, decryptBackup, encryptFirestoreSnapshot, decryptFirestoreSnapshot } from '../scripts/backup-crypto.js';
const keys = generateKeyPairSync('rsa', { modulusLength: 3072, publicKeyEncoding: { type: 'spki', format: 'pem' }, privateKeyEncoding: { type: 'pkcs8', format: 'pem' } });
test('cópia externa criptografada restaura carteira e financeiro; recibo impede restauração parcial', t => {
  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'marcaflow-recovery-'));
  t.after(() => fs.rmSync(temporary, { recursive: true, force: true }));
  const workspace = emptyWorkspace(); workspace.clients.push({ id: 'c', name: 'SINTETICO' }); workspace.financial.faturas.push({ id: 'f', total: 100 });
  const file = name => path.join(temporary, name);
  fs.writeFileSync(file('input.json'), JSON.stringify(workspace)); fs.writeFileSync(file('public.pem'), keys.publicKey); fs.writeFileSync(file('private.pem'), keys.privateKey, { mode: 0o600 });
  execFileSync(process.execPath, ['scripts/backup.js', '--input', file('input.json'), '--public-key', file('public.pem'), '--out', file('copy.mfbak')]);
  assert.equal(fs.readFileSync(file('copy.mfbak'), 'utf8').includes('SINTETICO'), false);
  execFileSync(process.execPath, ['scripts/restore-backup.js', '--input', file('copy.mfbak'), '--private-key', file('private.pem'), '--out', file('restored.json')]);
  assert.deepEqual(JSON.parse(fs.readFileSync(file('restored.json'))).workspace, workspace);
  fs.appendFileSync(file('copy.mfbak'), 'x');
  assert.throws(() => execFileSync(process.execPath, ['scripts/restore-backup.js', '--input', file('copy.mfbak'), '--private-key', file('private.pem'), '--out', file('invalid.json')], { stdio: 'pipe' }));
  assert.equal(fs.existsSync(file('invalid.json')), false);
});
test('autenticação criptográfica detecta adulteração mesmo com novo recibo', () => {
  const envelope = JSON.parse(encryptBackup(emptyWorkspace(), keys.publicKey));
  const raw = Buffer.from(envelope.ciphertext, 'base64'); raw[0] ^= 255; envelope.ciphertext = raw.toString('base64');
  assert.throws(() => decryptBackup(Buffer.from(JSON.stringify(envelope)), keys.privateKey));
});
test('snapshot completo preserva campos Firestore e regras sem texto em claro', () => {
  const snapshot = { format: 'marcaflow-firestore-snapshot', version: 1, projectId: 'marcaflow-inpi', documents: [{ name: 'projects/marcaflow-inpi/databases/(default)/documents/test/sintetico', fields: { value: { stringValue: 'DADO SINTETICO' } } }], rules: { files: [{ name: 'firestore.rules', content: 'rules_version = "2";' }] } };
  const encrypted = encryptFirestoreSnapshot(snapshot, keys.publicKey);
  assert.equal(encrypted.includes('DADO SINTETICO'), false);
  assert.deepEqual(decryptFirestoreSnapshot(encrypted, keys.privateKey), snapshot);
  assert.throws(() => encryptFirestoreSnapshot({ ...snapshot, projectId: 'outro' }, keys.publicKey));
});
test('cópia externa criptografada suporta carteira expandida acima de 900 KB', () => {
  const large = emptyWorkspace();
  for (let index = 0; index < 4; index++) large.processes.push({ id: `p-${index}`, brand: `MARCA-${index}`, notes: 'x'.repeat(300000) });
  const encrypted = encryptBackup(large, keys.publicKey);
  const restored = decryptBackup(encrypted, keys.privateKey);
  assert.equal(restored.workspace.processes.length, 4);
});
