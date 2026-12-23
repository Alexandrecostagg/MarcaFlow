import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { backupBucket } from './backup-r2.js';
import { backupStatus, inventoryLocalBackups } from './backup-status.js';

export function validateBackupPolicy(policy) {
  if (policy.enabled !== true) throw new Error('Agendamento desativado; nenhuma cópia ou transferência foi executada.');
  if (policy.projectId !== 'marcaflow-inpi' || policy.bucket !== backupBucket || policy.timezone !== 'America/Belem') throw new Error('Projeto, bucket ou fuso inesperado.');
  if (!path.isAbsolute(policy.publicKey) || !path.isAbsolute(policy.outputDirectory)) throw new Error('Use caminhos absolutos externos ao Git.');
  for (const location of [policy.publicKey, policy.outputDirectory]) {
    const relative = path.relative(process.cwd(), location);
    if (!relative.startsWith('..' + path.sep) && !path.isAbsolute(relative)) throw new Error('Chave e cópias devem permanecer fora do repositório.');
  }
  if (!Number.isSafeInteger(policy.minCopies) || policy.minCopies < 7 || !Number.isSafeInteger(policy.retentionDays) || policy.retentionDays < 30) throw new Error('Preserve pelo menos sete cópias válidas e 30 dias.');
}

export function runScheduledBackup(policy) {
  validateBackupPolicy(policy);
  const publicKey = fs.readFileSync(policy.publicKey, 'utf8');
  if (!publicKey.startsWith('-----BEGIN PUBLIC KEY-----')) throw new Error('O gerador recebe somente a chave pública.');
  fs.mkdirSync(policy.outputDirectory, { recursive: true, mode: 0o700 });
  const lock = path.join(policy.outputDirectory, '.marcaflow-backup-running');
  // Não remove travas de execuções anteriores automaticamente após um crash.
  fs.mkdirSync(lock, { mode: 0o700 });
  try {
    const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
    const output = path.join(policy.outputDirectory, `firestore-${stamp}-${randomUUID()}.mfbak`);
    const run = (script, args) => execFileSync(process.execPath, [script, ...args], { stdio: 'pipe', timeout: 300000 });
    run('scripts/backup-firestore.js', ['--public-key', policy.publicKey, '--out', output]);
    run('scripts/backup-r2.js', ['--input', output, '--execute']);
    const uploaded = JSON.parse(fs.readFileSync(output + '.uploaded.json'));
    if (uploaded.status !== 'verified') throw new Error('Transferência não foi confirmada.');
    return { status: 'verified', completedAt: new Date().toISOString(), uploaded, inventory: backupStatus(inventoryLocalBackups(policy.outputDirectory), { minCopies: policy.minCopies, retentionDays: policy.retentionDays }) };
  } finally { fs.rmdirSync(lock); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const config = process.argv[process.argv.indexOf('--config') + 1];
  if (!process.argv.includes('--config') || !config) throw new Error('Informe --config com a política local autorizada.');
  const result = runScheduledBackup(JSON.parse(fs.readFileSync(config)));
  console.log(JSON.stringify(result, null, 2));
}
