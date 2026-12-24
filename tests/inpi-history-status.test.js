import test from 'node:test';
import assert from 'node:assert/strict';
import { onRequestGet } from '../functions/api/inpi-history.js';

const fixture = () => ({ ok: true, hosting: 'cloudflare-sqlite', macRequired: false, totalProcesses: 352440,
  scheduler: { enabled: true, lastSuccessAt: new Date().toISOString(), lastError: '' },
  history: { status: 'paused-budget', remaining: 19, updatedAt: '2026-12-24T14:19:00Z', nextRunAt: '2026-12-25T00:01:00Z', recoveryBookmark: 'PRIVATE-BOOKMARK',
    range: { from: 2890, to: 2920, expected: 31, imported: 12, missing: Array.from({ length: 19 }, (_, i) => 2892 + i) } },
  secret: 'PRIVATE-SECRET', records: [{ brand: 'PRIVATE-CUSTOMER' }] });
const call = health => onRequestGet({ env: { INPI_SERVICE_TOKEN: 'synthetic-service-token-0123456789', INPI_INDEX: { fetch: async () => Response.json(health) } } });

test('progresso público permite acompanhamento sem login e só expõe agregados aprovados', async () => {
  const response = await call(fixture()); assert.equal(response.status, 200); assert.equal(response.headers.get('cache-control'), 'no-store');
  const result = await response.json();
  assert.deepEqual(result.range, { from: 2890, to: 2920, expected: 31, imported: 12, remaining: 19 });
  assert.equal(result.completed, false); assert.equal(result.phase, 'paused-budget'); assert.equal(result.macRequired, false);
  assert.equal(JSON.stringify(result).includes('PRIVATE'), false); assert.equal('missing' in result.range, false);
});
test('conclusão exige confirmação do plano e cobertura integral coerente', async () => {
  const health = fixture(); health.history.remaining = 0; health.history.range.imported = 31; health.history.range.missing = [];
  assert.equal((await (await call(health)).json()).completed, false);
  health.history.status = 'completed'; assert.equal((await (await call(health)).json()).completed, true);
  health.history.range.imported = 30; assert.equal((await call(health)).status, 503);
});
test('estado inconsistente, desatualizado ou origem indisponível não declara conclusão', async () => {
  for (const change of [
    h => { h.history.status = 'completed'; }, h => { h.history.range.missing[0] = 9999; },
    h => { h.history.range.missing[0] = h.history.range.missing[1]; }, h => { h.history.remaining--; },
    h => { h.scheduler.lastError = 'PRIVATE-ERROR'; }, h => { h.scheduler.lastSuccessAt = new Date(Date.now() - 7200001).toISOString(); },
    h => { h.macRequired = true; }, h => { h.history = null; }
  ]) { const health = fixture(); change(health); const response = await call(health); assert.equal(response.status, 503); assert.deepEqual(await response.json(), { status: 'unavailable', completed: false }); }
  assert.equal((await onRequestGet({ env: {} })).status, 503);
});
