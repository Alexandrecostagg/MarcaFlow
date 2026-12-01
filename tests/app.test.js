import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { JSDOM } from 'jsdom';
const dom = new JSDOM(await fs.readFile('public/index.html', 'utf8'), { url: 'http://localhost:3000/' });
for (const key of ['window', 'document', 'localStorage', 'MutationObserver', 'CustomEvent', 'FormData', 'DOMParser', 'getComputedStyle']) globalThis[key] = dom.window[key];
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: dom.window.navigator });
const messages = [];
globalThis.alert = message => messages.push(message);
globalThis.confirm = () => true;
dom.window.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
dom.window.HTMLDialogElement.prototype.close = function () { this.open = false; };
await import('../public/main.js?v=2026.12.01');
const store = await import('../public/store.js?v=2026.12.01');
const { default: Backup } = await import('../public/backup.js?v=2026.12.01');
const imports = await import('../public/imports.js?v=2026.12.01');
const { calculateGRUForRegistration } = await import('../public/gru.js?v=2026.12.01');
const { buildPortalPayload, createPortalToken, portalId } = await import('../public/portal.js?v=2026.12.01');
const click = selector => document.querySelector(selector).click();
const submit = form => form.dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true }));
function fill(form, values) { for (const [name, value] of Object.entries(values)) form.elements[name].value = value; }
test.after(() => { clearInterval(Backup.timer); store.workspaceSession.close(); dom.window.close(); });

test('cadastro e edição de cliente/processo persistem no workspace local', () => {
  click('[data-view="clients"]'); click('#page-new-client');
  const clientForm = document.getElementById('client-form'); fill(clientForm, { name: 'Cliente Sintético', document: 'TESTE', discountCategory: 'nao_elegivel' }); submit(clientForm);
  assert.equal(store.data.clients[0].name, 'Cliente Sintético');
  click('#open-process-modal'); const form = document.getElementById('process-form');
  fill(form, { brand: 'TESTE FLUXO', clientId: store.data.clients[0].id, classes: '35', number: '927845610', nextAction: 'Revisar', specificationType: 'preApproved' }); submit(form);
  assert.equal(store.load().processes[0].brand, 'TESTE FLUXO');
  click('.process-row'); click('#edit-process-btn'); fill(form, { brand: 'TESTE EDITADO' }); submit(form);
  assert.equal(store.load().processes[0].brand, 'TESTE EDITADO');
});

test('anterioridade e busca na carteira submetem sem navegação nem erros', async () => {
  click('[data-view="antteriority"]'); const form = document.getElementById('antteriority-form'); fill(form, { brand: 'TESTE', classes: '35' });
  assert.equal(submit(form), false); assert.match(document.getElementById('antteriority-result').textContent, /Análise de Anterioridade/);
  click('[data-view="search"]'); const search = document.getElementById('automated-search-form'); fill(search, { brand: 'TESTE', classes: '35' }); submit(search);
  await new Promise(resolve => setImmediate(resolve)); assert.match(document.getElementById('automated-search-result').textContent, /TESTE EDITADO/);
});

test('lançamentos financeiros têm criação, edição, exclusão e backup completo', () => {
  click('[data-view="financial"]'); click('#add-honorario'); let form = document.getElementById('financial-entry-form');
  fill(form, { description: 'Honorário de teste', value: '100', date: '2026-12-01', status: 'paid' }); submit(form);
  assert.equal(store.data.financial.honorarios[0].value, 100);
  click('[data-financial-edit]'); form = document.getElementById('financial-entry-form'); fill(form, { value: '120' }); submit(form);
  assert.equal(Backup.snapshot().financial.honorarios[0].value, 120);
  const copy = JSON.stringify({ format: 'marcaflow-backup', version: 2, workspace: Backup.snapshot() });
  click('[data-financial-remove]'); assert.equal(store.data.financial.honorarios.length, 0);
  Backup.importWorkspace(copy); window.render();
  assert.equal(store.load().financial.honorarios[0].value, 120);
});

