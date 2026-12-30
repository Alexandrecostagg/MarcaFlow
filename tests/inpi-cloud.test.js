import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { build } from 'esbuild';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { zipSync, strToU8, zlibSync, unzlibSync, strFromU8 } from 'fflate';
import { phonetic, collision, normalize, splitPack } from '../workers/inpi-cloud/src/domain.js';
import { downloadEdition, rpiParser, editionFromPortal } from '../workers/inpi-cloud/src/rpi.js';
import { encodePack, decodePack } from '../workers/inpi-cloud/src/packs.js';
import { coverage, historyAdmission, tomorrowUtc } from '../workers/inpi-cloud/src/history.js';
import { inpiSyncHealthy } from '../functions/_shared/inpi-backend.js';
import { profileHtml, profileImport, profileDocument } from './fixtures/inpi-profile.js';
import { ownersHtml, listHtml, officialDetail, officialRecords, officialOwner } from './fixtures/inpi-official.js';

const secret = 'synthetic-cloud-service-token-0123456789';
const record = (number, brand, overrides = {}) => ({ number, brand, brand_norm: normalize(brand), phonetic: phonetic(brand), classes: '35', holders: 'Titular sintético', attorney: '', presentation: 'Nominativa', last_rpi: '2999', last_publication_date: '2026-12-22', last_dispatch_code: 'IPAS009', last_dispatch_name: 'Publicação de pedido de registro para oposição', complementary_text: '', history: [{ rpi: '2999', publication_date: '2026-12-22', dispatch_code: 'IPAS009', dispatch_name: 'Publicação de pedido de registro para oposição', complementary_text: '' }], ...overrides });
const sample = number => `<?xml version="1.0" encoding="UTF-8"?><revista numero="${number}" data="29/12/2026"><processo numero="900200001"><marca apresentacao="Nominativa"><nome>Solar Café</nome></marca><lista-classe-nice><classe-nice codigo="35"/></lista-classe-nice><titulares><titular nome-razao-social="Titular Oficial"/></titulares><procurador>Procurador Público</procurador><despachos><despacho codigo="IPAS009" nome="Publicação de pedido de registro para oposição"><texto-complementar>Texto oficial</texto-complementar></despacho></despachos></processo></revista>`;
const bundled = await build({ entryPoints: ['workers/inpi-cloud/src/index.js'], bundle: true, write: false, format: 'esm', platform: 'neutral', mainFields: ['browser', 'module', 'main'], external: ['node:crypto', 'node:buffer', 'node:zlib', 'cloudflare:workers'] });
const alarmBundle = await build({ stdin: { contents: "import {InpiCatalog as Base} from './workers/inpi-cloud/src/index.js'; export {default} from './workers/inpi-cloud/src/index.js'; export class FastCatalog extends Base {async ensureAlarm(){return super.ensureAlarm(5);}}", resolveDir: process.cwd() }, bundle: true, write: false, format: 'esm', platform: 'neutral', mainFields: ['browser', 'module', 'main'], external: ['node:crypto', 'node:buffer', 'node:zlib', 'cloudflare:workers'] });
// PITR não existe no Miniflare; apenas o bookmark é substituído nesta fixture.
const historyBundle = await build({ stdin: { contents: "import {InpiCatalog as Base} from './workers/inpi-cloud/src/index.js'; import {reviewWatches} from './workers/inpi-cloud/src/watches.js'; import {refreshProfile} from './workers/inpi-cloud/src/profiles.js'; import {advanceLookup} from './workers/inpi-cloud/src/owner-lookup.js'; import {advanceReport} from './workers/inpi-cloud/src/report-jobs.js'; import {reportImages} from './workers/inpi-cloud/src/report-images.js'; export {default} from './workers/inpi-cloud/src/index.js'; export class HistoryCatalog extends Base {recoveryBookmark(){return Promise.resolve('synthetic-recovery-bookmark');} metaForTest(key){return JSON.stringify(this.meta(key));} profileSqlForTest(sql,...args){const r=this.sql.exec(sql,...args);return JSON.stringify({rows:r.toArray(),rowsRead:r.rowsRead});} reviewForTest(day){reviewWatches(this,day);} refreshProfileForTest(){return refreshProfile(this);} async wakeOwnerLookup(){} async imagesForTest(raw){const data=JSON.parse(raw);await reportImages(this,data);return JSON.stringify(data.images);} reportForTest(){this.sql.exec('UPDATE comparison_jobs SET due=0');return advanceReport(this);} advanceLookupForTest(){this.sql.exec(\"UPDATE owner_queries SET next_run_at='2000-01-01T00:00:00.000Z'\");return advanceLookup(this);} deleteAlarmForTest(){return this.ctx.storage.deleteAlarm();} runAlarmForTest(){return this.alarm();}}", resolveDir: process.cwd() }, bundle: true, write: false, format: 'esm', platform: 'neutral', mainFields: ['browser', 'module', 'main'], external: ['node:crypto', 'node:buffer', 'node:zlib', 'cloudflare:workers'] });
function manifest(groups) {
  const raw = JSON.stringify({ groups });
  return { raw, value: { generation: createHash('sha256').update(raw).digest('hex'), packs: groups.length, parts: [{ file: '0000.json', sha256: createHash('sha256').update(raw).digest('hex') }], status: { totalProcesses: groups.reduce((n, g) => n + g.records.length, 0), lastRpi: '2999', editionsCount: 1, coverage: 'imported-editions-only', editions: [{ rpi: '2999', publication_date: '2026-12-22', total_processes: 3, source_sha256: 'synthetic' }] } } };
}
async function create(t, outboundService, fastAlarm = false) {
  const className = fastAlarm === 'history' ? 'HistoryCatalog' : fastAlarm ? 'FastCatalog' : 'InpiCatalog';
  const mf = new Miniflare(convertV4MiniflareOptions({ unsafeInspectDurableObjects: true, modules: true, script: (fastAlarm === 'history' ? historyBundle : fastAlarm ? alarmBundle : bundled).outputFiles[0].text, compatibilityDate: '2026-12-01', compatibilityFlags: ['nodejs_compat'], durableObjects: { CATALOG: { className, useSQLite: true } }, bindings: { INPI_SERVICE_TOKEN: secret }, ...(outboundService ? { outboundService } : {}) }));
  t.after(() => mf.dispose());
  const call = (route, body, auth = secret) => mf.dispatchFetch('https://private.invalid' + route, { method: body === undefined ? 'GET' : 'POST', headers: { authorization: `Bearer ${auth}`, 'content-type': 'application/json' }, ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }) });
  return { mf, call };
}
async function seed(call, groups, olderEdition) {
  const m = manifest(groups);
  if (olderEdition) { m.value.status.editions.push({ rpi: String(olderEdition), publication_date: '2026-12-08' }); m.value.status.editionsCount++; }
  assert.equal((await call('/bootstrap/begin', m.value)).status, 200);
  const upload = await call(`/bootstrap/part?generation=${m.value.generation}&part=0`, m.raw);
  assert.equal(upload.status, 200, await upload.clone().text());
  const sealed = await call(`/bootstrap/seal?generation=${m.value.generation}`, {});
  assert.equal(sealed.status, 200, await sealed.clone().text());
  return m;
}

