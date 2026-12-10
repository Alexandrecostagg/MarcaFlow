import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, createSign } from 'node:crypto';
import { onRequestPost } from '../functions/api/agent.js';
const keys = generateKeyPairSync('rsa', { modulusLength: 2048 });
const jwk = keys.publicKey.export({ format: 'jwk' }); jwk.kid = 'test';
const now = Math.floor(Date.now() / 1000);
function token(claims = {}, header = {}) {
  const parts = [Buffer.from(JSON.stringify({ alg: 'RS256', kid: 'test', ...header })).toString('base64url'), Buffer.from(JSON.stringify({ sub: 'synthetic-user', aud: 'marcaflow-inpi', iss: 'https://securetoken.google.com/marcaflow-inpi', iat: now - 10, exp: now + 300, ...claims })).toString('base64url')];
  parts.push(createSign('RSA-SHA256').update(parts.join('.')).sign(keys.privateKey).toString('base64url'));
  return parts.join('.');
}
const originalFetch = globalThis.fetch;
test.after(() => { globalThis.fetch = originalFetch; });
let deepseekHandler = null;
globalThis.fetch = async (url, init) => {
  if (url === 'https://api.deepseek.com/chat/completions' && deepseekHandler) return deepseekHandler(init);
  assert.equal(url, 'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com');
  return new Response(JSON.stringify({ keys: [jwk] }));
};
async function request(body, bearer = token(), headers = {}, env = {}) {
  return onRequestPost({ request: new Request('https://example.invalid/api/agent', { method: 'POST', headers: { ...(bearer ? { authorization: `Bearer ${bearer}` } : {}), ...headers }, body }), env });
}
test('agente exige assinatura válida, algoritmo permitido e datas numéricas', async () => {
  for (const bearer of ['', token({ exp: now - 1 }), token({ exp: null }), token({ iat: 'ontem' }), token({}, { alg: 'none' }), token({ aud: 'outro-projeto' })]) assert.equal((await request('{"question":"teste"}', bearer)).status, 401);
  const valid = token(); const parts = valid.split('.'); parts[1] = Buffer.from(JSON.stringify({ sub: 'forged' })).toString('base64url');
  assert.equal((await request('{"question":"teste"}', parts.join('.'))).status, 401);
});
test('payload é limitado pelos bytes reais mesmo sem Content-Length', async () => {
  assert.equal((await request(JSON.stringify({ question: 'x'.repeat(13000) }))).status, 413);
  assert.equal((await request('null')).status, 400);
  assert.equal((await request('[]')).status, 400);
  assert.equal((await request('{invalid')).status, 400);
});
test('ausência de configuração de IA gera fallback explícito, sem chamar o provedor', async () => {
  const response = await request('{"question":"Qual o próximo passo?"}');
  assert.equal(response.status, 503); assert.equal((await response.json()).fallback, true);
  assert.equal(response.headers.get('cache-control'), 'no-store');
});
test('sanitização do agente preserva letras n e r e remove caracteres de controle', async t => {
  let capturedBody = null;
  deepseekHandler = async init => {
    capturedBody = JSON.parse(init.body);
    return new Response(JSON.stringify({ choices: [{ message: { content: 'Resposta sintética' } }] }), { headers: { 'content-type': 'application/json' } });
  };
  t.after(() => { deepseekHandler = null; });
  const response = await request(
    JSON.stringify({
      question: 'Como renovar marca nova?\nDetalhes\u0000\u007F',
      process: { brand: 'AURORA NORTE\r\n', nextAction: 'Responder exigência' }
    }),
    token(),
    {},
    { DEEPSEEK_API_KEY: 'synthetic-key' }
  );
  assert.equal(response.status, 200);
  const userMessage = capturedBody.messages[1].content;
  assert.match(userMessage, /Como renovar marca nova\? Detalhes/);
  assert.match(userMessage, /Marca: AURORA NORTE/);
  assert.match(userMessage, /Proxima acao: Responder exigência/);
  assert.equal(/[\u0000-\u001F\u007F]/.test(userMessage.replace(/\n/g, '')), false);
});
test('base de conhecimento do agente recupera regras do ia-Marcas', async () => {
  const response = await request(JSON.stringify({ question: 'Como funciona a GRU e processo por classe no ia-Marcas?' }));
  assert.equal(response.status, 503);
  const body = await response.json();
  assert.ok(body.sources.some(source => source.id === 'inpi-ia-marcas-2026'));
});
