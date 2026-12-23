import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { initializeTestEnvironment, assertSucceeds, assertFails } from '@firebase/rules-unit-testing';
import * as sdk from 'firebase/firestore';
import { createFirebaseWorkspaceTransport } from '../public/firebase-workspace.js';
import { emptyWorkspace, createWorkspaceSession } from '../public/workspace.js';

const env = await initializeTestEnvironment({ projectId: 'demo-marcaflow', firestore: { host: '127.0.0.1', port: 8088, rules: await fs.readFile('firestore.rules', 'utf8') } });
test.after(async () => { await env.cleanup(); });
test.beforeEach(async () => { await env.clearFirestore(); });
const database = uid => uid ? env.authenticatedContext(uid).firestore() : env.unauthenticatedContext().firestore();
const ref = (db, uid = 'A') => sdk.doc(db, 'users', uid, 'workspaces', 'principal');
const transport = (uid, db = database(uid)) => createFirebaseWorkspaceTransport({ auth: { currentUser: { uid } }, db, sdk });

test('transação real grava carteira e auditoria; outro navegador lê o resultado', async () => {
  const workspace = emptyWorkspace(); workspace.clients.push({ id: 'c1', name: 'Cliente sintético' }); workspace.financial.expenses.push({ id: 'e1', value: 25 });
  assert.equal(await transport('A').save('A', workspace, 0), 1);
  const remote = await transport('A').load('A'); assert.deepEqual(remote.payload, workspace);
  const logs = await sdk.getDocs(sdk.query(sdk.collection(database('A'), 'audit_logs'), sdk.where('userId', '==', 'A')));
  assert.equal(logs.size, 1);
});

test('regras impedem leitura/escrita cruzada, acesso anônimo e alteração de proprietário', async () => {
  await transport('A').save('A', emptyWorkspace(), 0);
  await assertFails(sdk.getDoc(ref(database('B'))));
  await assertFails(sdk.getDoc(ref(database())));
  await assertFails(sdk.setDoc(ref(database('B')), { ownedBy: 'B', payload: emptyWorkspace(), revision: 2, updatedAt: sdk.serverTimestamp() }));
  await assertFails(sdk.updateDoc(ref(database('A')), { ownedBy: 'B', revision: 2, updatedAt: sdk.serverTimestamp() }));
  await assertFails(sdk.deleteDoc(ref(database('A'))));
});

test('dispositivos concorrentes não sobrescrevem uma revisão mais nova', async () => {
  const first = transport('A'), second = transport('A');
  await first.save('A', emptyWorkspace(), 0);
  const changed = emptyWorkspace(); changed.clients.push({ id: 'preservado' });
  await first.save('A', changed, 1);
  await assert.rejects(second.save('A', emptyWorkspace(), 1), { code: 'workspace/conflict' });
  assert.equal((await second.load('A')).payload.clients[0].id, 'preservado');
});

test('fila usa o adaptador real em duas sessões e separa as contas', async () => {
  const memory = () => { const values = new Map(); return { getItem: k => values.get(k) ?? null, setItem: (k, v) => values.set(k, v), removeItem: k => values.delete(k) }; };
  const a = createWorkspaceSession({ storage: memory(), transport: transport('A') });
  const other = createWorkspaceSession({ storage: memory(), transport: transport('A') });
  try {
    await a.start('A'); a.data.clients.push({ id: 'A' }); a.save(); await a.flush();
    await other.start('A'); assert.equal(other.data.clients[0].id, 'A');
    assert.equal(await transport('B').load('B'), null);
  } finally { a.close(); other.close(); }
});

test('payload inválido, revisão repetida e alteração de log são negados', async () => {
  const db = database('A'); await transport('A', db).save('A', emptyWorkspace(), 0);
  await assertFails(sdk.updateDoc(ref(db), { revision: 1, updatedAt: sdk.serverTimestamp() }));
  await assertFails(sdk.updateDoc(ref(db), { payload: { clients: 'invalid' }, revision: 2, updatedAt: sdk.serverTimestamp() }));
  const logs = await sdk.getDocs(sdk.query(sdk.collection(db, 'audit_logs'), sdk.where('userId', '==', 'A')));
  await assertFails(sdk.updateDoc(logs.docs[0].ref, { processCount: 100 }));
});