test('descoberta geral sem cadastro prévio: fluxo oficial, nomes antigos, paginação, fichas, cache e relatório preservam a RPI',async t=>{
  let detailCalls=0;
  const {call,mf}=await create(t,async request=>{
    const u=new URL(request.url);if(u.hostname!=='busca.inpi.gov.br')return new Response('down',{status:503});
    const response=html=>new Response(html,{headers:{'content-type':'text/html;charset=utf-8','set-cookie':'JSESSIONID=synthetic-session; Path=/pePI; HttpOnly'}});
    if(u.pathname.includes('LoginController'))return response('<p>Consulta Base de Dados do INPI</p>');
    if(request.method==='POST'){const b=new URLSearchParams(await request.text());assert.equal(b.get('cpf_cgc_numINPI'),profileDocument);return response(ownersHtml([officialOwner,'DENOMINACAO ANTIGA']));}
    if(u.searchParams.get('Action')==='detail'){detailCalls++;return response(officialDetail(officialRecords[Number(u.searchParams.get('CodPedido'))-1]));}
    return response(u.searchParams.get('page')==='2'?listHtml(officialRecords.slice(2),2,2):listHtml());
  },'history');
  await seed(call,[{prefix:'800',records:[record('800000001','BASE INALTERADA')]}]);
  const before=await(await call('/ready')).json();
  assert.equal((await(await call(`/search?cnpj=${profileDocument}`)).json()).total,0);
  const start=await(await call('/owners/lookup',{cnpj:profileDocument})).json();assert.equal(start.lookup.status,'queued');assert.equal(start.total,0);
  const ns=await mf.getDurableObjectNamespace('CATALOG'),stub=ns.get(ns.idFromName('catalog-v1'));
  for(let i=0;i<25;i++){await stub.advanceLookupForTest();const current=await(await call(`/search?cnpj=${profileDocument}`)).json();if(current.lookup.queryCompleted)break;}
  const result=await(await call(`/search?cnpj=${profileDocument}`)).json();assert.equal(result.total,3);assert.equal(result.lookup.queryCompleted,true);assert.equal(detailCalls,3);assert.equal(result.results[0].officialConfirmed,true);assert.equal(result.results[0].expiryDate,'2031-01-01');assert.equal(JSON.stringify(result).includes('synthetic-session'),false);assert.equal(JSON.stringify(result).includes('recoveryBookmark'),false);
  const after=await(await call('/ready')).json();assert.equal(after.totalProcesses,before.totalProcesses);assert.equal(after.editionsCount,before.editionsCount);assert.equal(after.editionStage,before.editionStage);
  const b=JSON.parse(await stub.metaForTest('ownerLookupBudget'));await call('/owners/lookup',{cnpj:profileDocument});assert.deepEqual(JSON.parse(await stub.metaForTest('ownerLookupBudget')),b);assert.equal(detailCalls,3);
  const comparison=await(await call('/owners/compare',{documents:[profileDocument,'11222333000181'],focus:'MARCA SINTETICA'})).json();assert.equal(comparison.aiUsed,false);assert.equal(comparison.companies[0].results.length,3);assert.ok(comparison.limitations.some(s=>s.includes('parcial')));
  const request={uid:'account-A',action:'generate',documents:[profileDocument,'11222333000181','11444777000161'],focus:'MARCA'};
  assert.equal((await call('/owners/report',request)).status,202);
  assert.equal((await call('/owners/report',{uid:'account-B',action:'latest'})).status,404);
  await stub.profileSqlForTest("UPDATE comparison_jobs SET expires=?",Date.now()+86400000-16*60000);
  await stub.reportForTest();
  const latest={uid:request.uid,action:'latest'};
  const resultPdf=await call('/owners/report',latest);
  assert.equal(resultPdf.status,200,await resultPdf.clone().text());
  const ready=await resultPdf.json();
  assert.equal(ready.investigation.version,1);
  assert.equal(ready.investigation.partial,true);
  assert.equal(ready.companies[0].selected[0].publicationCount,ready.companies[0].selected[0].timeline.length);
  assert.equal(ready.pairs.length,3);assert.equal(ready.companies.length,3);
  assert.ok(ready.limitations.some(s=>s.includes('parcial')));
  assert.equal(Buffer.from(ready.pdf,'base64').subarray(0,5).toString(),'%PDF-');
  assert.equal((await call('/owners/report',{...latest,uid:'account-B'})).status,404);
  await stub.profileSqlForTest('UPDATE comparison_jobs SET expires=0');
  assert.equal((await call('/owners/report',latest)).status,404);
  await stub.reportForTest();
  assert.equal(JSON.parse(await stub.profileSqlForTest('SELECT COUNT(*) n FROM comparison_jobs')).rows[0].n,0);

});

test('descoberta não transforma fonte indisponível em ausência e respeita a pausa gratuita sem perder registros',async t=>{
  const {call,mf}=await create(t,async()=>new Response('unavailable',{status:503}),'history');
  await seed(call,[{prefix:'800',records:[record('800000001','BASE')]}]);
  await call('/owners/lookup',{cnpj:profileDocument});
  const ns=await mf.getDurableObjectNamespace('CATALOG'),stub=ns.get(ns.idFromName('catalog-v1'));
  await stub.advanceLookupForTest();const unavailable=await(await call(`/search?cnpj=${profileDocument}`)).json();assert.equal(unavailable.lookup.status,'waiting-retry');assert.equal(unavailable.lookup.queryCompleted,false);
  const day=new Date().toISOString().slice(0,10);await stub.profileSqlForTest('UPDATE meta SET value=? WHERE key=?',JSON.stringify({day,rows:44990,nativeRowsKnown:44990}),'writeBudget');
  await stub.advanceLookupForTest();const paused=await(await call(`/search?cnpj=${profileDocument}`)).json();assert.equal(paused.lookup.status,'paused-budget');assert.equal(paused.lookup.queryCompleted,false);assert.ok((await(await call('/ready')).json()).writeBudget.rows>=44990);
});

test('CNPJ: três processos persistem sem modificar a cobertura das RPIs; consulta exata usa índice e não grava', async t => {
  const { call, mf } = await create(t, async request => new Response(profileHtml(new URL(request.url).pathname.split('/')[2]), { headers: { 'content-type': 'text/html' } }), 'history');
  await seed(call, [{ prefix: '800', records: [record('800000001', 'BASE PRESERVADA')] }]);
  const before = await (await call('/ready')).json();
  assert.equal((await call('/profiles/import', profileImport, 'wrong')).status, 401);
  const importResponse = await call('/profiles/import', profileImport);
  assert.equal(importResponse.status, 200, await importResponse.clone().text());
  const imported = await importResponse.json();
  assert.equal(imported.imported, 3); assert.equal(imported.recoveryBookmark, 'synthetic-recovery-bookmark'); assert.ok(imported.rowsWritten <= 16);
  const after = await (await call('/ready')).json();
  assert.equal(after.totalProcesses, before.totalProcesses); assert.equal(after.editionsCount, before.editionsCount); assert.equal(after.editionStage, before.editionStage);
  const first = await (await call('/search?cnpj=12.ABC.345%2F01DE-35&limit=2')).json();
  assert.deepEqual(first.results.map(r => r.number), ['900000001', '900000002']); assert.equal(first.nextCursor, '900000002'); assert.equal(first.completePortfolio, false);
  assert.equal(first.results[0].expiryDate, '2027-08-05'); assert.equal(first.results[0].officialConfirmed, false); assert.equal(first.macRequired, false);
  const page = await (await call(`/search?cnpj=${profileDocument}&after=${first.nextCursor}`)).json(); assert.deepEqual(page.results.map(r => r.number), ['900000003']);
  assert.equal((await (await call('/search?cnpj=11222333000181')).json()).results.length, 0);
  assert.equal((await call('/search?cnpj=12ABC34501DE34')).status, 400);
  assert.equal((await (await call('/search?number=900000001')).json()).results[0].brand, 'MARCA SINTETICA');
  assert.equal((await (await call('/ready')).json()).writeBudget.rows, after.writeBudget.rows);
  await mf.unsafeEvictDurableObject('', 'HistoryCatalog', { name: 'catalog-v1' });
  assert.equal((await (await call(`/search?cnpj=${profileDocument}`)).json()).total, 3);
  const ns = await mf.getDurableObjectNamespace('CATALOG'), stub = ns.get(ns.idFromName('catalog-v1'));
  const plan = JSON.parse(await stub.profileSqlForTest('EXPLAIN QUERY PLAN SELECT * FROM process_profiles WHERE document=? AND number>? ORDER BY number LIMIT ?', profileDocument, '', 31));
  assert.match(JSON.stringify(plan), /profile_document/);
});

