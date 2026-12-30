import test from 'node:test';
import assert from 'node:assert/strict';
import bridge from '../workers/inpi-bridge/src/index.js';
import { inpiBackend, inpiSyncHealthy } from '../functions/_shared/inpi-backend.js';
import { onRequestGet as readiness } from '../functions/api/inpi-health.js';

const secret = 'synthetic-backend-token-0123456789';
const request = (path, init = {}) => new Request(`https://private.example.invalid${path}`, { ...init, headers: { authorization: `Bearer ${secret}`, cookie: 'must-not-forward', ...init.headers } });

test('binding privado preserva autenticação e isola destino, headers e resposta', async () => {
  let called = 0;
  const env = { INPI_ORIGIN: { async fetch(url, init) {
    called++;
    assert.equal(url, 'http://marcaflow-inpi.internal/search?q=SOLAR');
    assert.equal(init.headers.authorization, `Bearer ${secret}`);
    assert.equal(init.headers.cookie, undefined);
    assert.equal(init.redirect, 'error');
    return Response.json({ results: [{ number: '123' }] }, { headers: { 'set-cookie': 'must-not-return' } });
  } } };
  const response = await bridge.fetch(request('/search?q=SOLAR'), env);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('set-cookie'), null);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.equal((await response.json()).results[0].number, '123');
  assert.equal(called, 1);
});

test('origem privada recusa falta de credencial, rotas arbitrárias e métodos incorretos', async () => {
  const env = { INPI_ORIGIN: { fetch() { throw Error('não deve chegar à rede'); } } };
  assert.equal((await bridge.fetch(new Request('https://private.example.invalid/health'), env)).status, 401);
  assert.equal((await bridge.fetch(request('/admin'), env)).status, 404);
  assert.equal((await bridge.fetch(request('/search', { method: 'DELETE' }), env)).status, 405);
  assert.equal((await bridge.fetch(request('/search'), {})).status, 503);
});

test('corpo em streaming respeita limite mesmo sem Content-Length', async () => {
  const body = new ReadableStream({ start(c) { c.enqueue(new Uint8Array(524289)); c.close(); } });
  const response = await bridge.fetch(request('/portfolio/analyze', { method: 'POST', body, duplex: 'half' }), { INPI_ORIGIN: { fetch() { throw Error('não encaminhar payload excessivo'); } } });
  assert.equal(response.status, 413);
});

test('falhas do túnel não expõem detalhes privados e redirecionamentos não são seguidos', async () => {
  const broken = await bridge.fetch(request('/health'), { INPI_ORIGIN: { fetch() { throw Error('SECRET-COMPUTER-DETAILS'); } } });
  assert.equal(broken.status, 503);
  assert.equal((await broken.text()).includes('SECRET-COMPUTER-DETAILS'), false);
  const redirect = await bridge.fetch(request('/health'), { INPI_ORIGIN: { fetch: async () => Response.redirect('https://example.invalid/', 302) } });
  assert.equal(redirect.status, 502);
  const failed = await bridge.fetch(request('/ready'), { INPI_ORIGIN: { fetch: async () => Response.json({ error: 'PRIVATE-HOST' }, { status: 502 }) } });
  assert.equal(failed.status, 503);
  assert.equal((await failed.text()).includes('PRIVATE-HOST'), false);
});

test('Pages escolhe binding privado e exige segredo também no caminho HTTPS legado', async () => {
  const env = { INPI_SERVICE_TOKEN: secret, INPI_INDEX: { fetch: async (url, init) => {
    assert.equal(url, 'https://marcaflow-inpi.internal/health');
    assert.equal(init.headers.authorization, `Bearer ${secret}`);
    assert.equal(init.redirect, 'error');
    return Response.json({ ok: true });
  } } };
  assert.equal((await (await inpiBackend(env).fetch('/health')).json()).ok, true);
  await assert.rejects(inpiBackend(env).fetch('//untrusted.invalid'), /Rota/);
  const missing = inpiBackend({ INPI_INDEX_URL: 'https://index.example.invalid' });
  assert.equal(missing.configured, true);
  assert.equal(missing.ready, false);
  await assert.rejects(missing.fetch('/search'), /autenticação/);
});

test('readiness público só informa disponibilidade e edição, sem dados da carteira ou host', async () => {
  const env = { INPI_SERVICE_TOKEN: secret, INPI_INDEX: { fetch: async () => Response.json({ ok: true, totalProcesses: 123, lastRpi: '3000', instanceId: 'PRIVATE-HOST', portfolio: 'PRIVATE-PORTFOLIO' }) } };
  const response = await readiness({ env });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { status: 'ok', configured: true, lastRpi: '3000', coverage: 'imported-editions-only' });
  env.INPI_INDEX.fetch = async () => Response.json({ ok: false, totalProcesses: 123 });
  assert.equal((await readiness({ env })).status, 503);
  env.INPI_INDEX.fetch = async () => Response.json({ error: 'Wrong service token' }, { status: 401 });
  assert.equal((await readiness({ env })).status, 503);
  env.INPI_INDEX.fetch = async () => { throw Error('PRIVATE-HOST'); };
  assert.deepEqual(await (await readiness({ env })).json(), { status: 'unavailable', configured: true });
});

test('readiness detecta falha ou atraso do atualizador mesmo com catálogo preenchido', async () => {
  const now = Date.now();
  for (const scheduler of [
    { enabled: true, lastSuccessAt: new Date(now).toISOString(), lastError: 'falha' },
    { enabled: true, lastSuccessAt: new Date(now - 7200001).toISOString(), lastError: '' },
    { enabled: true, lastSuccessAt: '', lastError: '' }
  ]) {
    assert.equal(inpiSyncHealthy({ scheduler }, now), false);
    const env = { INPI_SERVICE_TOKEN: secret, INPI_INDEX: { fetch: async () => Response.json({ ok: true, totalProcesses: 123, lastRpi: '3000', scheduler }) } };
    assert.equal((await readiness({ env })).status, 503);
  }
  assert.equal(inpiSyncHealthy({ scheduler: { enabled: true, lastSuccessAt: new Date(now - 1800000).toISOString(), lastError: '' } }, now), true);
});

test('o aviso de 80% é agregado, não indica indisponibilidade e ignora o orçamento de ontem', async () => {
  const budget = {day:new Date().toISOString().slice(0,10),rows:12,operations:{portfolio:79}};
  const health = {ok:true,totalProcesses:100,writeBudget:budget,costLimits:{dailyWrites:60000,dailyOperations:{portfolio:100}}};
  const env = { INPI_SERVICE_TOKEN:secret, INPI_INDEX:{fetch:async()=>Response.json(health)} };
  const check=async()=> (await readiness({env})).headers.get('x-catalog-budget');
  assert.equal(await check(),null);
  budget.operations.portfolio++;
  const res=await readiness({env});
  assert.equal(res.status,200);
  assert.equal(res.headers.get('x-catalog-budget'),'near-limit');
  assert.doesNotMatch(await res.text(),/portfolio|budget|operations/);
  budget.operations.portfolio=0;
  budget.rows=48000;
  assert.equal(await check(),'near-limit');
  budget.day='2000-01-01';
  assert.equal(await check(),null);
  health.storage={bytes:600000000,historicalCeilingBytes:750000000};
  assert.equal(await check(),'near-limit');
});
