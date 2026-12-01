import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorkspaceSession, emptyWorkspace, workspaceKey, normalizeWorkspace } from '../public/workspace.js';

function memoryStorage() {
  const entries = new Map();
  return { getItem: key => entries.get(key) ?? null, setItem: (key, value) => entries.set(key, value), removeItem: key => entries.delete(key), key: index => [...entries.keys()][index], get length() { return entries.size; } };
}
function harness(t, options = {}) {
  const remote = new Map();
  const storage = options.storage || memoryStorage();
  let fail = false;
  const transport = {
    load: async uid => structuredClone(remote.get(uid) || null),
    save: async (uid, payload, expected) => {
      if (fail) throw new Error('offline');
      if ((remote.get(uid)?.revision || 0) !== expected) throw Object.assign(new Error('conflict'), { code: 'workspace/conflict' });
      remote.set(uid, { payload: structuredClone(payload), revision: expected + 1 });
      return expected + 1;
    }, ...options.transport
  };
  const session = createWorkspaceSession({ storage, transport, sessionId: options.sessionId, debounceMs: 100000, retryMs: 100000 });
  t.after(() => session.close());
  return { session, storage, remote, transport, offline: value => { fail = value; } };
}

test('contas A/B e modo local têm caches separados; dados antigos não são atribuídos à conta', async t => {
  const { session, storage, remote } = harness(t);
  storage.setItem('marcaflow-v1', JSON.stringify({ clients: [{ id: 'old', name: 'Anterior' }] }));
  await session.start();
  assert.equal(session.data.clients.length, 0);
  session.data.clients.push({ id: 'local' }); session.save();
  await session.start('A');
  assert.equal(session.data.clients.length, 0);
  session.data.clients.push({ id: 'A' }); session.save(); await session.flush();
  await session.start('B'); assert.equal(session.data.clients.length, 0);
  assert.equal(remote.has('B'), false);
  session.data.clients.push({ id: 'B' }); session.save(); await session.flush();
  await session.start('A'); assert.equal(session.data.clients[0].id, 'A');
  await session.start(); assert.equal(session.data.clients[0].id, 'local');
});

test('edições rápidas durante gravação são reenviadas e não são descartadas', async t => {
  let resolve;
  const { session, remote, transport } = harness(t);
  const save = transport.save;
  transport.save = async (...args) => { await new Promise(r => { resolve = r; }); return save(...args); };
  await session.start('A');
  session.data.clients.push({ id: '1' }); session.save();
  const pending = session.flush();
  session.data.clients.push({ id: '2' }); session.save();
  resolve(); await pending;
  assert.equal(session.snapshot().pending, true);
  transport.save = save;
  await session.flush();
  assert.equal(remote.get('A').payload.clients.length, 2);
  assert.equal(session.status, 'synced');
});

test('fila sobrevive à desconexão, recarregamento e reconexão', async t => {
  const first = harness(t); await first.session.start('A'); first.offline(true);
  first.session.data.clients.push({ id: 'offline' }); first.session.save(); await first.session.flush();
  assert.equal(first.session.status, 'offline');
  first.session.close();
  const second = harness(t, { storage: first.storage }); await second.session.start('A'); await second.session.flush();
  assert.equal(second.remote.get('A').payload.clients[0].id, 'offline');
  assert.equal(second.session.snapshot().pending, false);
});

test('conflito entre dispositivos preserva a alteração local e a versão remota', async t => {
  const { session, remote } = harness(t); await session.start('A');
  session.data.clients.push({ id: 'local' }); session.save();
  remote.set('A', { revision: 1, payload: { ...emptyWorkspace(), clients: [{ id: 'outro-dispositivo' }] } });
  await session.flush();
  assert.equal(session.status, 'conflict');
  assert.equal(session.snapshot().payload.clients[0].id, 'local');
  assert.equal(remote.get('A').payload.clients[0].id, 'outro-dispositivo');
  await session.refresh({ discardPending: true });
  assert.equal(session.data.clients[0].id, 'outro-dispositivo');
});

test('resposta atrasada da conta anterior não altera a sessão atual', async t => {
  let complete;
  const { session } = harness(t, { transport: { load: uid => uid === 'A' ? new Promise(resolve => { complete = resolve; }) : Promise.resolve(null) } });
  const old = session.start('A'); await session.start('B');
  complete({ revision: 1, payload: { ...emptyWorkspace(), clients: [{ id: 'A' }] } }); await old;
  assert.equal(session.uid, 'B'); assert.equal(session.data.clients.length, 0);
});

test('gravação antiga em andamento não marca a conta nova como sincronizada', async t => {
  let complete;
  const { session, transport } = harness(t); const original = transport.save;
  transport.save = (...args) => new Promise(resolve => { complete = () => original(...args).then(resolve); });
  await session.start('A'); session.data.clients.push({ id: 'A' }); session.save(); const old = session.flush();
  await session.start('B'); complete(); await old;
  assert.equal(session.uid, 'B'); assert.equal(session.data.clients.length, 0); assert.equal(session.snapshot().revision, 0);
});

test('cache corrompido é preservado e bloqueia gravações', async t => {
  const { session, storage } = harness(t); storage.setItem(workspaceKey('A'), '{invalid');
  await session.start('A'); assert.equal(session.status, 'error');
  assert.throws(() => session.save(), /Aguarde/); assert.equal(storage.getItem(workspaceKey('A')), '{invalid');
});

test('outra aba não apaga a fila offline; rascunho sobrevive ao encerramento da aba', async t => {
  const first = harness(t, { sessionId: 'abaA' }); await first.session.start('A');
  first.session.data.clients.push({ id: 'fila-offline' }); first.session.save(); first.session.close();
  const second = harness(t, { storage: first.storage, sessionId: 'abaB' });
  second.remote.set('A', { revision: 2, payload: { ...emptyWorkspace(), clients: [{ id: 'remoto' }] } });
  await second.session.start('A');
  assert.equal(second.session.data.clients[0].id, 'remoto');
  assert.equal(second.session.pendingDrafts()[0].payload.clients[0].id, 'fila-offline');
  const reopened = harness(t, { storage: first.storage, sessionId: 'abaA' });
  reopened.remote.set('A', second.remote.get('A')); await reopened.session.start('A');
  assert.equal(reopened.session.data.clients[0].id, 'fila-offline'); assert.equal(reopened.session.status, 'conflict');
  await second.session.start('B'); assert.equal(second.session.pendingDrafts().length, 0);
});

test('falha de armazenamento não confirma salvamento e não envia payload', async t => {
  const { session, storage, remote } = harness(t); await session.start('A');
  storage.setItem = () => { throw new Error('quota'); };
  session.data.clients.push({ id: 'x' }); assert.throws(() => session.save(), /quota/);
  await session.flush(); assert.equal(remote.has('A'), false);
});

test('validação mantém o financeiro e rejeita backup malformado ou excessivo', () => {
  const workspace = emptyWorkspace(); workspace.financial.expenses.push({ id: 'e', value: 100 });
  assert.equal(normalizeWorkspace(workspace).financial.expenses[0].value, 100);
  assert.throws(() => normalizeWorkspace({ clients: {} }), /Coleção inválida/);
  assert.throws(() => normalizeWorkspace({ clients: [{ name: 'x'.repeat(900001) }] }), /limite/);
});
