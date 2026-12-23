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
  const session = createWorkspaceSession({ storage, transport, sessionId: options.sessionId, debounceMs: 100000, retryMs: 100000, ...options.sessionOptions });
  t.after(() => session.close());
  return { session, storage, remote, transport, offline: value => { fail = value; } };
}

async function eventually(condition) {
  const until = Date.now() + 2000;
  while (!condition()) {
    assert.ok(Date.now() < until, 'A sessão não recuperou o estado esperado.');
    await new Promise(resolve => setTimeout(resolve, 5));
  }
}
const remoteVersion = (revision, name) => ({ revision, payload: { ...emptyWorkspace(), clients: [{ id: name, name }] } });

test('resposta antiga de refresh não regride uma gravação já confirmada', async t => {
  const { session, transport } = harness(t); await session.start('A');
  let complete;
  transport.load = () => new Promise(resolve => { complete = resolve; });
  const oldRead = session.refresh();
  session.data.clients.push({ id: 'confirmado' }); session.save(); await session.flush();
  complete(null); await oldRead;
  assert.equal(session.snapshot().revision, 1);
  assert.equal(session.data.clients[0].id, 'confirmado');
});

test('leitura inicial offline se recupera sem edição e volta a assinar atualizações', async t => {
  let attempts = 0, receive, watches = 0;
  const { session } = harness(t, { sessionOptions: { retryMs: 10 }, transport: {
    load: async () => { if (++attempts === 1) throw Error('offline'); return remoteVersion(1, 'recuperado'); },
    watch: (_, next) => { watches++; receive = next; return () => {}; }
  } });
  await session.start('A'); assert.equal(session.status, 'offline');
  await eventually(() => session.status === 'synced');
  assert.equal(watches, 1); assert.equal(session.data.clients[0].id, 'recuperado');
  receive(remoteVersion(2, 'remoto-novo'));
  await eventually(() => session.data.clients[0].id === 'remoto-novo');
});

test('atualização bloqueada por formulário é aplicada depois sem outro evento remoto', async t => {
  let receive, editing = false;
  const { session } = harness(t, { sessionOptions: { deferMs: 10, canApplyRemote: () => !editing }, transport: {
    load: async () => remoteVersion(1, 'inicial'), watch: (_, next) => { receive = next; return () => {}; }
  } });
  await session.start('A'); editing = true;
  receive(remoteVersion(2, 'nova')); receive(remoteVersion(3, 'mais-nova'));
  assert.equal(session.data.clients[0].id, 'inicial');
  editing = false;
  await eventually(() => session.data.clients[0].id === 'mais-nova');
  assert.equal(session.snapshot().revision, 3);
});

test('snapshot recebido durante gravação não se perde quando outro dispositivo avança', async t => {
  let receive, complete;
  const { session } = harness(t, { transport: {
    watch: (_, next) => { receive = next; return () => {}; },
    save: () => new Promise(resolve => { complete = resolve; })
  } });
  await session.start('A'); session.data.clients.push({ id: 'local' }); session.save();
  const saving = session.flush(); receive(remoteVersion(2, 'outro-dispositivo'));
  complete(1); await saving;
  await eventually(() => session.snapshot().revision === 2);
  assert.equal(session.data.clients[0].id, 'outro-dispositivo');
});

test('escuta encerrada se reconecta e ignora callbacks da assinatura anterior', async t => {
  const watchers = [];
  const { session } = harness(t, { sessionOptions: { retryMs: 10 }, transport: {
    load: async () => remoteVersion(1, 'inicial'),
    watch: (_, next, error) => { watchers.push({ next, error }); return () => {}; }
  } });
  await session.start('A'); watchers[0].error(Object.assign(Error('transient'), { code: 'unavailable' }));
  await eventually(() => watchers.length === 2);
  watchers[1].next(remoteVersion(2, 'atual'));
  watchers[0].next(remoteVersion(99, 'assinatura-antiga'));
  assert.equal(session.data.clients[0].id, 'atual'); assert.equal(session.snapshot().revision, 2);
});