test('importação de carteira é atômica e reimportar RPI não duplica despachos', async () => {
  const before = JSON.stringify(store.data);
  assert.throws(() => imports.importPortfolio('marca;titular;classes\nPRIMEIRA;Cliente;35\nINVALIDA;;', 'teste.csv'));
  assert.equal(JSON.stringify(store.data), before);
  const xml = await fs.readFile('amostras/RM-DEMO.xml', 'utf8');
  imports.importRpiXml(xml, 'RM-DEMO.xml'); const count = store.data.movements.length;
  imports.importRpiXml(xml, 'RM-DEMO.xml'); assert.equal(store.data.movements.length, count); assert.equal(count, 1);
});

test('publicação antiga não regride status recente e XML sem data é rejeitado', () => {
  const process = store.data.processes[0];
  process.lastPublicationDate = '2026-12-01'; process.status = 'Registrado';
  const report = { rpi: 'ANTERIOR', publicationDate: '2026-01-01', movements: [{ processNumber: process.number, dispatchCode: 'ANTIGO', dispatchName: 'Despacho antigo', status: 'Em exame' }] };
  imports.importMonitorReportJson(JSON.stringify(report), 'anterior.json');
  assert.equal(process.status, 'Registrado'); assert.equal(process.lastPublicationDate, '2026-12-01');
  assert.throws(() => imports.importRpiXml('<revista numero="SEM-DATA"></revista>', 'invalid.xml'), /Data de publicação/);
});

test('restauração malformada é rejeitada antes de alterar a carteira', () => {
  const previous = JSON.stringify(store.data);
  assert.throws(() => Backup.importWorkspace('{"clients":{}}'), /Coleção inválida/);
  assert.equal(JSON.stringify(store.data), previous);
});

test('estimativa exige tipo explícito e usa o código do serviço selecionado', () => {
  const process = store.data.processes[0];
  assert.match(calculateGRUForRegistration({ ...process, specificationType: '' }).error, /confirme/);
  const estimate = calculateGRUForRegistration({ ...process, specificationType: 'free' });
  assert.equal(estimate.code, '394'); assert.equal(estimate.total, 1720); assert.equal(estimate.url, 'https://gru.inpi.gov.br/');
});

test('portal compartilha apenas os campos previstos e tokens imprevisíveis', async () => {
  store.data.clients[0].email = 'privado@example.invalid'; store.data.processes[0].notes = 'NOTAS PRIVADAS';
  const payload = buildPortalPayload(store.data, store.data.clients[0].id);
  assert.equal(JSON.stringify(payload).includes('privado'), false); assert.equal(JSON.stringify(payload).includes('PRIVADAS'), false);
  const a = createPortalToken(), b = createPortalToken(); assert.notEqual(a, b); assert.match(await portalId(a), /^[a-f0-9]{64}$/);
  await assert.rejects(portalId('mf-client-previsivel'));
});

test('trocar de conta e sair limpa a memória e os formulários', async () => {
  const remote = new Map();
  window.marcaFlowCloud = { loadWorkspace: async uid => remote.get(uid) || null, saveWorkspace: async (uid, payload, revision) => { remote.set(uid, { payload: structuredClone(payload), revision: revision + 1 }); return revision + 1; }, watchWorkspace: () => () => {} };
  const change = async uid => { window.dispatchEvent(new CustomEvent('marcaflow:auth', { detail: { user: uid ? { uid } : null } })); await new Promise(resolve => setImmediate(resolve)); };
  await change('A'); assert.equal(store.data.clients.length, 0);
  store.data.clients.push({ id: 'somenteA', name: 'Conta A' }); store.save(); await store.workspaceSession.flush();
  await change('B'); assert.equal(store.data.clients.length, 0);
  assert.equal(document.getElementById('client-form').elements.name.value, '');
  await change('A'); assert.equal(store.data.clients[0].id, 'somenteA');
  await change(null); assert.equal(store.data.clients[0].id === 'somenteA', false);
});
