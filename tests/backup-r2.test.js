import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { uploadVerifiedCopy } from '../scripts/backup-r2.js';
import { encryptFirestoreSnapshot, digest } from '../scripts/backup-crypto.js';
const keys = generateKeyPairSync('rsa', { modulusLength: 3072, publicKeyEncoding: { type: 'spki', format: 'pem' }, privateKeyEncoding: { type: 'pkcs8', format: 'pem' } });
const bytes = encryptFirestoreSnapshot({ format: 'marcaflow-firestore-snapshot', projectId: 'marcaflow-inpi', documents: [] }, keys.publicKey);
const receipt = { version: 1, projectId: 'marcaflow-inpi', bytes: bytes.length, sha256: digest(bytes) };
test('recibo remoto só é publicado após download completo e hash conferido', async () => {
  const objects = new Map(), sequence = [];
  const store = { put: async (key, value) => { sequence.push(['put', key]); objects.set(key, value); }, get: async key => { sequence.push(['get', key]); return objects.get(key); } };
  const result = await uploadVerifiedCopy({ bytes, receipt, store });
  assert.equal(result.status, 'verified'); assert.equal(result.bucket, 'marcaflow-backups');
  assert.deepEqual(sequence.map(item => item[0]), ['put', 'get', 'put', 'get']);
  assert.equal(sequence[0][1].endsWith('.mfbak'), true); assert.equal(sequence[2][1].endsWith('.receipt.json'), true);
});
test('falha de armazenamento ou arquivo corrompido não publica recibo de sucesso', async () => {
  const writes = [];
  await assert.rejects(uploadVerifiedCopy({ bytes, receipt, store: { put: async key => writes.push(key), get: async () => Buffer.from('corrompido') } }), /diverge/);
  assert.equal(writes.length, 1);
  await assert.rejects(uploadVerifiedCopy({ bytes, receipt, store: { put: async () => { throw Error('storage unavailable'); } } }), /unavailable/);
});
test('JSON em claro e cópia de outro projeto são recusados antes do envio', async () => {
  let writes = 0; const store = { put: async () => writes++ };
  await assert.rejects(uploadVerifiedCopy({ bytes, receipt: { ...receipt, projectId: 'outro' }, store }));
  const plaintext = Buffer.from('{"clients":[]}');
  await assert.rejects(uploadVerifiedCopy({ bytes: plaintext, receipt: { ...receipt, bytes: plaintext.length, sha256: digest(plaintext) }, store }));
  assert.equal(writes, 0);
});
test('recibo remoto adulterado impede confirmação de conclusão', async () => {
  await assert.rejects(uploadVerifiedCopy({ bytes, receipt, store: { put: async () => {}, get: async key => key.endsWith('.json') ? Buffer.from('{}') : bytes } }), /Recibo remoto inconsistente/);
});
test('campos extras em claro e envelope malformado são recusados antes da transferência', async () => {
  for (const change of [{ plaintext: 'NAO ENVIAR' }, { tag: 'invalido' }, { iv: Buffer.alloc(8).toString('base64') }]) {
    const invalid = Buffer.from(JSON.stringify({ ...JSON.parse(bytes), ...change }));
    let writes = 0;
    await assert.rejects(uploadVerifiedCopy({ bytes: invalid, receipt: { ...receipt, bytes: invalid.length, sha256: digest(invalid) }, store: { put: async () => writes++ } }));
    assert.equal(writes, 0);
  }
});
