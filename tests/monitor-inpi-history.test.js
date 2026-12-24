import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { monitorInpiHistory, validateStatus, readSnapshot, TRACKER, COMPLETION } from '../scripts/monitor-inpi-history.mjs';
const config = JSON.parse(fs.readFileSync('ops/inpi-history-watch.json', 'utf8'));
const status = (complete = false) => ({ status: 'ok', checkedAt: new Date().toISOString(), hosting: 'cloudflare-sqlite', macRequired: false,
  range: { from: 2890, to: 2920, expected: 31, imported: complete ? 31 : 12, remaining: complete ? 0 : 19 }, phase: complete ? 'completed' : 'paused-budget', completed: complete, totalProcesses: 352440, privateCustomer: 'PRIVATE-CUSTOMER', recoveryBookmark: 'PRIVATE-BOOKMARK' });
function fixture(source, failClose = false) {
  const state = { issue: { body: TRACKER, state: 'open' }, comments: [], mutations: [], sourceCalls: 0, closeFailures: failClose ? 1 : 0 };
  const fetchImpl = async (url, options) => {
    if (url === config.endpoint) { state.sourceCalls++; assert.equal(options.cache, 'no-store'); assert.equal(options.headers, undefined); return Response.json(source); }
    assert.equal(options.headers.authorization, 'Bearer synthetic-github-token');
    const path = new URL(url).pathname, method = options.method;
    if (path.endsWith('/issues/31') && method === 'GET') return Response.json(state.issue);
    if (path.endsWith('/comments') && method === 'GET') return Response.json(state.comments);
    if (method === 'PATCH') {
      const body = JSON.parse(options.body); state.mutations.push({ method, body });
      if (body.state === 'closed' && state.closeFailures-- > 0) return new Response('', { status: 503 });
      Object.assign(state.issue, body); return Response.json(state.issue);
    }
    if (method === 'POST' && path.endsWith('/comments')) { const body = JSON.parse(options.body); state.mutations.push({ method, body }); state.comments.push(body); return Response.json(body); }
    throw new Error('Requisição inesperada.');
  };
  return { state, run: (execute = true) => monitorInpiHistory({ config, token: 'synthetic-github-token', execute, fetchImpl }) };
}
test('pausa diária é progresso normal, sem aviso ou campos privados', async () => {
  const { state, run } = fixture(status()); const result = await run(); assert.equal(result.completed, false);
  assert.equal(state.mutations.length, 1); assert.equal(state.comments.length, 0);
  assert.equal(readSnapshot(state.issue.body).range.remaining, 19);
  assert.equal(state.issue.body.includes('PRIVATE'), false); assert.equal(state.issue.state, 'open');
});
test('conclusão avisa uma vez, fecha e passa a ignorar repetições', async () => {
  const { state, run } = fixture(status(true));
  assert.equal((await run()).completed, true); assert.equal(state.issue.state, 'closed'); assert.equal(state.comments.length, 1);
  assert.ok(state.comments[0].body.includes(COMPLETION)); assert.ok(state.comments[0].body.includes('@Alexandrecostagg'));
  const mutations = state.mutations.length; assert.equal((await run()).alreadyClosed, true); assert.equal(state.sourceCalls, 1); assert.equal(state.mutations.length, mutations);
});
test('interrupção entre aviso e fechamento não duplica comentário', async () => {
  const { state, run } = fixture(status(true), true);
  await assert.rejects(run(), /HTTP 503/); assert.equal(state.comments.length, 1); assert.equal(state.issue.state, 'open');
  await run(); assert.equal(state.comments.length, 1); assert.equal(state.issue.state, 'closed');
});
test('estado contraditório, antigo ou incompleto nunca declara conclusão', async () => {
  for (const change of [s => { s.completed = true; }, s => { s.range.remaining = 0; }, s => { s.macRequired = true; }, s => { s.range.from = 1; }, s => { s.checkedAt = new Date(Date.now() - 600001).toISOString(); }, s => { s.phase = 'completed'; }, s => { s.status = 'unavailable'; }]) {
    const source = status(); change(source); const { run, state } = fixture(source); await assert.rejects(run()); assert.equal(state.mutations.length, 0);
  }
  assert.throws(() => validateStatus(status(), { ...config, expected: 30 }));
});
test('simulação é sem escrita; destino ou issue divergentes são recusados', async () => {
  const { run, state } = fixture(status(true)); assert.equal((await run(false)).dryRun, true); assert.equal(state.mutations.length, 0);
  await assert.rejects(monitorInpiHistory({ config: { ...config, issue: 999 }, token: 'synthetic' }), /não autorizado/);
  state.issue.body = 'Outro assunto'; await assert.rejects(run(), /inválida/);
});
