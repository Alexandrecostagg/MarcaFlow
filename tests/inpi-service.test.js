import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, createSign } from 'node:crypto';
import { onRequestGet as searchGet, onRequestPost as searchPost } from '../functions/api/inpi-search.js';
import { onRequestGet as monitorGet, onRequestPost as monitorPost } from '../functions/api/inpi-monitor.js';
import { onRequestPost as comparePost } from '../functions/api/inpi-compare.js';

const keys = generateKeyPairSync('rsa', { modulusLength: 2048 });
const jwk = keys.publicKey.export({ format: 'jwk' });
jwk.kid = 'test-inpi';
const now = Math.floor(Date.now() / 1000);

function token(claims = {}, header = {}) {
  const parts = [
    Buffer.from(JSON.stringify({ alg: 'RS256', kid: 'test-inpi', ...header })).toString('base64url'),
    Buffer.from(JSON.stringify({ sub: 'synthetic-inpi-user', aud: 'marcaflow-inpi', iss: 'https://securetoken.google.com/marcaflow-inpi', iat: now - 10, exp: now + 300, ...claims })).toString('base64url')
  ];
  parts.push(createSign('RSA-SHA256').update(parts.join('.')).sign(keys.privateKey).toString('base64url'));
  return parts.join('.');
}

const originalFetch = globalThis.fetch;
test.after(() => { globalThis.fetch = originalFetch; });

let backendMock = null;
globalThis.fetch = async (url, init) => {
  if (url === 'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com') {
    return new Response(JSON.stringify({ keys: [jwk] }));
  }
  if (backendMock && String(url).startsWith('https://inpi-index.example.invalid')) {
    return backendMock(String(url), init);
  }
  throw new Error(`Unexpected fetch URL: ${url}`);
};

test('API aceita CNPJ exato e paginação autenticada, rejeita DV errado e consulta mista', async () => {
  const captured = [];
  const env = { INPI_SERVICE_TOKEN: 'private-token', INPI_INDEX: { async fetch(url,init) { captured.push({url:new URL(url),body:JSON.parse(init.body)}); return Response.json({ results: [], document: '12ABC34501DE35', completePortfolio: false }); } } };
  const request = body => searchPost({ request: new Request('https://example.invalid/api/inpi-search', { method: 'POST', headers: { authorization: `Bearer ${token()}` }, body: JSON.stringify(body) }), env });
  assert.equal((await request({ cnpj: '12.ABC.345/01DE-35', after: '900000001' })).status, 200);
  assert.equal(captured[0].url.pathname,'/owners/lookup');assert.equal(captured[0].body.cnpj,'12ABC34501DE35');assert.equal(captured[0].body.after,'900000001');
  assert.equal((await request({ cnpj: '12ABC34501DE34' })).status, 400);
  assert.equal((await request({ cnpj: '12ABC34501DE35', brand: 'MARCA' })).status, 400);
  assert.equal((await request({ cnpj: '12ABC34501DE35', after: 'invalid' })).status, 400);
  assert.equal(captured.length, 1);
});

test('comparação exige sessão válida, dois documentos distintos e encaminha somente campos permitidos',async()=>{
  let sent;
  const env={INPI_SERVICE_TOKEN:'synthetic',INPI_INDEX:{async fetch(url,init){sent=JSON.parse(init.body);assert.equal(new URL(url).pathname,sent.action?'/owners/report':'/owners/compare');return Response.json({aiUsed:false});}}};
  const request=(body,bearer)=>comparePost({request:new Request('https://example.invalid/api/inpi-compare',{method:'POST',headers:{'content-type':'application/json',...(bearer?{authorization:`Bearer ${bearer}`}:{})},body:JSON.stringify(body)}),env});
  const input={documents:['12ABC34501DE35','11222333000181'],focus:'MARCA',context:'Evidência de uso',privateField:'omit'};
  assert.equal((await request(input)).status,401);assert.equal((await request(input,token())).status,200);assert.equal(sent.privateField,undefined);assert.equal(sent.context,'Evidência de uso');
  const three=[...input.documents,'11444777000161'];
  assert.equal((await request({action:'generate',uid:'spoofed',documents:three},token())).status,200);
  assert.deepEqual(sent.documents,three);assert.ok(sent.uid&&sent.uid!=='spoofed');
  assert.equal((await request({action:'latest'},null)).status,401);
  assert.equal((await request({documents:[...three,'11.222.333/0001-81']},token())).status,400);
  assert.equal((await request({documents:[input.documents[0],input.documents[0]]},token())).status,400);
});

test('inpi-search e inpi-monitor exigem Firebase JWT válido', async () => {
  assert.equal((await searchGet({ request: new Request('https://example.invalid/api/inpi-search?q=AURORA'), env: {} })).status, 401);
  assert.equal((await searchPost({ request: new Request('https://example.invalid/api/inpi-search', { method: 'POST', body: '{"brand":"AURORA"}' }), env: {} })).status, 401);
  assert.equal((await monitorGet({ request: new Request('https://example.invalid/api/inpi-monitor'), env: {} })).status, 401);
  assert.equal((await monitorPost({ request: new Request('https://example.invalid/api/inpi-monitor', { method: 'POST', body: '{"processes":[]}' }), env: {} })).status, 401);
});

