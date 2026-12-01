import test from 'node:test';
import assert from 'node:assert/strict';
import { backupStatus } from '../scripts/backup-status.js';
import { validateBackupPolicy } from '../scripts/run-scheduled-backup.js';
const now = Date.parse('2026-12-01T12:00:00Z');
test('monitor de recibos detecta cópia ausente, atrasada ou inválida sem chave privada', () => {
  assert.equal(backupStatus([], { now }).ok, false);
  assert.equal(backupStatus([{ valid: false }], { now }).invalidCopies, 1);
  assert.equal(backupStatus([{ valid: true, readTime: new Date(now - 31 * 3600000).toISOString() }], { now }).ok, false);
  assert.equal(backupStatus([{ valid: true, readTime: new Date(now - 29 * 3600000).toISOString() }], { now }).ok, true);
  assert.equal(backupStatus([{ valid: false }, { valid: true, readTime: new Date(now).toISOString() }], { now }).ok, false);
});
test('simulação preserva pelo menos sete cópias válidas mesmo após interrupção longa', () => {
  const entries = Array.from({ length: 10 }, (_, i) => ({ file: `copy-${i}`, valid: true, readTime: new Date(now - (100 + i) * 86400000).toISOString() }));
  const result = backupStatus(entries, { now });
  assert.equal(result.ok, false); assert.deepEqual(result.retentionPreview, ['copy-7', 'copy-8', 'copy-9']);
  assert.equal(backupStatus(entries.slice(0, 7), { now }).retentionPreview.length, 0);
});
test('arquivo recente não confunde cópia local com recebimento externo registrado', () => {
  const entries = [{ valid: true, readTime: new Date(now - 3600000).toISOString(), remoteVerified: false }];
  const result = backupStatus(entries, { now });
  assert.equal(result.ok, true); assert.equal(result.remoteReceiptRecorded, false);
});
test('política desativada, outro projeto e retenção insuficiente bloqueiam o gerador', () => {
  const policy = { enabled: true, projectId: 'marcaflow-inpi', bucket: 'marcaflow-backups', timezone: 'America/Belem', publicKey: '/tmp/public.pem', outputDirectory: '/tmp/copies', minCopies: 7, retentionDays: 30 };
  assert.doesNotThrow(() => validateBackupPolicy(policy));
  for (const change of [{ enabled: false }, { projectId: 'other' }, { bucket: 'other' }, { minCopies: 6 }, { retentionDays: 29 }]) assert.throws(() => validateBackupPolicy({ ...policy, ...change }));
});