test('falha de permissão não cria loop automático e permite nova tentativa explícita', async t => {
  let attempts = 0, denied = true;
  const { session } = harness(t, { sessionOptions: { retryMs: 10 }, transport: {
    load: async () => { attempts++; if (denied) throw Object.assign(Error('denied'), { code: 'permission-denied' }); return remoteVersion(1, 'autorizado'); }
  } });
  await session.start('A'); await new Promise(resolve => setTimeout(resolve, 35));
  assert.equal(session.status, 'error'); assert.equal(attempts, 1);
  denied = false; await session.refresh();
  assert.equal(session.status, 'synced'); assert.equal(session.data.clients[0].id, 'autorizado');
});

test('rascunho mais novo durante gravação continua preservado em conflito com outro dispositivo', async t => {
  let receive, complete;
  const { session } = harness(t, { transport: { watch: (_, next) => { receive = next; return () => {}; }, save: () => new Promise(resolve => { complete = resolve; }) } });
  await session.start('A'); session.data.clients.push({ id: 'primeira' }); session.save();
  const saving = session.flush();
  session.data.clients.push({ id: 'rascunho-novo' }); session.save();
  receive(remoteVersion(2, 'outro')); complete(1); await saving;
  assert.equal(session.status, 'conflict'); assert.equal(session.snapshot().pending, true);
  assert.deepEqual(session.snapshot().payload.clients.map(item => item.id), ['primeira', 'rascunho-novo']);
});

test('fila remota adiada e callbacks não atravessam uma troca de conta', async t => {
  const receivers = new Map(); let editing = false;
  const { session } = harness(t, { sessionOptions: { deferMs: 10, canApplyRemote: () => !editing }, transport: {
    watch: (uid, next) => { receivers.set(uid, next); return () => {}; }
  } });
  await session.start('A'); editing = true; receivers.get('A')(remoteVersion(2, 'A-adiado'));
  await session.start('B'); receivers.get('A')(remoteVersion(3, 'A-antigo'));
  editing = false; await new Promise(resolve => setTimeout(resolve, 25));
  assert.equal(session.uid, 'B'); assert.equal(session.data.clients.length, 0);
  receivers.get('B')(remoteVersion(1, 'B-atual'));
  assert.equal(session.data.clients[0].id, 'B-atual');
});

test('formulário aberto durante leitura e edição durante descarte não são sobrescritos', async t => {
  let editing = false, complete;
  const { session, transport } = harness(t, { sessionOptions: { deferMs: 10, canApplyRemote: () => !editing } });
  await session.start('A');
  transport.load = () => new Promise(resolve => { complete = resolve; });
  const loading = session.refresh(); editing = true; complete(remoteVersion(1, 'remoto')); await loading;
  assert.equal(session.data.clients.length, 0); editing = false;
  await eventually(() => session.snapshot().revision === 1);
  const discarding = session.refresh({ discardPending: true });
  session.data.clients.push({ id: 'edicao-mais-nova' }); session.save();
  complete(remoteVersion(1, 'remoto')); await discarding;
  assert.equal(session.snapshot().pending, true); assert.equal(session.data.clients[1].id, 'edicao-mais-nova');
});

test('falha de cache ao receber dados não avança a revisão; nova tentativa recupera o mesmo snapshot', async t => {
  let receive;
  const { session, storage, remote } = harness(t, { transport: { watch: (_, next) => { receive = next; return () => {}; } } });
  remote.set('A', remoteVersion(1, 'anterior')); await session.start('A');
  const write = storage.setItem; storage.setItem = () => { throw Error('quota'); };
  remote.set('A', remoteVersion(2, 'nova')); receive(remote.get('A'));
  assert.equal(session.status, 'error'); assert.equal(session.snapshot().revision, 1);
  assert.equal(session.data.clients[0].id, 'anterior');
  storage.setItem = write; await session.refresh();
  assert.equal(session.status, 'synced'); assert.equal(session.snapshot().revision, 2);
  assert.equal(session.data.clients[0].id, 'nova');
});