test('atualização complementar falha sem perder dados, respeita orçamento e acusa titular divergente na RPI', async t => {
  let fail = false, expiry = '05/08/2027';
  const { call, mf } = await create(t, async request => fail ? new Response('unavailable', { status: 503 }) : new Response(profileHtml(new URL(request.url).pathname.split('/')[2], { expiry }), { headers: { 'content-type': 'text/html' } }), 'history');
  await seed(call, [{ prefix: '900', records: [record('900000001', 'MARCA SINTETICA', { holders: 'OUTRO TITULAR' })] }]);
  const imported = await call('/profiles/import', profileImport); assert.equal(imported.status, 200, await imported.clone().text());
  const ns = await mf.getDurableObjectNamespace('CATALOG'), stub = ns.get(ns.idFromName('catalog-v1'));
  await stub.profileSqlForTest("UPDATE process_profiles SET next_check_at='2000-01-01T00:00:00.000Z'");
  fail = true; await stub.refreshProfileForTest();
  const r = (await (await call(`/search?cnpj=${profileDocument}`)).json()).results[0];
  assert.equal(r.expiryDate, '2027-08-05'); assert.equal(r.ownershipNeedsReview, true); assert.match(r.refreshWarning, /preservada/); assert.equal(r.timeline[0].rpi, '2999');
  fail = false; expiry = '05/08/2037';
  await stub.profileSqlForTest("UPDATE process_profiles SET next_check_at='2100-01-01T00:00:00.000Z'");
  await stub.profileSqlForTest("UPDATE process_profiles SET next_check_at='2000-01-01T00:00:00.000Z' WHERE number='900000001'");
  await stub.refreshProfileForTest();
  const refreshed = (await (await call(`/search?cnpj=${profileDocument}`)).json()).results[0];
  assert.equal(refreshed.expiryDate, '2037-08-05'); assert.equal(refreshed.refreshWarning, '');
  const budget = { day: new Date().toISOString().slice(0, 10), rows: 44999, nativeRowsKnown: 44999 };
  await stub.profileSqlForTest('UPDATE meta SET value=? WHERE key=?', JSON.stringify(budget), 'writeBudget');
  assert.equal((await call('/profiles/import', profileImport)).status, 429);
  await stub.refreshProfileForTest(); assert.equal(JSON.parse(await stub.metaForTest('writeBudget')).rows, 44999);
});

test('datas oficiais do XML são preservadas e uma RPI antiga não regride a vigência', async () => {
  const parser = rpiParser(3000);
  parser.write(sample(3000).replace('numero="900200001"', 'numero="900200001" data-deposito="01/02/2010" data-concessao="29/12/2026" data-vigencia="29/12/2036"'));
  const p = parser.close().records[0]; assert.equal(p.expiryDate, '2036-12-29'); assert.equal(p.filingDate, '2010-02-01');
  const { mergeProcess } = await import('../workers/inpi-cloud/src/staging.js');
  const merged = mergeProcess({ number: p.number, last_rpi: '3001', expiry_date: '2046-12-29', history: [] }, p, { rpi: '3000', publicationDate: '2026-12-29' });
  assert.equal(merged.expiry_date, '2046-12-29');
});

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

