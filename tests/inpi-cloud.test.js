import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { build } from 'esbuild';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { zipSync, strToU8 } from 'fflate';
import { phonetic, collision, normalize, splitPack } from '../workers/inpi-cloud/src/domain.js';
import { downloadEdition, rpiParser, editionFromPortal } from '../workers/inpi-cloud/src/rpi.js';

const secret = 'synthetic-cloud-service-token-0123456789';
const record = (number, brand, overrides = {}) => ({ number, brand, brand_norm: normalize(brand), phonetic: phonetic(brand), classes: '35', holders: 'Titular sintético', attorney: '', presentation: 'Nominativa', last_rpi: '2999', last_publication_date: '2026-12-22', last_dispatch_code: 'IPAS009', last_dispatch_name: 'Publicação de pedido de registro para oposição', complementary_text: '', history: [{ rpi: '2999', publication_date: '2026-12-22', dispatch_code: 'IPAS009', dispatch_name: 'Publicação de pedido de registro para oposição', complementary_text: '' }], ...overrides });
const sample = number => `<?xml version="1.0" encoding="UTF-8"?><revista numero="${number}" data="29/12/2026"><processo numero="900200001"><marca apresentacao="Nominativa"><nome>Solar Café</nome></marca><lista-classe-nice><classe-nice codigo="35"/></lista-classe-nice><titulares><titular nome-razao-social="Titular Oficial"/></titulares><procurador>Procurador Público</procurador><despachos><despacho codigo="IPAS009" nome="Publicação de pedido de registro para oposição"><texto-complementar>Texto oficial</texto-complementar></despacho></despachos></processo></revista>`;
const bundled = await build({ entryPoints: ['workers/inpi-cloud/src/index.js'], bundle: true, write: false, format: 'esm', platform: 'neutral', mainFields: ['browser', 'module', 'main'], external: ['node:crypto', 'cloudflare:workers'] });
const alarmBundle = await build({ stdin: { contents: "import {InpiCatalog as Base} from './workers/inpi-cloud/src/index.js'; export {default} from './workers/inpi-cloud/src/index.js'; export class FastCatalog extends Base {async ensureAlarm(){return super.ensureAlarm(5);}}", resolveDir: process.cwd() }, bundle: true, write: false, format: 'esm', platform: 'neutral', mainFields: ['browser', 'module', 'main'], external: ['node:crypto', 'cloudflare:workers'] });
function manifest(groups) {
  const raw = JSON.stringify({ groups });
  return { raw, value: { generation: createHash('sha256').update(raw).digest('hex'), packs: groups.length, parts: [{ file: '0000.json', sha256: createHash('sha256').update(raw).digest('hex') }], status: { totalProcesses: groups.reduce((n, g) => n + g.records.length, 0), lastRpi: '2999', editionsCount: 1, coverage: 'imported-editions-only', editions: [{ rpi: '2999', publication_date: '2026-12-22', total_processes: 3, source_sha256: 'synthetic' }] } } };
}
async function create(t, outboundService, fastAlarm = false) {
  const mf = new Miniflare(convertV4MiniflareOptions({ modules: true, script: (fastAlarm ? alarmBundle : bundled).outputFiles[0].text, compatibilityDate: '2026-12-01', compatibilityFlags: ['nodejs_compat'], durableObjects: { CATALOG: { className: fastAlarm ? 'FastCatalog' : 'InpiCatalog', useSQLite: true } }, bindings: { INPI_SERVICE_TOKEN: secret }, ...(outboundService ? { outboundService } : {}) }));
  t.after(() => mf.dispose());
  const call = (route, body, auth = secret) => mf.dispatchFetch('https://private.invalid' + route, { method: body === undefined ? 'GET' : 'POST', headers: { authorization: `Bearer ${auth}`, 'content-type': 'application/json' }, ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }) });
  return { mf, call };
}
async function seed(call, groups) {
  const m = manifest(groups);
  assert.equal((await call('/bootstrap/begin', m.value)).status, 200);
  const upload = await call(`/bootstrap/part?generation=${m.value.generation}&part=0`, m.raw);
  assert.equal(upload.status, 200, await upload.clone().text());
  const sealed = await call(`/bootstrap/seal?generation=${m.value.generation}`, {});
  assert.equal(sealed.status, 200, await sealed.clone().text());
  return m;
}