test('falha ao guardar confirmação do servidor bloqueia sucesso até recuperar o cache', async t => {
  const { session, storage, remote } = harness(t); await session.start('A');
  session.data.clients.push({ id: 'confirmado' }); session.save();
  const write = storage.setItem; storage.setItem = () => { throw Error('quota'); };
  await session.flush();
  assert.equal(remote.get('A').revision, 1); assert.equal(session.status, 'error');
  storage.setItem = write; await session.refresh();
  assert.equal(session.status, 'synced');
  assert.equal(JSON.parse(storage.getItem(workspaceKey('A'))).revision, 1);
  assert.equal(session.data.clients[0].id, 'confirmado');
});

test('atualização adiada não esconde uma falha de permissão antes de nova tentativa explícita', async t => {
  let editing = false, receive, failure;
  const { session, remote } = harness(t, { sessionOptions: { deferMs: 10, canApplyRemote: () => !editing }, transport: { watch: (_, next, error) => { receive = next; failure = error; return () => {}; } } });
  remote.set('A', remoteVersion(1, 'inicial')); await session.start('A');
  editing = true; remote.set('A', remoteVersion(2, 'nova')); receive(remote.get('A'));
  failure(Object.assign(Error('denied'), { code: 'permission-denied' }));
  editing = false; await new Promise(resolve => setTimeout(resolve, 25));
  assert.equal(session.status, 'error'); assert.equal(session.snapshot().revision, 1);
  await session.refresh();
  assert.equal(session.status, 'synced'); assert.equal(session.snapshot().revision, 2);
});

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
  session.data.clients.push({ id: 'x' }); assert.throws(() => session.save(), { code: 'workspace/storage-error' });
  await session.flush(); assert.equal(remote.has('A'), false);
});

test('edição sem espaço permanece exportável e não é substituída por atualização remota', async t => {
  let receive;
  const { session, storage, remote } = harness(t, { transport: { watch: (_, next) => { receive = next; return () => {}; } } });
  await session.start('A'); const write = storage.setItem;
  storage.setItem = () => { throw Error('quota'); };
  session.data.clients.push({ id: 'memoria' }); assert.throws(() => session.save());
  assert.equal(session.status, 'unsaved'); assert.equal(session.hasUnpersistedChanges, true);
  assert.equal(session.snapshot().pending, true);
  assert.equal(session.snapshot().payload.clients[0].id, 'memoria');
  remote.set('A', remoteVersion(1, 'remoto')); receive(remote.get('A')); await session.refresh(); await session.flush();
  assert.equal(session.data.clients[0].id, 'memoria'); assert.equal(remote.get('A').payload.clients[0].id, 'remoto');
  storage.setItem = write; session.retrySave(); await session.refresh();
  assert.equal(session.status, 'conflict'); assert.equal(session.snapshot().payload.clients[0].id, 'memoria');
});

test('modo local recupera edição em memória quando o armazenamento volta', async t => {
  const { session, storage, remote } = harness(t); await session.start();
  const write = storage.setItem; storage.setItem = () => { throw Error('quota'); };
  session.data.clients.push({ id: 'local-novo' }); assert.throws(() => session.save());
  assert.equal(session.status, 'unsaved'); assert.equal(session.snapshot().pending, true);
  storage.setItem = write; session.retrySave();
  assert.equal(session.status, 'local'); assert.equal(session.hasUnpersistedChanges, false);
  assert.equal(session.snapshot().pending, false);
  assert.equal(JSON.parse(storage.getItem(workspaceKey(null))).payload.clients[0].id, 'local-novo');
  assert.equal(remote.size, 0);
});

