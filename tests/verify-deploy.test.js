import test from 'node:test';
import assert from 'node:assert/strict';
import { verifyDeploy } from '../scripts/verify-deploy.js';

test('verifyDeploy tolera propagação inicial do build-info e confirma versão publicada', async () => {
  const expected = { commit: 'abcdef1234567', sourceHash: 'hash-novo' };
  let buildCalls = 0;
  const fetchImpl = async url => {
    const path = new URL(url).pathname;
    if (path === '/') return new Response('<html></html>', { status: 200 });
    if (path === '/api/health' || path === '/api/inpi-health') return new Response(JSON.stringify({ status: 'ok' }), { status: 200 });
    if (path === '/build-info.json') {
      buildCalls += 1;
      const body = buildCalls < 3 ? { commit: 'antigo', sourceHash: 'hash-antigo' } : expected;
      return new Response(JSON.stringify(body), { status: 200 });
    }
    throw new Error(`Rota inesperada: ${path}`);
  };
  await verifyDeploy('https://example.invalid', expected, { retries: 4, delayMs: 1, fetchImpl });
  assert.equal(buildCalls, 3);
});

test('verifyDeploy falha após esgotar tentativas com build divergente', async () => {
  const expected = { commit: 'abcdef1234567', sourceHash: 'hash-novo' };
  const fetchImpl = async url => {
    const path = new URL(url).pathname;
    if (path === '/') return new Response('<html></html>', { status: 200 });
    if (path === '/api/health' || path === '/api/inpi-health') return new Response(JSON.stringify({ status: 'ok' }), { status: 200 });
    return new Response(JSON.stringify({ commit: 'antigo', sourceHash: 'hash-antigo' }), { status: 200 });
  };
  await assert.rejects(
    verifyDeploy('https://example.invalid', expected, { retries: 2, delayMs: 1, fetchImpl }),
    /difere do build validado/
  );
});

test('publicação não é confirmada com o índice INPI indisponível', async () => {
  const fetchImpl = async url => new Response(JSON.stringify({ status: new URL(url).pathname === '/api/inpi-health' ? 'unavailable' : 'ok' }), { status: 200 });
  await assert.rejects(verifyDeploy('https://example.invalid', { commit: 'synthetic', sourceHash: 'synthetic' }, { retries: 1, fetchImpl }), /índice INPI/);
});
