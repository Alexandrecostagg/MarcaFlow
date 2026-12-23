import { createCipheriv, createDecipheriv, createHash, createPublicKey, publicEncrypt, privateDecrypt, randomBytes, constants } from 'node:crypto';
import { gzipSync, gunzipSync } from 'node:zlib';
import { normalizeWorkspace } from '../public/workspace.js';
const digest = value => createHash('sha256').update(value).digest('hex');
const aad = Buffer.from('MarcaFlow backup v1 / AES-256-GCM / RSA-OAEP-SHA256');
const MAX_RECOVERY_BYTES = 52428800;
function encryptBytes(plaintext, pem) {
  if (plaintext.byteLength > MAX_RECOVERY_BYTES) throw new Error('Conteúdo excede o limite de recuperação de 50 MB.');
  const key = createPublicKey(pem);
  if (key.asymmetricKeyType !== 'rsa' || key.asymmetricKeyDetails.modulusLength < 3072) throw new Error('Use uma chave pública RSA de pelo menos 3072 bits.');
  const secret = randomBytes(32), iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', secret, iv); cipher.setAAD(aad);
  const ciphertext = Buffer.concat([cipher.update(gzipSync(plaintext)), cipher.final()]);
  const wrappedKey = publicEncrypt({ key, padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256' }, secret);
  secret.fill(0);
  return Buffer.from(JSON.stringify({ format: 'marcaflow-encrypted', version: 1, algorithm: 'AES-256-GCM+RSA-OAEP-SHA256', keyId: digest(key.export({ type: 'spki', format: 'der' })), iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64'), key: wrappedKey.toString('base64'), ciphertext: ciphertext.toString('base64') }));
}
function decryptBytes(bytes, pem) {
  const envelope = JSON.parse(bytes.toString());
  if (envelope.format !== 'marcaflow-encrypted' || envelope.version !== 1 || envelope.algorithm !== 'AES-256-GCM+RSA-OAEP-SHA256') throw new Error('Formato criptografado inválido.');
  const secret = privateDecrypt({ key: pem, padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256' }, Buffer.from(envelope.key, 'base64'));
  try {
    const decipher = createDecipheriv('aes-256-gcm', secret, Buffer.from(envelope.iv, 'base64')); decipher.setAAD(aad); decipher.setAuthTag(Buffer.from(envelope.tag, 'base64'));
    const plaintext = gunzipSync(Buffer.concat([decipher.update(Buffer.from(envelope.ciphertext, 'base64')), decipher.final()]), { maxOutputLength: MAX_RECOVERY_BYTES });
    return JSON.parse(plaintext.toString());
  } finally { secret.fill(0); }
}
export function encryptBackup(input, pem) {
  const parsed = typeof input === 'string' ? JSON.parse(input) : input;
  const workspace = normalizeWorkspace(parsed.workspace || parsed, { allowMultiDoc: true });
  return encryptBytes(Buffer.from(JSON.stringify({ format: 'marcaflow-backup', version: 2, timestamp: new Date().toISOString(), workspace })), pem);
}
export function decryptBackup(bytes, pem) {
  const backup = decryptBytes(bytes, pem); normalizeWorkspace(backup.workspace, { allowMultiDoc: true }); return backup;
}
export function encryptFirestoreSnapshot(snapshot, pem) {
  if (snapshot.format !== 'marcaflow-firestore-snapshot' || snapshot.projectId !== 'marcaflow-inpi' || !Array.isArray(snapshot.documents)) throw new Error('Snapshot Firestore inválido.');
  return encryptBytes(Buffer.from(JSON.stringify(snapshot)), pem);
}
export function decryptFirestoreSnapshot(bytes, pem) {
  const snapshot = decryptBytes(bytes, pem);
  if (snapshot.format !== 'marcaflow-firestore-snapshot' || snapshot.projectId !== 'marcaflow-inpi' || !Array.isArray(snapshot.documents)) throw new Error('Snapshot Firestore inválido.');
  return snapshot;
}
export { digest };