test('portal permite somente acesso por link, expira no servidor e aceita revogação pelo dono', async () => {
  const id = 'a'.repeat(64), db = database('A'), anonymous = database();
  const portal = sdk.doc(db, 'client_portals', id);
  const payload = { ownedBy: 'A', payload: { clientName: 'Cliente', processes: [] }, createdAt: sdk.serverTimestamp(), expiresAt: sdk.Timestamp.fromMillis(Date.now() + 60000) };
  await assertSucceeds(sdk.setDoc(portal, payload));
  await assertSucceeds(sdk.getDoc(sdk.doc(anonymous, 'client_portals', id)));
  await assertFails(sdk.getDocs(sdk.collection(anonymous, 'client_portals')));
  await assertFails(sdk.deleteDoc(sdk.doc(database('B'), 'client_portals', id)));
  await assertFails(sdk.setDoc(sdk.doc(db, 'client_portals', 'b'.repeat(64)), { ...payload, ownedBy: 'B' }));
  await assertFails(sdk.setDoc(sdk.doc(anonymous, 'client_portals', 'c'.repeat(64)), payload));
  await env.withSecurityRulesDisabled(async context => { await sdk.updateDoc(sdk.doc(context.firestore(), 'client_portals', id), { expiresAt: sdk.Timestamp.fromMillis(Date.now() - 1000) }); });
  await assertFails(sdk.getDoc(sdk.doc(anonymous, 'client_portals', id)));
  await assertSucceeds(sdk.deleteDoc(portal));
});

test('migração v1 para v2 preserva ordem, valida subcoleções nas regras e bloqueia acesso cruzado', async () => {
  const dbA = database('A'), dbB = database('B'), tA = transport('A', dbA);
  const workspace = emptyWorkspace();
  workspace.clients.push({ id: 'c1', name: 'Primeiro' }, { id: 'c2', name: 'Segundo' });
  workspace.processes.push({ id: 'p1', clientId: 'c1', brand: 'ALFA' });
  workspace.financial.honorarios.push({ id: 'h1', value: 250 });
  assert.equal(await tA.save('A', workspace, 0), 1);
  assert.equal(await tA.migrateToV2('A', workspace, 1), 2);
  const loaded = await tA.load('A');
  assert.equal(loaded.schemaVersion, 2);
  assert.equal(loaded.revision, 2);
  assert.deepEqual(loaded.payload, workspace);

  workspace.processes.unshift({ id: 'p0', clientId: 'c2', brand: 'BETA' });
  workspace.clients = workspace.clients.filter(item => item.id !== 'c1');
  assert.equal(await tA.save('A', workspace, 2), 3);
  const afterEdit = await transport('A', dbA).load('A');
  assert.deepEqual(afterEdit.payload, workspace);
  assert.deepEqual(afterEdit.payload.processes.map(item => item.id), ['p0', 'p1']);

  await assertFails(sdk.getDoc(sdk.doc(dbB, 'users', 'A', 'workspaces', 'principal', 'processes', 'p0')));
  await assertFails(sdk.setDoc(sdk.doc(dbB, 'users', 'A', 'workspaces', 'principal', 'processes', 'x'), { ownedBy: 'B', id: 'x', order: 0, data: {}, updatedAt: sdk.serverTimestamp() }));
  await assertFails(sdk.setDoc(sdk.doc(dbA, 'users', 'A', 'workspaces', 'principal', 'colecao_invalida', 'x'), { ownedBy: 'A', id: 'x', order: 0, data: {}, updatedAt: sdk.serverTimestamp() }));
  await assertFails(sdk.setDoc(sdk.doc(dbA, 'users', 'A', 'workspaces', 'principal', 'clients', 'c3'), { ownedBy: 'A', id: 'id-diferente', order: 0, data: {}, updatedAt: sdk.serverTimestamp() }));
});
