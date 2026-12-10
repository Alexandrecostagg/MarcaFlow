// Ensaio exclusivamente no emulador. Nunca oferece um destino de produção.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import * as sdk from 'firebase/firestore';
import { decryptFirestoreSnapshot, digest } from './backup-crypto.js';
import { createFirebaseWorkspaceTransport } from '../public/firebase-workspace.js';
import { normalizeWorkspace } from '../public/workspace.js';

const args = Object.fromEntries(process.argv.slice(2).reduce((pairs, value, index, all) => index % 2 ? pairs : [...pairs, [value, all[index + 1]]], []));
if (!args['--backup'] || !args['--private-key']) throw new Error('Informe --backup e --private-key.');
if (process.env.FIRESTORE_EMULATOR_HOST !== '127.0.0.1:8088') throw new Error('Exige emulador local em 127.0.0.1:8088.');
const started = Date.now(), encrypted = fs.readFileSync(args['--backup']);
const receipt = JSON.parse(fs.readFileSync(args['--backup'] + '.receipt.json'));
assert.equal(digest(encrypted), receipt.sha256);
assert.equal(encrypted.length, receipt.bytes);
const snapshot = decryptFirestoreSnapshot(encrypted, fs.readFileSync(args['--private-key']));
assert.equal(snapshot.documents.length, receipt.documents);
assert.ok(snapshot.rules?.files?.length, 'Backup deve incluir as regras anteriores.');
const source = 'projects/marcaflow-inpi/databases/(default)/documents/';
const target = 'projects/demo-marcaflow/databases/(default)/documents/';
const api = 'http://127.0.0.1:8088/v1/';
const environment = await initializeTestEnvironment({ projectId: 'demo-marcaflow', firestore: { host: '127.0.0.1', port: 8088, rules: fs.readFileSync('firestore.rules', 'utf8') } });
async function request(path, method = 'GET', body) {
  const response = await fetch(api + path, { method, headers: { authorization: 'Bearer owner', 'content-type': 'application/json' }, body: body && JSON.stringify(body), signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw new Error(`Falha no emulador: HTTP ${response.status}`);
  return response.json();
}
let workspaces = 0;
try {
  await environment.clearFirestore();
  for (let offset = 0; offset < snapshot.documents.length; offset += 400) {
    const writes = snapshot.documents.slice(offset, offset + 400).map(document => {
      assert.ok(document.name.startsWith(source));
      return { update: { name: target + document.name.slice(source.length), fields: document.fields || {} } };
    });
    await request('projects/demo-marcaflow/databases/(default)/documents:commit', 'POST', { writes });
  }
  for (const document of snapshot.documents) {
    const path = document.name.slice(source.length);
    const restored = await request(target + path);
    assert.deepEqual(restored.fields || {}, document.fields || {}, 'Campos restaurados divergem.');
    const match = /^users\/([^/]+)\/workspaces\/principal$/.exec(path);
    if (match) {
      const uid = match[1];
      const db = environment.authenticatedContext(uid).firestore();
      const transport = createFirebaseWorkspaceTransport({ auth: { currentUser: { uid } }, db, sdk });
      const remote = await transport.load(uid);
      assert.ok(remote?.payload, 'Carteira restaurada deve abrir pelo adaptador da aplicação.');
      normalizeWorkspace(remote.payload, { allowMultiDoc: remote.schemaVersion === 2 });
      workspaces++;
    }
  }
  console.log(JSON.stringify({ status: 'verified', environment: 'demo-marcaflow/local-emulator', documents: snapshot.documents.length, workspacesOpenedByApplication: workspaces, previousRulesIncluded: true, encryptedSha256: receipt.sha256, durationMs: Date.now() - started, verifiedAt: new Date().toISOString() }));
} finally {
  await environment.clearFirestore();
  await environment.cleanup();
}