test('catálogo SQLite real: autenticação, importação íntegra, busca e análise preservam registros individuais', async t => {
  const { call, mf } = await create(t);
  assert.equal((await call('/ready', undefined, 'wrong')).status, 401);
  assert.equal((await call('/ready')).status, 503);
  const groups = [{ prefix: '900', records: [record('900000001', 'SOLAR'), record('900000002', 'SOLARIS'), record('900000003', 'Outra Marca')] }];
  groups[0].records[0].history.unshift({ ...groups[0].records[0].history[0], rpi: '2998', publication_date: '2026-12-15' });
  const m = await seed(call, groups);
  const health = await (await call('/ready')).json();
  assert.equal(health.macRequired, false); assert.equal(health.totalProcesses, 3); assert.ok(health.writeBudget.rows < 100);
  assert.equal((await call('/bootstrap/begin', m.value)).status, 409);
  const exact = await (await call('/search?number=900000002')).json(); assert.equal(exact.results[0].brand, 'SOLARIS');
  const text = await (await call('/search?q=SOLAR&classes=25')).json();
  assert.deepEqual(new Set(text.results.map(r => r.number)), new Set(['900000001', '900000002']));
  assert.equal(text.results.some(r => r.brand === 'Outra Marca'), false); // FTS seleciona o bloco, não torna todos os registros correspondentes.
  const proc = await (await call('/process/900000001')).json(); assert.equal(proc.dispatches.length, 2); assert.equal(proc.dispatches[0].rpi, '2999');
  await mf.unsafeEvictDurableObject('', 'InpiCatalog', { name: 'catalog-v1' });
  assert.equal((await (await call('/ready')).json()).totalProcesses, 3);
  assert.equal((await call('/process/999999999')).status, 404);
  const analysis = await (await call('/portfolio/analyze', { processes: [{ id: 'p1', number: '900000001', brand: 'SOLAR', classes: '35' }] })).json();
  assert.equal(analysis.movements.length, 1); assert.equal(analysis.movements[0].legalDeadline, '2027-02-20');
  assert.equal(analysis.collisions[0].candidateNumber, '900000002'); assert.equal(analysis.aiAnalysis.model, 'deterministic');
});

test('bootstrap rejeita checksum e ordem incorretos; falhas não publicam base parcial', async t => {
  const { call } = await create(t), groups = [{ prefix: '900', records: [record('900000001', 'Solar')] }], m = manifest(groups);
  await call('/bootstrap/begin', m.value);
  assert.equal((await call(`/bootstrap/part?generation=${m.value.generation}&part=0`, '{"groups":[]}')).status, 400);
  assert.equal((await call(`/bootstrap/seal?generation=${m.value.generation}`, {})).status, 409);
  assert.equal((await call('/ready')).status, 503);
  const first = await call(`/bootstrap/part?generation=${m.value.generation}&part=0`, m.raw); assert.equal(first.status, 200);
  const replay = await (await call(`/bootstrap/part?generation=${m.value.generation}&part=0`, m.raw)).json(); assert.equal(replay.replayed, true);
  await call(`/bootstrap/seal?generation=${m.value.generation}`, {});
  assert.equal((await (await call('/ready')).json()).totalProcesses, 1);
});

test('blocos sobrepostos são rejeitados sem publicar nem avançar a importação', async t => {
  const { call } = await create(t);
  const a = manifest([{ prefix: '900', records: [record('900000001', 'Solar')] }]);
  const b = manifest([{ prefix: '9001', records: [record('900100001', 'Outra')] }]);
  const value = { ...a.value, packs: 2, parts: [...a.value.parts, ...b.value.parts], status: { ...a.value.status, totalProcesses: 2 } };
  await call('/bootstrap/begin', value);
  assert.equal((await call(`/bootstrap/part?generation=${value.generation}&part=0`, a.raw)).status, 200);
  assert.equal((await call(`/bootstrap/part?generation=${value.generation}&part=1`, b.raw)).status, 400);
  assert.equal((await call(`/bootstrap/seal?generation=${value.generation}`, {})).status, 409);
  assert.equal((await call('/ready')).status, 503);
});

