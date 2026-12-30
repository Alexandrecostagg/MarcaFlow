import test from 'node:test';
import assert from 'node:assert/strict';
import { monitorProduction } from '../scripts/monitor-production.js';
const fixtures = {
  '/': ['<title>MarcaFlow | Gestão INPI</title>', 200],
  '/api/health': [JSON.stringify({ status: 'ok' }), 200],
  '/api/inpi-health': [JSON.stringify({ status: 'ok' }), 200],
  '/build-info.json': [JSON.stringify({ version: '2.0.0', commit: 'a'.repeat(40), sourceHash: 'b'.repeat(64) }), 200],
  '/api/agent': ['{}', 401]
};
function fake(changes = {}) {
  return async (url, options) => {
    assert.equal(new URL(url).origin, 'https://marcaflow.pages.dev');
    assert.equal(options.redirect, 'error');
    const path = new URL(url).pathname;
    if (path === '/api/agent') { assert.equal(options.method, 'POST'); assert.equal(options.body, '{}'); }
    const fixture = changes[path] || fixtures[path];
    if (fixture instanceof Error) throw fixture;
    return new Response(fixture[0], { status: fixture[1] });
  };
}
test('monitor valida site, liveness, metadados e rejeição sem login', async () => {
  const result = await monitorProduction({ fetchImpl: fake() });
  assert.equal(result.ok, true); assert.equal(result.checks.length, 5);
});
test('falha HTTP e metadados corrompidos são detectados sem expor a resposta', async () => {
  const result = await monitorProduction({ fetchImpl: fake({ '/': ['SEGREDO-SINTETICO', 503], '/build-info.json': ['{}', 200] }) });
  assert.equal(result.ok, false);
  assert.equal(result.checks.filter(check => !check.ok).length, 2);
  assert.equal(JSON.stringify(result).includes('SEGREDO-SINTETICO'), false);
});
test('timeout, erro de rede e JSON inválido falham de forma independente', async () => {
  const result = await monitorProduction({ fetchImpl: fake({ '/': new DOMException('não registrar', 'TimeoutError'), '/api/health': ['invalid', 200], '/api/agent': new TypeError('não registrar') }) });
  assert.equal(result.ok, false);
  assert.equal(result.checks.find(check => check.name === 'site').reason, 'timeout');
  assert.equal(result.checks.filter(check => !check.ok).length, 3);
  assert.equal(JSON.stringify(result).includes('não registrar'), false);
});

test('avisa sobre orçamento interno sem publicar saldos ou reprovar a saúde',async()=>{
  const fetchImpl=async(url,options)=>{
    const response=await fake()(url,options);
    if(url.endsWith('/api/inpi-health'))response.headers.set('x-catalog-budget','near-limit');
    return response;
  };
  const result=await monitorProduction({fetchImpl});
  assert.equal(result.ok,true);
  assert.deepEqual(result.checks.filter(c=>c.warning).map(c=>c.warning),['catalog-budget-80']);
});