test('ausência de INPI_INDEX_URL retorna estado explícito e fallback seguro', async () => {
  const bearer = token();
  const sRes = await searchPost({
    request: new Request('https://example.invalid/api/inpi-search', { method: 'POST', headers: { authorization: `Bearer ${bearer}` }, body: '{"brand":"AURORA","classes":["35"]}' }),
    env: {}
  });
  assert.equal(sRes.status, 503);
  assert.equal((await sRes.json()).fallback, true);

  const mGet = await monitorGet({ request: new Request('https://example.invalid/api/inpi-monitor', { headers: { authorization: `Bearer ${bearer}` } }), env: {} });
  assert.equal(mGet.status, 200);
  assert.deepEqual(await mGet.json(), { configured: false, ok: false, fallback: true });

  const mPost = await monitorPost({
    request: new Request('https://example.invalid/api/inpi-monitor', { method: 'POST', headers: { authorization: `Bearer ${bearer}` }, body: '{"processes":[]}' }),
    env: {}
  });
  assert.equal(mPost.status, 503);
  assert.equal((await mPost.json()).fallback, true);
});

test('inpi-search e inpi-monitor encaminham consultas autenticadas para INPI_INDEX_URL com INPI_SERVICE_TOKEN e sanitizam carteira', async t => {
  const captured = [];
  backendMock = async (url, init) => {
    captured.push({ url, init });
    if (url.includes('/search?')) {
      return new Response(JSON.stringify({ lastRpi: '2999', results: [{ number: '930000123', brand: 'AURORA', classes: ['35'], holders: 'TITULAR X' }] }), { status: 200 });
    }
    return new Response(JSON.stringify({ rpi: '2999', publicationDate: '2026-12-11', movements: [], collisions: [], aiAnalysis: { summary: 'Ok', fallback: false } }), { status: 200 });
  };
  t.after(() => { backendMock = null; });

  const bearer = token();
  const env = { INPI_INDEX_URL: 'https://inpi-index.example.invalid/', INPI_SERVICE_TOKEN: 'backend-secret' };

  const searchRes = await searchPost({
    request: new Request('https://example.invalid/api/inpi-search', { method: 'POST', headers: { authorization: `Bearer ${bearer}` }, body: JSON.stringify({ brand: 'AURORA\n', classes: ['35'], limit: 15 }) }),
    env
  });
  assert.equal(searchRes.status, 200);
  const searchJson = await searchRes.json();
  assert.equal(searchJson.fallback, false);
  assert.equal(searchJson.results[0].number, '930000123');
  assert.equal(captured[0].init.headers.authorization, 'Bearer backend-secret');
  assert.match(captured[0].url, /q=AURORA/);

  const monRes = await monitorPost({
    request: new Request('https://example.invalid/api/inpi-monitor', {
      method: 'POST',
      headers: { authorization: `Bearer ${bearer}` },
      body: JSON.stringify({ processes: [{ id: 'p1', number: '930.000-123', brand: 'AURORA<script>x</script>', classes: '35', cpfSecreto: '000.000.000-00' }] })
    }),
    env
  });
  assert.equal(monRes.status, 200);
  const sentBody = JSON.parse(captured[1].init.body);
  assert.equal(sentBody.processes[0].number, '930000123');
  assert.equal(sentBody.processes[0].brand, 'AURORA');
  assert.equal(sentBody.processes[0].cpfSecreto, undefined);
});

test('Firebase JWT é validado antes da chamada ao binding privado e a busca usa o token do serviço', async () => {
  let called = 0;
  const env = { INPI_SERVICE_TOKEN: 'private-token', INPI_INDEX: { async fetch(url, init) {
    called++;
    assert.equal(new URL(url).hostname, 'marcaflow-inpi.internal');
    assert.equal(init.headers.authorization, 'Bearer private-token');
    return Response.json({ lastRpi: '3000', results: [] });
  } } };
  assert.equal((await searchGet({ request: new Request('https://example.invalid/api/inpi-search?q=AURORA'), env })).status, 401);
  assert.equal(called, 0);
  assert.equal((await searchGet({ request: new Request('https://example.invalid/api/inpi-search?q=AURORA', { headers: { authorization: `Bearer ${token()}` } }), env })).status, 200);
  assert.equal(called, 1);
});

test('a central usa apenas o UID do token e mantém a resposta privada',async()=>{
  const {onRequestPost}=await import('../functions/api/inpi-watches.js');
  let sent;
  const env={INPI_SERVICE_TOKEN:'synthetic',INPI_INDEX:{async fetch(url,init){
    assert.equal(new URL(url).pathname,'/watches');
    sent=JSON.parse(init.body);return Response.json({watches:[]});
  }}};
  const request=(payload,bearer)=>onRequestPost({request:new Request('https://example.invalid/api/inpi-watches',{
    method:'POST',headers:bearer?{authorization:'Bearer '+bearer}:{},body:JSON.stringify(payload)
  }),env});
  assert.equal((await request({action:'list'})).status,401);
  const bearer=token({sub:'user-watch'});
  assert.equal((await request({action:'raw'},bearer)).status,400);
  const res=await request({action:'create',uid:'intruder',brand:'Teste',documents:['private'],events:['fake']},bearer);
  assert.equal(res.status,200);assert.equal(res.headers.get('cache-control'),'private, no-store');
  assert.deepEqual(sent,{action:'create',uid:'user-watch',brand:'Teste'});
});