test('confirmação de gravação anterior não anuncia sucesso de edição que ficou só na memória', async t => {
  let complete;
  const { session, storage, transport } = harness(t); const send = transport.save;
  transport.save = (...args) => new Promise(resolve => { complete = () => send(...args).then(resolve); });
  await session.start('A'); session.data.clients.push({ id: 'duravel' }); session.save();
  const saving = session.flush(), write = storage.setItem;
  storage.setItem = () => { throw Error('quota'); };
  session.data.clients.push({ id: 'memoria' }); assert.throws(() => session.save());
  complete(); await saving;
  assert.equal(session.status, 'unsaved'); assert.equal(session.snapshot().payload.clients.length, 2);
  storage.setItem = write; transport.save = send; session.retrySave(); await session.flush();
  assert.equal(session.snapshot().revision, 2); assert.equal(session.status, 'synced');
  assert.equal(session.snapshot().payload.clients.length, 2);
});

test('troca de conta remove rascunho em memória sem misturar titulares', async t => {
  const { session, storage } = harness(t); await session.start('A');
  const write = storage.setItem; storage.setItem = () => { throw Error('quota'); };
  session.data.clients.push({ id: 'memoria-A' }); assert.throws(() => session.save());
  storage.setItem = write; await session.start('B');
  assert.equal(session.hasUnpersistedChanges, false); assert.equal(session.snapshot().pending, false);
  assert.deepEqual(session.data.clients, []); assert.equal(session.uid, 'B');
});

test('validação mantém o financeiro e rejeita backup malformado ou excessivo', () => {
  const workspace = emptyWorkspace(); workspace.financial.expenses.push({ id: 'e', value: 100 });
  assert.equal(normalizeWorkspace(workspace).financial.expenses[0].value, 100);
  assert.throws(() => normalizeWorkspace({ clients: {} }), /Coleção inválida/);
  assert.throws(() => normalizeWorkspace({ clients: [{ name: 'x'.repeat(900001) }] }), /limite/);
  const large = emptyWorkspace();
  for (let index = 0; index < 4; index++) large.processes.push({ id: `p-${index}`, notes: 'x'.repeat(300000) });
  assert.throws(() => normalizeWorkspace(large), /900 KB/);
  assert.equal(normalizeWorkspace(large, { allowMultiDoc: true }).processes.length, 4);
  assert.throws(() => normalizeWorkspace({ clients: [{ name: 'x'.repeat(900001) }] }, { allowMultiDoc: true }), /900 KB por documento/);
});

test('sessão v2 usa armazenamento assíncrono acima de 900 KB e migra de v1 preservando dados', async t => {
  const asyncMap = new Map();
  const asyncStorage = {
    get: async key => structuredClone(asyncMap.get(key) ?? null),
    set: async (key, value) => { asyncMap.set(key, structuredClone(value)); },
    delete: async key => { asyncMap.delete(key); }
  };
  let migrated = false;
  const { session, storage, remote } = harness(t, {
    sessionOptions: { asyncStorage },
    transport: {
      migrateToV2: async (uid, payload, expected) => {
        migrated = true;
        remote.set(uid, { payload: structuredClone(payload), revision: expected + 1, schemaVersion: 2 });
        return expected + 1;
      }
    }
  });
  await session.start('A');
  session.data.clients.push({ id: 'c1', name: 'Inicial' });
  session.save();
  await assert.rejects(() => session.migrateToV2(), /Sincronize/);
  await session.flush();
  assert.equal(session.schemaVersion, 1);
  const nextRevision = await session.migrateToV2();
  assert.equal(migrated, true);
  assert.equal(nextRevision, 2);
  assert.equal(session.schemaVersion, 2);
  for (let index = 0; index < 4; index++) session.data.processes.push({ id: `big-${index}`, notes: 'a'.repeat(300000) });
  session.save();
  await session.flush();
  assert.equal(JSON.parse(storage.getItem(workspaceKey('A'))).format, 'marcaflow-idb-pointer');
  assert.equal((await asyncStorage.get(workspaceKey('A'))).payload.processes.length, 4);
  const reopened = createWorkspaceSession({
    storage,
    asyncStorage,
    transport: { load: async uid => structuredClone(remote.get(uid) || null), save: async () => 4 },
    debounceMs: 100000
  });
  t.after(() => reopened.close());
  await reopened.start('A');
  assert.equal(reopened.schemaVersion, 2);
  assert.equal(reopened.data.processes.length, 4);
});
