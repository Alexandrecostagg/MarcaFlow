import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { validateEncryptedCopy, backupBucket } from './backup-r2.js';

export function backupStatus(entries, { now = Date.now(), maxAgeHours = 30, minCopies = 7, retentionDays = 30 } = {}) {
  const checked = entries.map(entry => ({ ...entry, valid: entry.valid && Number.isFinite(Date.parse(entry.readTime)) && Date.parse(entry.readTime) <= now + 300000 }));
  const valid = checked.filter(entry => entry.valid).sort((a, b) => Date.parse(b.readTime) - Date.parse(a.readTime));
  const latest = valid[0], ageHours = latest ? (now - Date.parse(latest.readTime)) / 3600000 : null;
  const remote = valid.filter(entry => entry.remoteVerified), latestRemote = remote[0];
  return {
    ok: !!latest && ageHours <= maxAgeHours && checked.every(entry => entry.valid),
    validCopies: valid.length,
    invalidCopies: checked.filter(entry => !entry.valid).length,
    lastReadTime: latest?.readTime || null,
    ageHours,
    remoteReceiptRecorded: !!latestRemote,
    remoteAgeHours: latestRemote ? (now - Date.parse(latestRemote.readTime)) / 3600000 : null,
    // Apenas simulação baseada no inventário local, sem exclusão remota/local.
    retentionPreview: valid.slice(minCopies).filter(entry => now - Date.parse(entry.readTime) > retentionDays * 86400000).map(entry => entry.file)
  };
}

export function inventoryLocalBackups(directory) {
  return fs.readdirSync(directory).filter(name => /^firestore-[a-zA-Z0-9-]+\.mfbak\.receipt\.json$/.test(name)).map(name => {
    const file = name.slice(0, -'.receipt.json'.length);
    try {
      const receipt = JSON.parse(fs.readFileSync(path.join(directory, name)));
      validateEncryptedCopy(fs.readFileSync(path.join(directory, file)), receipt);
      let remoteVerified = false;
      try {
        const uploaded = JSON.parse(fs.readFileSync(path.join(directory, file + '.uploaded.json')));
        remoteVerified = uploaded.status === 'verified' && uploaded.bucket === backupBucket && uploaded.projectId === 'marcaflow-inpi' && uploaded.sha256 === receipt.sha256;
      } catch { /* A cópia pode ser apenas local. */ }
      return { file, valid: true, readTime: receipt.readTime, remoteVerified };
    } catch { return { file, valid: false }; }
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const directory = process.argv[process.argv.indexOf('--directory') + 1];
  if (!process.argv.includes('--directory') || !directory) throw new Error('Informe --directory para conferir recibos sem chave privada.');
  const result = backupStatus(inventoryLocalBackups(directory));
  console.log(JSON.stringify(result, null, 2));
  if (!result.ok) process.exitCode = 1;
}