test('sincronização real com ZIP/XML sintético é atômica e não sobrepõe prefixos existentes', async t => {
  let wrong = true;
  const { call } = await create(t, async request => {
    const url = new URL(request.url);
    if (url.pathname === '/rpi/') return new Response('<a href="/txt/RM3000.zip">RPI</a>');
    return new Response(zipSync({ 'RM3000.xml': strToU8(sample(wrong ? 3001 : 3000)) }));
  });
  await seed(call, [{ prefix: '9001', records: [record('900100001', 'Marca Existente')] }]);
  assert.equal((await call('/rpi/sync', {})).status, 503);
  assert.equal((await (await call('/ready')).json()).lastRpi, '2999');
  wrong = false;
  const sync = await call('/rpi/sync', {}); assert.equal(sync.status, 200, await sync.clone().text());
  const health = await (await call('/ready')).json(); assert.equal(health.lastRpi, '3000'); assert.equal(health.totalProcesses, 2);
  assert.equal((await (await call('/search?number=900200001')).json()).results[0].brand, 'Solar Café');
  assert.equal((await (await call('/search?number=900100001')).json()).results[0].brand, 'Marca Existente');
  const again = await (await call('/rpi/sync', {})).json(); assert.equal(again.throttled, true); assert.equal(again.totalProcesses, 2);
});

test('parser streaming: edição/data, titular, classes, despacho e limites de XML/ZIP', async () => {
  const parser = rpiParser(3000), xml = sample(3000);
  for (let i = 0; i < xml.length; i += 13) parser.write(xml.slice(i, i + 13));
  const result = parser.close(); assert.equal(result.records[0].brand, 'Solar Café'); assert.equal(result.records[0].dispatches[0].complementaryText, 'Texto oficial'); assert.deepEqual(result.records[0].classes, ['35']);
  assert.throws(() => rpiParser(3000).write(sample(3001)), /Edição/);
  assert.throws(() => rpiParser(3000).write(sample(3000).replace('29/12/2026', '31/02/2026')), /Data/);
  assert.throws(() => rpiParser(3000).write('<!DOCTYPE revista [<!ENTITY x "x">]>' + sample(3000)), /DTD/);
  const nested = rpiParser(3000);
  nested.write(sample(3000).replace('<procurador>Procurador Público</procurador>', '').replace('<texto-complementar>', '<protocolo><procurador>Representante do protocolo</procurador></protocolo><texto-complementar>'));
  assert.equal(nested.close().records[0].attorney, '');
  const first = rpiParser(3000);
  first.write(sample(3000).replace('<despachos>', '<procurador>Outro representante</procurador><despachos>'));
  assert.equal(first.close().records[0].attorney, 'Procurador Público');
  const fallback = rpiParser(3000);
  fallback.write(sample(3000).replace('<processo numero="900200001">', '<processo numero="900200001" nome="Marca do atributo">').replace('<nome>Solar Café</nome>', ''));
  assert.equal(fallback.close().records[0].brand, 'Marca do atributo');
  assert.equal(editionFromPortal('<a href="RM2999.zip">2027</a><a href="RM3000.zip">Atual</a>'), 3000);
  await assert.rejects(downloadEdition(3000, async () => new Response(new Uint8Array([1, 2, 3]))));
  await assert.rejects(downloadEdition(3000, async () => new Response(zipSync({ 'one.xml': strToU8(xml), 'two.xml': strToU8(xml) }))), /único/);
});

test('alarme nativo executa sem requisição de usuário e se rearma após falha do portal', async t => {
  const { call } = await create(t, async () => new Response('indisponível', { status: 503 }), true);
  await seed(call, [{ prefix: '900', records: [record('900000001', 'Solar')] }]);
  let health;
  const deadline = Date.now() + 5000;
  do {
    await new Promise(resolve => setTimeout(resolve, 20));
    health = await (await call('/ready')).json();
  } while (!health.scheduler.lastAlarmAt && Date.now() < deadline);
  assert.ok(health.scheduler.lastAlarmAt);
  assert.equal(health.scheduler.mechanism, 'durable-object-alarm');
  assert.match(health.scheduler.lastError, /preservada/);
  assert.ok(Date.parse(health.scheduler.nextAlarmAt) > Date.now() + 29 * 60000);
  assert.equal(health.lastRpi, '2999');
});

test('funções de domínio preservam afinidade e fonética; divisão mantém todos os números', () => {
  assert.equal(phonetic('Pharma'), phonetic('Farma'));
  assert.equal(collision('Solar', ['25'], 'Solar', ['35']).risk, 'Alto');
  const records = Array.from({ length: 600 }, (_, n) => record(String(900000000 + n), 'Marca'));
  const groups = splitPack(records, '900');
  assert.equal(groups.reduce((n, g) => n + g.records.length, 0), records.length);
  assert.ok(groups.every(g => g.records.length <= 500));
});