test('download repete transporte/HTTP 5xx uma vez, sem repetir XML inválido ou HTTP 429', async () => {
  const zip = zipSync({ 'RM3000.xml': strToU8(sample(3000)) });
  for (const failure of ['connection', 'stream', 'http']) {
    let calls = 0;
    const result = await downloadEdition(3000, async () => {
      if (++calls === 1) {
        if (failure === 'connection') throw new TypeError('Network connection lost.');
        if (failure === 'stream') return new Response(new ReadableStream({ start(controller) { controller.enqueue(zip.slice(0, 80)); controller.error(new Error('Network connection lost.')); } }));
        return new Response('indisponível', { status: 503 });
      }
      return new Response(zip);
    });
    assert.equal(result.rpi, '3000'); assert.equal(result.records.length, 1); assert.equal(calls, 2);
  }
  for (const status of [429, 404]) {
    let calls = 0;
    await assert.rejects(downloadEdition(3000, async () => { calls++; return new Response('indisponível', { status }); }), new RegExp('HTTP ' + status));
    assert.equal(calls, 1);
  }
  let calls = 0;
  await assert.rejects(downloadEdition(3000, async () => { calls++; return new Response(zipSync({ 'RM3000.xml': strToU8(sample(3001)) })); }), /Edição/);
  assert.equal(calls, 1);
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

test('compressão é reversível, lê JSON legado e rejeita formato/tamanho inválidos', () => {
  const records = [record('900000001', 'Marca com acentuação — café')];
  assert.deepEqual(decodePack(encodePack(records)), records);
  assert.deepEqual(decodePack(JSON.stringify(records)), records);
  assert.throws(() => decodePack(new Uint8Array(12)), /Formato/);
  const invalid = new Uint8Array(encodePack(records)); new DataView(invalid.buffer).setUint32(4, 9999999, true);
  assert.throws(() => decodePack(invalid), /limite/);
  assert.throws(() => encodePack([{ text: 'a'.repeat(768001) }]), /limite/);
  const raw = strToU8(JSON.stringify(records)), legacy = zlibSync(raw, { level: 1 }), pack = new Uint8Array(8 + legacy.length);
  pack.set([77, 70, 90, 49]); new DataView(pack.buffer).setUint32(4, raw.length, true); pack.set(legacy, 8);
  assert.deepEqual(decodePack(pack), records); // Blocos MFZ1 já publicados continuam legíveis.
  assert.deepEqual(JSON.parse(strFromU8(unzlibSync(new Uint8Array(encodePack(records)).subarray(8)))), records); // Retorno conserva compatibilidade do formato.
});

test('cobertura e admissão preservam orçamento, espaço e virada de dia UTC', () => {
  assert.deepEqual(coverage({ lastRpi: '2999', editions: [{ rpi: '2997' }, { rpi: '2999' }] }).missing, [2998]);
  assert.throws(() => coverage({}, 3000, 2999), /inválido/);
  assert.equal(historyAdmission({ rows: 35000 }).reason, 'paused-budget');
  assert.equal(historyAdmission({ storageBytes: 750000000 }).reason, 'paused-storage');
  assert.equal(historyAdmission({ rows: 0, lastRows: 8000 }).estimate, 12000);
  assert.equal(historyAdmission({ rows: 34000 }).allowed, true);
  assert.equal(new Date(tomorrowUtc(Date.parse('2026-12-31T23:59:59Z'))).toISOString(), '2027-01-01T00:01:00.000Z');
});

async function historyFixture(t, { corrupt = false, quota } = {}) {
  let archives = 0;
  const portal = { latest: 2999, status: 200 };
  const { call, mf } = await create(t, async request => {
    if (new URL(request.url).pathname === '/rpi/') return new Response(`<a href="RM${portal.latest}.zip">RPI</a>`, { status: portal.status });
    archives++;
    if (corrupt) return new Response(new Uint8Array([1, 2, 3]));
    const xml = sample(2998).replace('29/12/2026', '15/12/2026');
    const same = xml.match(/<processo[\s\S]*<\/processo>/)[0].replace('900200001', '900000001').replace('Solar Café', 'Nome antigo').replace('IPAS009', 'ANTIGO');
    return new Response(zipSync({ 'RM2998.xml': strToU8(xml.replace('</revista>', same + '</revista>')) }));
  }, 'history');
  await seed(call, [{ prefix: '900', records: [record('900000001', 'Nome Atual')] }], 2997);
  const storage = await mf.unsafeGetDurableObjectStorage('', 'HistoryCatalog', { name: 'catalog-v1' });
  if (quota) await storage.exec('UPDATE meta SET value=? WHERE key=?', JSON.stringify(quota), 'writeBudget');
  return { call, mf, storage, portal, archives: () => archives };
}
async function waitForHistory(call, predicate) {
  let health; const deadline = Date.now() + 6000;
  do { await new Promise(resolve => setTimeout(resolve, 25)); health = await (await call('/ready')).json(); }
  while (!predicate(health.history) && Date.now() < deadline);
  assert.ok(predicate(health.history), JSON.stringify(health.history)); return health;
}

test('carga histórica por alarme preenche lacuna sem regredir edição, marca ou despacho atual; reativação é idempotente', async t => {
  const { call, archives } = await historyFixture(t);
  assert.equal((await call('/history/start', { from: 2997, to: 3000 })).status, 400);
  assert.equal((await call('/history/start', { from: 'invalid', to: 2999 })).status, 400);
  const started = await call('/history/start', { from: 2997, to: 2999 }); assert.equal(started.status, 202);
  assert.equal((await started.json()).recoveryBookmark, 'synthetic-recovery-bookmark');
  const health = await waitForHistory(call, p => p?.status === 'completed');
  assert.equal(archives(), 1); assert.equal(health.totalProcesses, 2); assert.equal(health.lastRpi, '2999');
  assert.equal(health.coverageRange.contiguous, true); assert.equal(health.history.remaining, 0); assert.equal(health.history.completed, 1);
  assert.equal('recoveryBookmark' in health.history, false); assert.equal(health.history.inFlightRows, 0);
  assert.equal(health.writeBudget.rows, health.writeBudget.nativeRowsKnown);
  const proc = await (await call('/process/900000001')).json();
  assert.equal(proc.brand, 'Nome Atual'); assert.equal(proc.last_rpi, '2999'); assert.equal(proc.last_dispatch_code, 'IPAS009');
  assert.deepEqual(proc.dispatches.map(d => d.rpi), ['2999', '2998']);
  const found = await (await call('/search?q=Solar')).json(); assert.equal(found.results[0].number, '900200001');
  const analysis = await (await call('/portfolio/analyze', { rpi: '2998', processes: [{ number: '900000001', brand: 'Nome Atual' }] })).json();
  assert.equal(analysis.movements.length, 1); assert.equal(analysis.movements[0].dispatchCode, 'ANTIGO');
  const restart = await call('/history/start', { from: 2997, to: 2999 }); assert.equal(restart.status, 200);
  assert.equal((await (await call('/ready')).json()).totalProcesses, 2); assert.equal(archives(), 1);
});

test('franquia esgotada pausa antes do download e permite retomada após renovação UTC', async t => {
  const { call, mf, storage, archives } = await historyFixture(t, { quota: { day: new Date().toISOString().slice(0, 10), rows: 39000, nativeRowsKnown: 39000 } });
  await call('/history/start', { from: 2997, to: 2999 });
  const paused = await waitForHistory(call, p => p?.status === 'paused-budget');
  assert.equal(archives(), 0); assert.equal(paused.totalProcesses, 1); assert.equal(paused.history.remaining, 1);
  assert.equal(Date.parse(paused.history.nextRunAt), tomorrowUtc());
  await storage.exec('UPDATE meta SET value=? WHERE key=?', JSON.stringify({ day: '2000-01-01', rows: 59000 }), 'writeBudget');
  await storage.exec('UPDATE meta SET value=? WHERE key=?', JSON.stringify({ ...paused.history, nextRunAt: new Date(0).toISOString() }), 'history');
  const ns = await mf.getDurableObjectNamespace('CATALOG'); await ns.get(ns.idFromName('catalog-v1')).historyStep();
  const done = await (await call('/ready')).json(); assert.equal(done.history.status, 'completed'); assert.equal(archives(), 1); assert.ok(done.writeBudget.rows < 100);
});

test('arquivo inválido não publica edição parcial e devolve reserva anterior à escrita', async t => {
  const { call, archives } = await historyFixture(t, { corrupt: true });
  await call('/history/start', { from: 2997, to: 2999 });
  const health = await waitForHistory(call, p => p?.status === 'waiting-retry');
  assert.equal(archives(), 1); assert.equal(health.totalProcesses, 1); assert.equal(health.history.remaining, 1); assert.equal(health.history.inFlightRows, 0);
  assert.equal(health.writeBudget.rows, health.writeBudget.nativeRowsKnown); assert.ok(health.history.lastError);
  assert.equal(health.scheduler.lastError, '');
});

test('reserva incerta após interrupção permanece contabilizada e pausa do operador impede importação', async t => {
  const { call, mf, storage, archives } = await historyFixture(t);
  await call('/history/start', { from: 2997, to: 2999 });
  await call('/history/pause', {});
  const p = (await (await call('/ready')).json()).history;
  await storage.exec('UPDATE meta SET value=? WHERE key=?', JSON.stringify({ ...p, status: 'running', inFlightRows: 10000, nextRunAt: new Date(0).toISOString() }), 'history');
  await storage.exec('UPDATE meta SET value=? WHERE key=?', JSON.stringify({ day: new Date().toISOString().slice(0, 10), rows: 10100, nativeRowsKnown: 100 }), 'writeBudget');
  const ns = await mf.getDurableObjectNamespace('CATALOG'); await ns.get(ns.idFromName('catalog-v1')).historyStep();
  const health = await (await call('/ready')).json();
  assert.equal(health.history.status, 'waiting-retry'); assert.equal(health.history.inFlightRows, 0); assert.equal(health.writeBudget.rows - health.writeBudget.nativeRowsKnown, 10000); assert.equal(archives(), 0);
  await call('/history/pause', {}); await ns.get(ns.idFromName('catalog-v1')).historyStep(); assert.equal(archives(), 0);
});

test('falha de gravação desfaz a edição inteira e conserva reserva de consumo incerto', async t => {
  const { call, storage } = await historyFixture(t);
  await storage.exec("CREATE TRIGGER fail_history BEFORE UPDATE ON packs BEGIN SELECT RAISE(ABORT, 'falha de escrita sintética'); END");
  await call('/history/start', { from: 2997, to: 2999 });
  const health = await waitForHistory(call, p => p?.status === 'waiting-retry');
  assert.equal(health.totalProcesses, 1); assert.equal(health.history.remaining, 1);
  assert.equal(health.writeBudget.rows - health.writeBudget.nativeRowsKnown, 10000);
  assert.equal((await call('/process/900200001')).status, 404);
  assert.equal((await (await call('/process/900000001')).json()).dispatches.length, 1);
  assert.equal((await (await call('/search?q=Atual')).json()).total, 1);
});

async function reservedLoadFixture(t, count) {
  const f = await historyFixture(t);
  await f.storage.exec('CREATE TABLE reservation_load(n INTEGER)');
  const values = JSON.stringify(Array.from({ length: count }, (_, i) => i));
  await f.storage.exec(`CREATE TRIGGER reservation_load AFTER UPDATE ON packs BEGIN INSERT INTO reservation_load SELECT value FROM json_each('${values}'); END`);
  await f.call('/history/start', { from: 2997, to: 2999 }); await f.call('/history/pause', {});
  // Os passos desta fixture são manuais. Não concorrer com o alarme agendado por /start.
  const ns = await f.mf.getDurableObjectNamespace('CATALOG');
  const stub = ns.get(ns.idFromName('catalog-v1'));
  await stub.deleteAlarmForTest();
  const h = (await (await f.call('/ready')).json()).history;
  await f.storage.exec('UPDATE meta SET value=? WHERE key=?', JSON.stringify({ ...h, status: 'running', lastRowsWritten: 8000, nextRunAt: new Date(0).toISOString() }), 'history');
  return { ...f, step: () => stub.historyStep() };
}
test('reserva adaptativa maior que 10 mil também define o limite real da transação', async t => {
  const { call, step } = await reservedLoadFixture(t, 10500);
  const result = await step(); assert.equal(result.processed, true);
  const h = await (await call('/ready')).json();
  assert.equal(h.history.status, 'completed'); assert.equal(h.history.remaining, 0); assert.equal(h.totalProcesses, 2);
  assert.ok(h.history.lastRowsWritten > 10000); assert.ok(h.history.lastRowsWritten <= 12000);
  assert.equal(h.writeBudget.rows, h.writeBudget.nativeRowsKnown); assert.equal(h.history.requiredReservationRows, 0);
});
test('limite estourado preserva diagnóstico, contabiliza consumo incerto e amplia só a reserva futura', async t => {
  const { call, step, storage } = await reservedLoadFixture(t, 13000);
  await step(); const h = await (await call('/ready')).json();
  assert.equal(h.history.status, 'waiting-retry'); assert.equal(h.totalProcesses, 1);
  assert.equal(h.history.lastFailure.code, 'edition-write-limit'); assert.equal(h.history.lastFailure.rowLimit, 12000);
  assert.ok(h.history.lastFailure.reportedRows > 12000);
  assert.equal(h.writeBudget.rows - h.writeBudget.nativeRowsKnown, h.history.lastFailure.retainedRows);
  assert.ok(h.history.requiredReservationRows > h.history.lastFailure.reportedRows);
  await storage.exec('UPDATE meta SET value=? WHERE key=?', JSON.stringify({ ...h.history, nextRunAt: new Date(0).toISOString() }), 'history');
  await storage.exec('UPDATE meta SET value=? WHERE key=?', JSON.stringify({ day: new Date().toISOString().slice(0, 10), rows: 39000, nativeRowsKnown: 39000 }), 'writeBudget');
  await step(); const paused = await (await call('/ready')).json();
  assert.equal(paused.history.status, 'paused-budget'); assert.equal(paused.history.lastError, h.history.lastError);
  assert.deepEqual(paused.history.lastFailure, h.history.lastFailure); assert.equal(paused.history.remaining, 1);
});
test('retomada explícita renova apenas o backoff, preservando o orçamento e o diagnóstico', async t => {
  const { call, storage, archives } = await historyFixture(t);
  await call('/history/start', { from: 2997, to: 2999 }); await call('/history/pause', {});
  const h = (await (await call('/ready')).json()).history, failure = { code: 'edition-write-limit', message: 'falha anterior' };
  await storage.exec('UPDATE meta SET value=? WHERE key=?', JSON.stringify({ ...h, failures: 7, lastError: 'falha anterior', lastFailure: failure }), 'history');
  await storage.exec('UPDATE meta SET value=? WHERE key=?', JSON.stringify({ day: new Date().toISOString().slice(0, 10), rows: 39000, nativeRowsKnown: 100 }), 'writeBudget');
  await call('/history/resume', {});
  const paused = await waitForHistory(call, p => p?.status === 'paused-budget');
  assert.equal(paused.history.failures, 0); assert.deepEqual(paused.history.lastFailure, failure);
  assert.equal(paused.history.lastError, 'falha anterior'); assert.equal(archives(), 0);
  assert.ok(paused.writeBudget.rows >= 39000); assert.equal(paused.writeBudget.rows - paused.writeBudget.nativeRowsKnown, 38900);
});

async function stagedFixture(t) {
  const f = await historyFixture(t);
  await f.call('/history/start', { from: 2997, to: 2999 }); await f.call('/history/pause', {});
  const ns = await f.mf.getDurableObjectNamespace('CATALOG'), stub = ns.get(ns.idFromName('catalog-v1'));
  await stub.deleteAlarmForTest();
  const edition = { rpi: '2998', publicationDate: '2026-12-15', sha256: 'synthetic-stage-sha', records: Array.from({ length: 36 }, (_, i) => ({ number: i ? String(910000000 + i * 1000000) : '900000001', brand: 'Marca Antiga', classes: ['35'], holders: ['Titular antigo'], attorney: '', presentation: 'Nominativa', dispatches: [{ code: 'ANTIGO', name: 'Despacho anterior', complementaryText: '' }] })) };
  const getMeta = async key => JSON.parse(await stub.metaForTest(key));
  const setMeta = async (key, value) => f.storage.exec('INSERT INTO meta(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', key, JSON.stringify(value));
  const step = async () => { const job = await getMeta('editionStage'); await setMeta('editionStage', { ...job, nextRunAt: new Date(0).toISOString() }); return stub.advanceStage(); };
  return { ...f, stub, edition, getMeta, setMeta, step };
}
test('lotes duráveis preservam busca e metadados até confirmação atômica; retomada e repetição são seguras', async t => {
  const f = await stagedFixture(t); await f.stub.queueEdition(f.edition, { historical: true });
  let h = await (await f.call('/ready')).json(); assert.equal(h.totalProcesses, 1); assert.equal(h.editionStage.total, 36);
  await f.step(); assert.equal((await f.getMeta('editionStage')).cursor, 16); assert.equal((await f.call('/process/911000000')).status, 404);
  while ((await f.getMeta('editionStage')).phase !== 'commit') await f.step();
  h = await (await f.call('/ready')).json(); assert.equal(h.totalProcesses, 1); assert.equal(h.history.remaining, 1);
  const result = await f.step(); assert.equal(result.processed, true);
  h = await (await f.call('/ready')).json(); assert.equal(h.totalProcesses, 36); assert.equal(h.lastRpi, '2999'); assert.equal(h.history.status, 'completed');
  assert.equal(h.writeBudget.rows, h.writeBudget.nativeRowsKnown); assert.equal(h.editionStage, null);
  const process = await (await f.call('/process/900000001')).json(); assert.equal(process.brand, 'Nome Atual'); assert.equal(process.last_rpi, '2999'); assert.deepEqual(process.dispatches.map(d => d.rpi), ['2999', '2998']);
  assert.equal((await (await f.call('/search?q=Marca')).json()).total, 30);
  assert.equal((await f.stub.queueEdition(f.edition, { historical: true })).updated, false);
  assert.equal((await f.stub.advanceStage()).processed, false); assert.equal((await (await f.call('/ready')).json()).totalProcesses, 36);
});
test('preparação não perde cursor ao pausar por franquia e retoma sem baixar a edição novamente', async t => {
  const f = await stagedFixture(t); await f.stub.queueEdition(f.edition, { historical: true }); await f.step();
  const cursor = (await f.getMeta('editionStage')).cursor;
  await f.setMeta('writeBudget', { day: new Date().toISOString().slice(0, 10), rows: 44980, nativeRowsKnown: 44880 });
  await f.step(); assert.equal((await f.getMeta('history')).status, 'paused-budget'); assert.equal((await f.getMeta('editionStage')).cursor, cursor);
  assert.equal((await f.getMeta('writeBudget')).rows - (await f.getMeta('writeBudget')).nativeRowsKnown, 100);
  // Apenas relógio/ledger da fixture isolada simulam a renovação UTC.
  await f.setMeta('writeBudget', { day: '2000-01-01', rows: 59000 });
  while ((await f.getMeta('editionStage')).phase !== 'commit') await f.step();
  await f.step(); assert.equal((await f.getMeta('history')).status, 'completed'); assert.equal(f.archives(), 0);
});
test('falha na confirmação desfaz todas as alterações e mantém lotes e reserva incerta para tentar depois', async t => {
  const f = await stagedFixture(t); await f.stub.queueEdition(f.edition, { historical: true });
  while ((await f.getMeta('editionStage')).phase !== 'commit') await f.step();
  await f.storage.exec("CREATE TRIGGER fail_stage BEFORE UPDATE ON packs BEGIN SELECT RAISE(ABORT,'falha sintética'); END");
  const failed = await f.step(); assert.equal(failed.failed, true);
  let h = await (await f.call('/ready')).json(); assert.equal(h.totalProcesses, 1); assert.equal(h.history.remaining, 1); assert.equal(h.editionStage.phase, 'commit');
  assert.equal(h.writeBudget.rows - h.writeBudget.nativeRowsKnown, h.editionStage.commitReservation);
  await f.storage.exec('DROP TRIGGER fail_stage'); assert.equal((await f.step()).processed, true);
  h = await (await f.call('/ready')).json(); assert.equal(h.totalProcesses, 36); assert.equal(h.history.remaining, 0);
});
test('interrupção reduz lote sem devolver reserva; pausa manual impede avanço e mudança de versão invalida preparação', async t => {
  const f = await stagedFixture(t); await f.stub.queueEdition(f.edition, { historical: true });
  const q = await f.getMeta('writeBudget'), job = await f.getMeta('editionStage');
  await f.setMeta('writeBudget', { ...q, rows: q.rows + 24 }); await f.setMeta('editionStage', { ...job, inFlightRows: 24 });
  await f.step(); assert.equal((await f.getMeta('editionStage')).batchSize, 8); assert.equal((await f.getMeta('writeBudget')).rows - (await f.getMeta('writeBudget')).nativeRowsKnown, 24);
  await f.call('/history/pause', {}); await f.step(); assert.equal((await f.getMeta('editionStage')).cursor, 0);
  await f.call('/history/resume', {}); await f.step(); assert.equal((await f.getMeta('editionStage')).cursor, 8);
  await f.setMeta('status', { ...await f.getMeta('status'), generation: 'changed-generation' });
  assert.equal((await f.step()).discarded, true); assert.equal(await f.getMeta('editionStage'), null); assert.equal((await (await f.call('/ready')).json()).totalProcesses, 1);
});

test('edição corrente grande também prepara lotes antes de avançar a última RPI', async t => {
  const xml = sample(3000), process = xml.match(/<processo[\s\S]*<\/processo>/)[0];
  const large = xml.replace(process, Array.from({ length: 501 }, (_, i) => process.replace('900200001', String(910000000 + i * 100))).join(''));
  const { call, mf } = await create(t, async request => new URL(request.url).pathname === '/rpi/' ? new Response('<a href="RM3000.zip">Atual</a>') : new Response(zipSync({ 'RM3000.xml': strToU8(large) })));
  await seed(call, [{ prefix: '900', records: [record('900000001', 'Preservada')] }]);
  assert.equal((await call('/rpi/sync', {})).status, 200);
  let h = await (await call('/ready')).json(); assert.equal(h.lastRpi, '2999'); assert.equal(h.editionStage.kind, 'forward'); assert.equal((await call('/process/910000000')).status, 404);
  const ns = await mf.getDurableObjectNamespace('CATALOG'), stub = ns.get(ns.idFromName('catalog-v1')), storage = await mf.unsafeGetDurableObjectStorage('', 'InpiCatalog', { name: 'catalog-v1' });
  for (let n = 0; n < 40 && h.editionStage; n++) {
    await storage.exec('UPDATE meta SET value=? WHERE key=?', JSON.stringify({ ...h.editionStage, nextRunAt: new Date(0).toISOString() }), 'editionStage');
    await stub.advanceStage(); h = await (await call('/ready')).json();
  }
  assert.equal(h.editionStage, null); assert.equal(h.lastRpi, '3000'); assert.equal(h.totalProcesses, 502); assert.equal(h.scheduler.lastError, '');
  assert.equal((await call('/process/900000001')).status, 200); assert.equal((await call('/process/910000000')).status, 200);
});

test('alarme atualiza monitor durante pausa diária de lote pronto, sem confirmar edição nem devolver reserva', async t => {
  const f = await stagedFixture(t); await f.stub.queueEdition(f.edition, { historical: true });
  while ((await f.getMeta('editionStage')).phase !== 'commit') await f.step();
  const job = { ...await f.getMeta('editionStage'), status: 'paused-budget', nextRunAt: new Date(tomorrowUtc()).toISOString() };
  await f.setMeta('editionStage', job); await f.setMeta('history', { ...await f.getMeta('history'), status: 'paused-budget', nextRunAt: job.nextRunAt });
  await f.setMeta('writeBudget', { day: new Date().toISOString().slice(0, 10), rows: 39000, nativeRowsKnown: 38900 });
  await f.setMeta('scheduler', { lastSuccessAt: new Date(Date.now() - 3 * 3600000).toISOString(), lastError: '' });
  assert.equal(inpiSyncHealthy(await (await f.call('/ready')).json()), false);
  await f.stub.runAlarmForTest();
  const h = await (await f.call('/ready')).json();
  assert.equal(inpiSyncHealthy(h), true); assert.ok(Date.parse(h.scheduler.nextAlarmAt) > Date.now());
  assert.deepEqual(h.editionStage, job); assert.equal(h.history.status, 'paused-budget'); assert.equal(h.totalProcesses, 1); assert.equal(h.history.remaining, 1);
  assert.equal(h.writeBudget.rows - h.writeBudget.nativeRowsKnown, 100); assert.ok(h.writeBudget.rows >= 39000 && h.writeBudget.rows < 39020); assert.equal(f.archives(), 0);
});
test('portal continua detectando RPI nova durante preparação sem iniciar edição concorrente', async t => {
  const f = await stagedFixture(t); await f.stub.queueEdition(f.edition, { historical: true }); await f.step();
  const job = await f.getMeta('editionStage'); f.portal.latest = 3000;
  const result = await f.stub.sync(); const h = await (await f.call('/ready')).json();
  assert.equal(result.updated, false); assert.equal(h.scheduler.pendingEditions, 1); assert.equal(inpiSyncHealthy(h), true);
  assert.deepEqual(h.editionStage, job); assert.equal(h.lastRpi, '2999'); assert.equal(h.totalProcesses, 1); assert.equal(f.archives(), 0);
  assert.equal((await (await f.call('/rpi/sync', {})).json()).throttled, true); assert.equal(f.archives(), 0);
});
test('falha real do portal durante preparação permanece visível e não altera os lotes', async t => {
  const f = await stagedFixture(t); await f.stub.queueEdition(f.edition, { historical: true }); const job = await f.getMeta('editionStage');
  f.portal.status = 503; await assert.rejects(() => f.stub.sync());
  const failed = await (await f.call('/ready')).json(); assert.equal(inpiSyncHealthy(failed), false); assert.ok(failed.scheduler.lastError); assert.deepEqual(failed.editionStage, job);
  f.portal.status = 200; await f.stub.sync(); const recovered = await (await f.call('/ready')).json();
  assert.equal(inpiSyncHealthy(recovered), true); assert.deepEqual(recovered.editionStage, job); assert.equal(f.archives(), 0);
});
test('alarme pode confirmar lote já preparado quando o portal falha, mantendo aviso e limites',async t=>{
 const f=await stagedFixture(t);await f.stub.queueEdition(f.edition,{historical:true});while((await f.getMeta('editionStage')).phase!=='commit')await f.step();
 await f.setMeta('editionStage',{...await f.getMeta('editionStage'),nextRunAt:new Date(0).toISOString()});
 f.portal.status=503;await f.setMeta('scheduler',{lastSuccessAt:new Date(Date.now()-3600000).toISOString(),lastError:''});
 await f.stub.runAlarmForTest();const h=await(await f.call('/ready')).json();
 assert.equal(h.history.status,'completed');assert.equal(h.editionStage,null);assert.equal(h.totalProcesses,36);assert.equal(inpiSyncHealthy(h),false);assert.ok(h.scheduler.lastError);assert.ok(Date.parse(h.scheduler.nextAlarmAt)>Date.now());
 assert.ok(h.writeBudget.rows<45000);assert.equal(f.archives(),0);
});
test('falha do portal não contorna pausa de orçamento nem remove os lotes preparados',async t=>{
 const f=await stagedFixture(t);await f.stub.queueEdition(f.edition,{historical:true});const original=await f.getMeta('editionStage');
 const job={...original,status:'paused-budget',nextRunAt:new Date(tomorrowUtc()).toISOString()};await f.setMeta('editionStage',job);await f.setMeta('history',{...await f.getMeta('history'),status:'paused-budget',nextRunAt:job.nextRunAt});
 await f.setMeta('writeBudget',{day:new Date().toISOString().slice(0,10),rows:39000,nativeRowsKnown:38900});await f.setMeta('scheduler',{lastSuccessAt:new Date(Date.now()-3600000).toISOString(),lastError:''});f.portal.status=503;
 await f.stub.runAlarmForTest();const h=await(await f.call('/ready')).json();assert.deepEqual(h.editionStage,job);assert.equal(h.history.remaining,1);assert.equal(inpiSyncHealthy(h),false);assert.equal(h.writeBudget.rows-h.writeBudget.nativeRowsKnown,100);assert.ok(h.writeBudget.rows<39020);
});

test('Worker aceita marcador final JPEG antes do fim da resposta e não segue redirecionamento de imagem',async t=>{
  const jpeg=Buffer.from([255,216,255,224,0,16,74,70,73,70,0,1,1,0,0,1,0,1,0,0,255,217]);
  const {mf,call}=await create(t,async request=>{
    const u=new URL(request.url);
    if(u.pathname.includes('LoginController'))return new Response('ok',{headers:{'set-cookie':'sid=synthetic; Path=/pePI'}});
    if(u.searchParams.get('codProcesso')==='2')return Response.redirect('https://example.invalid/other');
    return new Response(Buffer.concat([jpeg,Buffer.from('extra')]),{headers:{'content-type':'image/jpg'}});
  },'history');
  await seed(call,[{prefix:'800',records:[record('800000001','BASE')]}]);
  const ns=await mf.getDurableObjectNamespace('CATALOG'),stub=ns.get(ns.idFromName('catalog-v1'));
  const selected=officialRecords.slice(0,2).map(p=>({...p,presentation:'Mista',source:{officialConfirmed:true,url:p.url}}));
  const images=JSON.parse(await stub.imagesForTest(JSON.stringify({companies:[{selected}],citedProcesses:[],limitations:[]})));
  assert.deepEqual(images,{[selected[0].number]:jpeg.toString('base64')});
});

const watch=(call,body={},uid='owner-A')=>call('/watches',{action:'list',...body,uid});
const activeRule={action:'create',brand:'Solár',numbers:['900000001'],classes:['35']};
test('central RPI pública só pelo UID autenticado, idempotente, sem reabrir alertas no replay',async t=>{
  const f=await stagedFixture(t);
  const {call,stub,edition}=f;
  assert.equal((await call('/watches',activeRule,'invalid')).status,401);
  assert.equal((await call('/watches',activeRule)).status,401);
  for(const override of [{numbers:['123']},{classes:['46']},{brand:'',numbers:[]},{brand:'X'},{numbers:Array(21).fill('900000003')}]){
    assert.equal((await watch(call,{...activeRule,...override})).status,400);
  }
  const initial=await (await watch(call,activeRule)).json();
  assert.equal(initial.unread,0);
  const id=initial.watches[0].id;
  const same=await(await watch(call,{...activeRule,brand:'SOLAR'})).json();
  assert.equal(same.duplicate,true);assert.equal(same.watches.length,1);
  const rec=edition.records[0];
  const movement={...rec,brand:'',dispatches:[rec.dispatches[0],rec.dispatches[0],{code:'222',name:'Exame'}]};
  const incoming={...edition,rpi:'3000',records:[movement,
    {...rec,number:'901000002',brand:'Solar Café'},
    {...rec,number:'901000003',brand:'Outra'}]};
  await stub.applyEdition(incoming);
  const list=await(await watch(call)).json();
  assert.equal(list.unread,3);
  const events=list.watches[0].events;
  assert.equal(events.filter(e=>e.kind==='movement').length,2);
  assert.equal(events.find(e=>e.kind==='similar').related,true);
  assert.equal((await(await watch(call,{},'owner-B')).json()).watches.length,0);
  for(const action of ['read','unread','pause','resume','remove']){
    assert.equal((await watch(call,{action,id,key:events[0].key},'owner-B')).status,404);
  }
  assert.equal((await(await watch(call,{action:'read',id,key:events[0].key})).json()).unread,2);
  await stub.applyEdition(incoming);
  assert.equal((await(await watch(call,{action:'count'})).json()).unread,2);
  assert.equal((await(await watch(call,{action:'unread',id,key:events[0].key})).json()).unread,3);
  await watch(call,{action:'pause',id});
  await stub.applyEdition({...incoming,rpi:'3001'});
  assert.equal((await(await watch(call,{action:'resume',id})).json()).unread,3);
  await stub.applyEdition({...incoming,rpi:'3002'});
  assert.equal((await(await watch(call)).json()).unread,6);
  assert.equal((await(await watch(call,{action:'remove',id})).json()).watches.length,0);
});

test('o alarme confirma a edição e o aviso sem acesso do navegador, inclusive nome fonético',async t=>{
  const xml=sample(3000).replace('Solar Café','Kaxa');
  const {call,mf}=await create(t,async req=>new URL(req.url).pathname==='/rpi/'?
    new Response('<a href="RM3000.zip">RPI</a>'):new Response(zipSync({'RM3000.xml':strToU8(xml)})),'history');
  await seed(call,[{prefix:'900',records:[record('900000001','NOME')]}]);
  const ns=await mf.getDurableObjectNamespace('CATALOG'),stub=ns.get(ns.idFromName('catalog-v1'));
  await watch(call,{action:'create',brand:'Kasa',classes:['35']});
  await stub.runAlarmForTest();
  const list=await(await watch(call)).json();
  assert.equal(list.lastRpi,'3000');assert.equal(list.unread,1);
  assert.equal(list.watches[0].events[0].reason,'Semelhança fonética');
  assert.equal(list.watches[0].events[0].kind,'application');
  assert.ok(list.lastCheck);assert.equal(list.delayed,false);
  assert.equal(list.aiUsed,false);assert.equal(list.macRequired,false);
});

test('central RPI respeita a transação dos lotes e não dispara histórico como novidade',async t=>{
  const f=await stagedFixture(t);
  const {call,stub,edition,storage}=f;
  await watch(call,activeRule);
  await stub.applyEdition(edition,{historical:true});
  assert.equal((await(await watch(call)).json()).unread,0);
  const next={...edition,rpi:'3000',records:edition.records.map((r,i)=>({...r,brand:'SOLAR '+i}))};
  await stub.queueEdition(next);
  while((await f.getMeta('editionStage')).phase!=='commit')await f.step();
  const before=await(await watch(call)).json();
  assert.equal(before.unread,0);assert.equal(before.pending,'3000');
  assert.equal(JSON.stringify(await(await call('/ready')).json()).includes('owner-A'),false);
  await storage.exec("CREATE TRIGGER watch_fail BEFORE UPDATE ON rpi_watches BEGIN SELECT RAISE(ABORT,'rollback'); END");
  assert.equal((await f.step()).failed,true);
  assert.equal((await(await watch(call)).json()).lastRpi,'2999');
  assert.equal((await(await watch(call)).json()).unread,0);
  await storage.exec('DROP TRIGGER watch_fail');
  assert.equal((await f.step()).processed,true);
  const after=await(await watch(call)).json();
  assert.equal(after.lastRpi,'3000');assert.equal(after.unread,16);assert.equal(after.watches[0].dropped,20);
  assert.ok(after.watches[0].events.some(e=>e.kind==='movement'));
  assert.equal(await f.getMeta('watchDraft'),null);
});

test('vigência usa a ficha oficial, separa referências antigas e evita avisos diários repetidos',async t=>{
  const {call,storage,stub}=await stagedFixture(t);
  const date=days=>new Date(Date.now()-10800000+days*86400000).toISOString().slice(0,10);
  const profile={brand:'Solar',source:{kind:'official-register'},status:'Registro em vigor',expiryDate:date(100),
    history:[{rpi:'2990',publication_date:'2026-10-20',dispatch_name:'Concessão de registro'}]};
  await storage.exec("INSERT INTO process_profiles VALUES(?,?,?,?,?,?)",'900000001','',profile.brand,JSON.stringify(profile),'2100-01-01','');
  const first=await(await watch(call,activeRule)).json();
  assert.equal(first.unread,1);assert.equal(first.watches[0].history.length,1);
  assert.equal(first.watches[0].events[0].kind,'expiry');
  assert.equal(first.watches[0].expiries['900000001'].next,date(10));
  await stub.reviewForTest(date(10));await stub.reviewForTest(date(11));
  const second=await(await watch(call)).json();
  assert.equal(second.unread,2);assert.match(second.watches[0].events[0].title,/90 dias/);
  await storage.exec("UPDATE meta SET value=? WHERE key='writeBudget'",JSON.stringify({day:new Date().toISOString().slice(0,10),rows:44980}));
  assert.equal((await watch(call,{action:'create',brand:'Teste'})).status,429);
  await stub.reviewForTest(date(71));
  assert.equal((await(await watch(call)).json()).unread,2);
  await storage.exec("UPDATE meta SET value=? WHERE key='writeBudget'",JSON.stringify({day:'2000-01-01',rows:0}));
  profile.expiryDate=date(3500);profile.source.checkedAt=date(60)+'T10:00:00Z';
  await storage.exec("UPDATE process_profiles SET payload=? WHERE number='900000001'",JSON.stringify(profile));
  await stub.reviewForTest(date(71));
  const renewed=await(await watch(call)).json();
  assert.equal(renewed.unread,2);assert.equal(renewed.watches[0].expiries['900000001'].date,date(3500));
});

test('nome apenas em anterioridade gera citação sem atribuir a marca ao pedido',async t=>{
  const {call,stub,edition}=await stagedFixture(t);
  await watch(call,{action:'create',brand:'SÓLAR'});
  await watch(call,{action:'create',numbers:['900000002']},'owner-B');
  const rec={...edition.records[0],brand:'',number:'911111111',dispatches:[
    {code:'IPAS024',name:'Indeferimento do pedido',complementaryText:'Processo 900000002 (SOLAR).'},
    {code:'A',name:'Outro ato',complementaryText:'Sem referências.'}
  ]};
  await stub.applyEdition({...edition,rpi:'3000',records:[rec]});
  for(const uid of ['owner-A','owner-B']){
    const result=await(await watch(call,{},uid)).json();
    assert.equal(result.unread,1);
    const event=result.watches[0].events[0];
    assert.equal(event.kind,'citation');assert.equal(event.number,'911111111');
    assert.equal(event.brand,'');assert.deepEqual(event.references,['900000002']);
  }
});

test('custos: reserva por operação persiste, isola categorias e renova na virada UTC', async t => {
  const day = new Date().toISOString().slice(0,10);
  const quota = {day, rows:100, nativeRowsKnown:100, operations:{textSearch:999, portfolio:100, comparison:100}};
  const {call,storage} = await historyFixture(t,{quota});
  const attempts = await Promise.all([call('/search?q=Nome'),call('/search?q=Nome')]);
  assert.deepEqual(attempts.map(x=>x.status).sort(),[200,429]);
  assert.equal((await call('/portfolio/analyze',{processes:[]})).status,429);
  assert.equal((await call('/owners/compare',{})).status,429);
  assert.equal((await call('/search?number=900000001')).status,200);
  const h=await(await call('/ready')).json();
  assert.deepEqual(h.writeBudget.operations,h.costLimits.dailyOperations);
  assert.equal(h.writeBudget.rows,101);
  await storage.exec('UPDATE meta SET value=? WHERE key=?',JSON.stringify({...h.writeBudget,day:'2000-01-01'}),'writeBudget');
  assert.equal((await call('/portfolio/analyze',{processes:[]})).status,200);
  const after=await(await call('/ready')).json();
  assert.equal(after.writeBudget.day, day);
  assert.deepEqual(after.writeBudget.operations,{portfolio:1});
  assert.equal(after.writeBudget.rows,1);
});

test('custos: gravação que ultrapassaria o teto é revertida, inclusive o contador',async t=>{
  const day=new Date().toISOString().slice(0,10);
  const quota={day,rows:59999,nativeRowsKnown:59999};
  const {call}=await historyFixture(t,{quota});
  assert.equal((await call('/search?q=Nome')).status,429);
  assert.equal((await call('/history/start',{from:2997,to:2999})).status,429);
  const h=await(await call('/ready')).json();
  assert.equal(h.history,null);
  assert.deepEqual(h.writeBudget,quota);
  assert.equal(h.costLimits.dailyWrites,60000);
  assert.equal(h.lastRpi,'2999');
});

test('relatório só encurta o prazo da conta que abriu e libera o arquivo sem atingir o catálogo',async t=>{
  const {call,storage,mf}=await historyFixture(t);
  const ns=await mf.getDurableObjectNamespace('CATALOG'),stub=ns.get(ns.idFromName('catalog-v1'));
  const original=Date.now()+86400000;
  const bytes=zlibSync(strToU8(JSON.stringify({pdf:'PDF sintetico',images:{}})));
  for(const uid of ['A','B','C']){
    const expiry=uid==='C'?Date.now()+60000:original;
    await storage.exec('INSERT INTO comparison_jobs(uid,input,output,expires,due) VALUES(?,?,?,?,?)',uid,'',bytes,expiry,expiry);
  }
  const latest=uid=>call('/owners/report',{uid,action:'latest'});
  const meta=async uid=>JSON.parse(await stub.profileSqlForTest('SELECT expires,due FROM comparison_jobs WHERE uid=?',uid)).rows[0];
  const near=await meta('C');
  assert.equal((await latest('C')).status,200);
  assert.deepEqual(await meta('C'),near);
  const now=Date.now(),first=await(await latest('A')).json();
  assert.equal(first.pdf,'PDF sintetico');
  const end=Date.parse(first.availableUntil);
  assert.ok(end>=now+900000&&end<=Date.now()+900000);
  assert.deepEqual(await meta('A'),{expires:end,due:end});
  const after=await(await call('/ready')).json();
  assert.equal((await(await latest('A')).json()).availableUntil,first.availableUntil);
  assert.equal((await(await call('/ready')).json()).writeBudget.rows,after.writeBudget.rows);
  assert.deepEqual(await meta('B'),{expires:original,due:original});
  await storage.exec("UPDATE comparison_jobs SET expires=0,due=-1 WHERE uid='A'");
  assert.equal((await latest('A')).status,404);
  await stub.runAlarmForTest();
  assert.equal(await meta('A'),undefined);
  assert.deepEqual(await meta('B'),{expires:original,due:original});
  assert.equal((await call('/process/900000001')).status,200);
});

test('saldo esgotado mantém relatório acessível com o vencimento original',async t=>{
  const day=new Date().toISOString().slice(0,10);
  const {call,storage}=await historyFixture(t,{quota:{day,rows:60000,nativeRowsKnown:60000}});
  const expires=Date.now()+3600000;
  await storage.exec('INSERT INTO comparison_jobs(uid,input,output,expires,due) VALUES(?,?,?,?,?)','A','',zlibSync(strToU8('{"pdf":"teste"}')),expires,expires);
  const result=await(await call('/owners/report',{uid:'A',action:'latest'})).json();
  assert.equal(result.pdf,'teste');
  assert.equal(Date.parse(result.availableUntil),expires);
});
