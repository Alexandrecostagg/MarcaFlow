import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { digest } from './backup-crypto.js';

export const backupBucket = 'marcaflow-backups';
const accountId = '8f0d2ed7851f91dd1efbaa53af71323d';
export function validateEncryptedCopy(bytes, receipt) {
  if (bytes.length > 8 * 1024 * 1024 || receipt.projectId !== 'marcaflow-inpi' || receipt.version !== 1 || receipt.bytes !== bytes.length || receipt.sha256 !== digest(bytes)) throw new Error('Cópia não corresponde ao recibo do MarcaFlow.');
  const envelope = JSON.parse(bytes.toString());
  if (envelope.format !== 'marcaflow-encrypted' || envelope.version !== 1 || envelope.algorithm !== 'AES-256-GCM+RSA-OAEP-SHA256' || !/^[a-f0-9]{64}$/.test(envelope.keyId) || !envelope.ciphertext || !envelope.key || !envelope.tag || !envelope.iv) throw new Error('Somente a cifra do backup pode ser enviada.');
  if (Object.keys(envelope).some(key => !['format', 'version', 'algorithm', 'keyId', 'iv', 'tag', 'key', 'ciphertext'].includes(key))) throw new Error('Campos extras não podem ser enviados com a cifra.');
  for (const [name, minimum, maximum] of [['iv', 12, 12], ['tag', 16, 16], ['key', 384, 1024], ['ciphertext', 1, 8 * 1024 * 1024]]) {
    const value = envelope[name];
    if (typeof value !== 'string') throw new Error('Envelope criptografado inválido.');
    const decoded = Buffer.from(value, 'base64');
    if (decoded.toString('base64') !== value || decoded.length < minimum || decoded.length > maximum) throw new Error('Envelope criptografado inválido.');
  }
}

export async function uploadVerifiedCopy({ bytes, receipt, store }) {
  validateEncryptedCopy(bytes, receipt);
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
  const key = `firestore/v1/${stamp}-${randomUUID()}.mfbak`;
  await store.put(key, bytes);
  const downloaded = await store.get(key);
  if (downloaded.length !== receipt.bytes || digest(downloaded) !== receipt.sha256) throw new Error('Download do R2 diverge da cópia; recibo não foi publicado.');
  const receiptBytes = Buffer.from(JSON.stringify(receipt, null, 2) + '\n');
  await store.put(key + '.receipt.json', receiptBytes);
  const remoteReceipt = await store.get(key + '.receipt.json');
  if (digest(remoteReceipt) !== digest(receiptBytes)) throw new Error('Recibo remoto inconsistente.');
  return { status: 'verified', projectId: 'marcaflow-inpi', bucket: backupBucket, key, bytes: receipt.bytes, sha256: receipt.sha256, verifiedAt: new Date().toISOString() };
}

export function wranglerStore() {
  // Usa a sessão CLI existente; nunca lê ou envia a chave privada de recuperação.
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'marcaflow-r2-'));
  fs.chmodSync(directory, 0o700);
  const cli = path.resolve('node_modules/wrangler/bin/wrangler.js');
  const run = args => execFileSync(process.execPath, [cli, 'r2', 'object', ...args], { env: { ...process.env, CLOUDFLARE_ACCOUNT_ID: accountId }, stdio: 'pipe', timeout: 60000 });
  const objectPath = key => {
    if (!/^firestore\/v1\/\d{8}T\d{6}Z-[a-f0-9-]{36}\.mfbak(?:\.receipt\.json)?$/.test(key)) throw new Error('Objeto fora do prefixo de backup.');
    return backupBucket + '/' + key;
  };
  return {
    async put(key, bytes) {
      const file = path.join(directory, randomUUID());
      try {
        fs.writeFileSync(file, bytes, { flag: 'wx', mode: 0o600 });
        run(['put', objectPath(key), '--remote', '--file', file, '--storage-class', 'Standard', '--content-type', key.endsWith('.json') ? 'application/json' : 'application/octet-stream', '--cache-control', 'private, no-store']);
      } finally { fs.rmSync(file, { force: true }); }
    },
    async get(key) {
      const file = path.join(directory, randomUUID());
      try { run(['get', objectPath(key), '--remote', '--file', file]); return fs.readFileSync(file); }
      finally { fs.rmSync(file, { force: true }); }
    },
    close() { fs.rmSync(directory, { recursive: true, force: true }); }
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const input = process.argv[process.argv.indexOf('--input') + 1];
  if (!process.argv.includes('--input') || !input) throw new Error('Informe --input copia.mfbak; --execute efetua a transferência privada.');
  const bytes = fs.readFileSync(input), receipt = JSON.parse(fs.readFileSync(input + '.receipt.json'));
  validateEncryptedCopy(bytes, receipt);
  if (!process.argv.includes('--execute')) console.log(JSON.stringify({ mode: 'preview', bucket: backupBucket, projectId: receipt.projectId, bytes: receipt.bytes, sha256: receipt.sha256 }));
  else {
    if (fs.existsSync(input + '.uploaded.json')) throw new Error('Esta cópia já tem um registro de transferência. Confira o registro antes de reenviar.');
    const store = wranglerStore();
    try {
      const result = await uploadVerifiedCopy({ bytes, receipt, store });
      fs.writeFileSync(input + '.uploaded.json', JSON.stringify(result, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
      console.log(JSON.stringify(result));
    } finally { store.close(); }
  }
}
