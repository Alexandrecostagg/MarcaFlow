import test from 'node:test';
import assert from 'node:assert/strict';
import { checkCiStatus, requiredChecks } from '../scripts/check-ci-status.js';

const options = { repository: 'example/MarcaFlow', sha: 'a'.repeat(40), token: 'synthetic-read-token' };
const completed = requiredChecks.map((name, id) => ({ id, name, status: 'completed', conclusion: 'success', app: { slug: 'github-actions' } }));
const fake = runs => async (url, request) => {
  assert.equal(new URL(url).hostname, 'api.github.com');
  assert.equal(request.redirect, 'error');
  return Response.json({ check_runs: runs });
};

test('monitor exige os quatro checks da versão atual e não aceita apenas liveness', async () => {
  assert.equal((await checkCiStatus({ ...options, fetchImpl: fake(completed) })).ok, true);
  const result = await checkCiStatus({ ...options, fetchImpl: fake([{ ...completed[0], name: 'public-endpoints' }]) });
  assert.equal(result.ok, false);
  assert.ok(result.checks.every(check => check.status === 'missing'));
  assert.equal(JSON.stringify(result).includes(options.token), false);
});

test('falha, execução pendente e check de outro aplicativo não são aprovação', async () => {
  for (const change of [{ conclusion: 'failure' }, { status: 'in_progress', conclusion: null }, { app: { slug: 'other' } }]) {
    const runs = completed.map((run, index) => index ? run : { ...run, ...change });
    assert.equal((await checkCiStatus({ ...options, fetchImpl: fake(runs) })).ok, false);
  }
  assert.equal((await checkCiStatus({ ...options, fetchImpl: fake([...completed, { ...completed[0], id: 99, conclusion: 'failure' }]) })).ok, false);
});

test('checks são paginados e erro de permissão interrompe a verificação', async () => {
  let page = 0;
  const result = await checkCiStatus({ ...options, fetchImpl: async () => Response.json({ check_runs: ++page === 1
    ? Array.from({ length: 100 }, (_, id) => ({ id, name: 'public-endpoints' })) : completed }) });
  assert.equal(result.ok, true);
  assert.equal(page, 2);
  await assert.rejects(checkCiStatus({ ...options, fetchImpl: async () => new Response('', { status: 403 }) }), /HTTP 403/);
});
