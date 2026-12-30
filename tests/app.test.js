import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { JSDOM } from 'jsdom';
import { portfolioFixture } from './fixtures/portfolio.js';
const dom = new JSDOM(await fs.readFile('public/index.html', 'utf8'), { url: 'http://localhost:3000/' });
for (const key of ['window', 'document', 'localStorage', 'MutationObserver', 'CustomEvent', 'FormData', 'DOMParser', 'getComputedStyle']) globalThis[key] = dom.window[key];
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: dom.window.navigator });
const messages = [];
const browserErrors = [];
dom.virtualConsole.on('jsdomError', error => browserErrors.push(error));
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
const { generateClientLink } = await import('../public/client-dashboard.js?v=2026.12.01');
const { agentProcessPayload } = await import('../public/agent.js?v=2026.12.01');
const { analyzeAllAgainstTarget, renderAnteriorityReport } = await import('../public/antteriority.js?v=2026.12.01');
const click = selector => document.querySelector(selector).click();
const submit = form => form.dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true }));
function fill(form, values) { for (const [name, value] of Object.entries(values)) form.elements[name].value = value; }
function change(selector, value, type = 'change') {
  const element = document.querySelector(selector); element.value = value;
  element.dispatchEvent(new dom.window.Event(type, { bubbles: true }));
}
function resetListFilters() {
  window.view = 'processes'; window.render();
  for (const id of ['status-filter', 'stage-filter', 'class-filter']) document.getElementById(id).value = '';
  change('#status-filter', ''); change('#global-search', '', 'input');
}
function usePortfolio(t, sizes) {
  const previous = structuredClone(store.data);
  store.setData(portfolioFixture(sizes)); resetListFilters();
  t.after(() => { store.setData(previous); resetListFilters(); });
}
function blockWorkspaceStorage(t) {
  const prototype = dom.window.Storage.prototype, original = prototype.setItem;
  let blocked = true;
  prototype.setItem = function (key, value) {
    if (blocked && key.startsWith('marcaflow-v2:') && !key.includes(':backup:')) throw new dom.window.DOMException('Synthetic quota', 'QuotaExceededError');
    return original.call(this, key, value);
  };
  t.after(() => { prototype.setItem = original; });
  return () => { blocked = false; };
}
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
  assert.equal(submit(form), false);
  const anteriorityText = document.getElementById('antteriority-result').textContent;
  assert.match(anteriorityText, /Análise de Anterioridade/);
  assert.match(anteriorityText, /Triagem heurística/);
  assert.equal(anteriorityText.includes('undefined'), false);
  click('[data-view="search"]'); const search = document.getElementById('automated-search-form'); fill(search, { brand: 'TESTE', classes: '35' }); submit(search);
  await new Promise(resolve => setImmediate(resolve)); assert.match(document.getElementById('automated-search-result').textContent, /TESTE EDITADO/);
});

test('busca por CNPJ mostra titular, situação, andamento, vigência e fonte sem chamar IA', async t => {
  const previousFetch = globalThis.fetch, previousCloud = window.marcaFlowCloud;
  t.after(() => { globalThis.fetch = previousFetch; window.marcaFlowCloud = previousCloud; });
  const calls = [];
  window.marcaFlowCloud = { getIdToken: async () => 'synthetic-token' };
  globalThis.fetch = async (url, options) => {
    calls.push({ url, body: JSON.parse(options.body) });
    return Response.json({ document: '12ABC34501DE35', results: [{ number: '900000001', brand: '<script>teste</script>', holders: 'TITULAR SINTÉTICO', ownerDocument: '12ABC34501DE35', status: 'Registrada', statusSource: 'Catálogo público', expiryDate: '2027-08-05', source: { url: 'https://marcas.app/marcas/900000001/marca-900000001/', name: 'MarcasApp', checkedAt: '2026-12-29T00:00:00Z' }, timeline: [{ rpi: '2999', publication_date: '2026-12-22', dispatch_name: 'Concessão de registro', dispatch_code: 'IPAS158' }] }] });
  };
  click('[data-view="search"]'); const form = document.getElementById('owner-search-form');
  fill(form, { cnpj: '12.ABC.345/01DE-35' }); submit(form);
  await new Promise(resolve => setImmediate(resolve)); await new Promise(resolve => setImmediate(resolve));
  const result = document.getElementById('owner-search-result');
  assert.match(result.textContent, /TITULAR SINTÉTICO/); assert.match(result.textContent, /05\/08\/2027/); assert.match(result.textContent, /Concessão de registro/); assert.match(result.textContent, /Confirmação oficial atual pendente/);
  assert.equal(result.querySelector('script'), null); assert.equal(calls.length, 1); assert.equal(calls[0].url, '/api/inpi-search'); assert.equal(calls[0].body.cnpj, '12ABC34501DE35');
  fill(form, { cnpj: '12ABC34501DE34' }); submit(form); assert.match(result.textContent, /CNPJ válido/); assert.equal(calls.length, 1);
});

test('comparação de empresas consulta três CNPJs e mostra relatório com a titularidade de terceiro separada',async t=>{
  const oldFetch=globalThis.fetch,oldCloud=window.marcaFlowCloud;t.after(()=>{globalThis.fetch=oldFetch;window.marcaFlowCloud=oldCloud;});
  window.marcaFlowCloud={getIdToken:async()=>'synthetic'};const calls=[];
  const companies=['12ABC34501DE35','11222333000181','11444777000161'].map(document=>({document,results:[],selected:[],statusCounts:{},sourceQueryCompleted:true}));
  globalThis.fetch=async(url,options)=>{const body=JSON.parse(options.body);calls.push({url,body});return Response.json(url==='/api/inpi-search'?{results:[],lookup:{queryCompleted:true}}:{availableUntil:'2026-12-29T00:15:00Z',generatedAt:'2026-12-29T00:00:00Z',focus:'MARCA',companies,matches:[],conclusions:['Fabricante pode ser distinto do titular registral.'],limitations:['Consulta preliminar.'],legalSources:[],citedProcesses:[{number:'900000099',process:{holders:'TERCEIRO SINTETICO',brand:'MARCA',status:'Registrada'}}]});};
  click('[data-view="search"]');const form=document.getElementById('company-comparison-form');click('#add-company');click('#add-company');click('#remove-company');fill(form,{company3:companies[2].document,leftCnpj:companies[0].document,rightCnpj:companies[1].document,focus:'MARCA'});submit(form);await new Promise(resolve=>setImmediate(resolve));await new Promise(resolve=>setImmediate(resolve));
  const result=document.getElementById('company-comparison-result');assert.match(result.textContent,/Cópia na nuvem disponível até/);assert.match(result.textContent,/TERCEIRO SINTETICO/);assert.match(result.textContent,/não é atribuído automaticamente/);assert.ok(result.querySelector('#download-company-report'));assert.deepEqual(calls[0].body.documents,companies.map(c=>c.document));assert.equal(calls[0].body.action,'generate');assert.equal(calls.filter(c=>c.url==='/api/inpi-compare').length,1);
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

for (const [kind, button] of [['honorarios', '#add-honorario'], ['grus', '#add-gru']]) {
  test(`trocar o processo de ${kind} atualiza também o cliente do lançamento`, t => {
    const previous = structuredClone(store.data);
    t.after(() => { store.setData(previous); store.save(); window.render(); });
    store.setData({ ...previous, clients: [{ id: 'finance-c1', name: 'Cliente um' }, { id: 'finance-c2', name: 'Cliente dois' }], processes: [
      { id: 'finance-p1', clientId: 'finance-c1', brand: 'Processo um' }, { id: 'finance-p2', clientId: 'finance-c2', brand: 'Processo dois' }
    ], financial: { honorarios: [], faturas: [], grus: [], expenses: [] } });
    click('[data-view="financial"]'); click(button);
    let form = document.getElementById('financial-entry-form');
    fill(form, { description: 'Lançamento sintético', value: '25.30', date: '2026-12-02', processId: 'finance-p1' }); submit(form);
    const entry = store.data.financial[kind][0]; assert.equal(entry.clientId, 'finance-c1');
    click(`[data-financial-edit="${kind}:${entry.id}"]`); form = document.getElementById('financial-entry-form');
    fill(form, { description: 'Lançamento transferido', processId: 'finance-p2' }); submit(form);
    const saved = store.load().financial[kind][0];
    assert.equal(saved.processId, 'finance-p2'); assert.equal(saved.clientId, 'finance-c2');
    click(`[data-financial-edit="${kind}:${entry.id}"]`); form = document.getElementById('financial-entry-form');
    const release = blockWorkspaceStorage(t);
    fill(form, { processId: 'finance-p1' }); submit(form);
    assert.equal(store.workspaceSession.status, 'unsaved');
    const cached = JSON.parse(localStorage.getItem(store.workspaceKey(null))).payload.financial[kind][0];
    assert.equal(cached.clientId, 'finance-c2');
    release(); submit(form);
    assert.equal(store.load().financial[kind].length, 1);
    assert.equal(store.load().financial[kind][0].id, entry.id);
    assert.equal(store.load().financial[kind][0].processId, 'finance-p1');
    assert.equal(store.load().financial[kind][0].clientId, 'finance-c1');
    assert.equal(store.workspaceSession.hasUnpersistedChanges, false);
  });
}

test('fatura vencida participa do saldo a receber e mantém o status ao editar', t => {
  const previous = structuredClone(store.data);
  t.after(() => { store.setData(previous); store.save(); window.render(); });
  const financial = { honorarios: [], faturas: [
    { id: 'overdue-invoice', clientId: previous.clients[0].id, items: [{ description: 'Fatura vencida sintética', value: 75 }], total: 75, status: 'overdue', dueDate: '2026-01-01' },
    { id: 'cancelled-invoice', clientId: previous.clients[0].id, items: [{ description: 'Cancelada', value: 200 }], total: 200, status: 'cancelled' }
  ], grus: [], expenses: [] };
  store.setData({ ...previous, financial });
  assert.equal(window.calculateFinancialTotals().honorariosPending, 75);
  click('[data-view="financial"]'); click('[data-financial-edit="faturas:overdue-invoice"]');
  const form = document.getElementById('financial-entry-form');
  assert.equal(form.elements.status.value, 'overdue');
  fill(form, { description: 'Descrição revisada' }); submit(form);
  assert.equal(store.load().financial.faturas[0].status, 'overdue');
  assert.equal(window.calculateFinancialTotals().honorariosPending, 75);
});

test('GRU mantém descrição, código, data e comprovante no cadastro e backup', t => {
  const previous = structuredClone(store.data);
  t.after(() => { store.setData(previous); store.save(); window.render(); });
  click('[data-view="financial"]'); click('#add-gru');
  let form = document.getElementById('financial-entry-form');
  fill(form, { processId: store.data.processes[0].id, description: 'GRU sintética de teste', value: '12.30', status: 'paid', date: '2026-11-20', code: 'QA-GRU', receipt: 'Referência sintética' }); submit(form);
  const entry = store.load().financial.grus.at(-1);
  assert.equal(entry.description, 'GRU sintética de teste');
  assert.equal(entry.paymentDate, '2026-11-20'); assert.equal(entry.code, 'QA-GRU');
  assert.equal(entry.receipt, 'Referência sintética'); assert.equal(entry.value, 12.3);
  assert.equal(JSON.parse(JSON.stringify(Backup.snapshot())).financial.grus.at(-1).description, entry.description);
  click(`[data-financial-edit="grus:${entry.id}"]`); form = document.getElementById('financial-entry-form');
  assert.equal(form.elements.description.value, entry.description);
  assert.equal(form.elements.code.value, entry.code); assert.equal(form.elements.receipt.value, entry.receipt);
  assert.equal(form.elements.date.value, entry.paymentDate);
  fill(form, { description: 'GRU revisada' }); submit(form);
  assert.equal(store.load().financial.grus.at(-1).description, 'GRU revisada');
});

test('fatura soma itens em centavos e preserva o total na serialização', t => {
  const previous = structuredClone(store.data);
  t.after(() => { store.setData(previous); store.save(); window.render(); });
  const invoice = window.addFatura(store.data.clients[0].id, [{ description: 'Item A', value: 0.1 }, { description: 'Item B', value: 0.2 }]);
  assert.equal(invoice.total, 0.3);
  const exported = JSON.parse(JSON.stringify(Backup.snapshot())).financial.faturas.find(item => item.id === invoice.id);
  assert.equal(exported.total, 0.3); assert.deepEqual(exported.items.map(item => item.value), [0.1, 0.2]);
});

test('editar status, cliente e data da fatura preserva todos os itens e seus metadados', t => {
  const previous = structuredClone(store.data);
  t.after(() => { store.setData(previous); store.save(); window.render(); });
  store.data.clients.push({ id: 'invoice-client-two', name: 'Novo cliente da fatura' });
  const items = [{ id: 'item-a', description: 'Serviço A', value: 10.1, reference: 'QA-A' }, { id: 'item-b', description: 'Serviço B', value: 20.2, reference: 'QA-B' }];
  const invoice = window.addFatura(store.data.clients[0].id, items, { status: 'pending', dueDate: '2026-12-10' });
  click('[data-view="financial"]'); click(`[data-financial-edit="faturas:${invoice.id}"]`);
  const form = document.getElementById('financial-entry-form');
  fill(form, { status: 'paid', date: '2026-12-15', clientId: 'invoice-client-two' }); submit(form);
  const saved = store.load().financial.faturas.find(item => item.id === invoice.id);
  assert.deepEqual(saved.items, items);
  assert.equal(saved.total, 30.3); assert.equal(saved.status, 'paid'); assert.equal(saved.dueDate, '2026-12-15');
  assert.equal(saved.clientId, 'invoice-client-two'); assert.equal(saved.clientName, 'Novo cliente da fatura');
});

test('editar valores dos itens recalcula total e recupera falha de quota sem duplicar a fatura', t => {
  const previous = structuredClone(store.data);
  t.after(() => { store.setData(previous); store.save(); window.render(); });
  const invoice = window.addFatura(store.data.clients[0].id, [{ id: 'a', description: 'Item A', value: 1.1 }, { id: 'b', description: 'Item B', value: 2.2, reference: 'PRESERVAR' }]);
  const count = store.data.financial.faturas.length;
  click('[data-view="financial"]'); click(`[data-financial-edit="faturas:${invoice.id}"]`);
  const form = document.getElementById('financial-entry-form');
  assert.equal(form.elements.value.readOnly, true);
  fill(form, { 'invoice-description-1': 'Item B revisado', 'invoice-value-0': '0.20', 'invoice-value-1': '0.10' });
  form.elements['invoice-value-1'].dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  assert.equal(form.elements.value.value, '0.30');
  const release = blockWorkspaceStorage(t); submit(form);
  assert.equal(store.workspaceSession.status, 'unsaved'); assert.equal(form.isConnected, true);
  assert.equal(JSON.parse(localStorage.getItem(store.workspaceKey(null))).payload.financial.faturas.find(item => item.id === invoice.id).total, 3.3);
  release(); fill(form, { 'invoice-value-1': '0.40' }); submit(form);
  const saved = JSON.parse(JSON.stringify(Backup.snapshot())).financial.faturas.find(item => item.id === invoice.id);
  assert.equal(saved.total, 0.6); assert.equal(saved.items.length, 2);
  assert.equal(saved.items[1].description, 'Item B revisado'); assert.equal(saved.items[1].reference, 'PRESERVAR');
  assert.equal(saved.items[1].id, 'b'); assert.equal(store.load().financial.faturas.length, count);
  assert.equal(Object.keys(saved).some(key => key.startsWith('invoice-')), false);
});

test('item inválido não altera a fatura nem a cópia salva', t => {
  const previous = structuredClone(store.data);
  t.after(() => { store.setData(previous); store.save(); window.render(); });
  const invoice = window.addFatura(store.data.clients[0].id, [{ description: 'Item A', value: 10 }, { description: 'Item B', value: 20 }]);
  const before = structuredClone(invoice), cached = localStorage.getItem(store.workspaceKey(null)), errors = browserErrors.length;
  click('[data-view="financial"]'); click(`[data-financial-edit="faturas:${invoice.id}"]`);
  const form = document.getElementById('financial-entry-form');
  fill(form, { 'invoice-value-1': '-1' }); submit(form);
  assert.match(messages.at(-1), /valor positivo/); assert.deepEqual(invoice, before);
  fill(form, { 'invoice-value-1': '20', 'invoice-description-1': '   ' }); submit(form);
  assert.match(messages.at(-1), /descrição de cada item/); assert.deepEqual(invoice, before);
  assert.equal(localStorage.getItem(store.workspaceKey(null)), cached); assert.equal(browserErrors.length, errors);
});

test('totais financeiros e renda líquida somam centavos sem resíduos decimais', t => {
  const previous = structuredClone(store.data);
  t.after(() => { store.setData(previous); store.save(); window.render(); });
  store.setData({ ...previous, financial: {
    honorarios: [{ id: 'h1', value: 0.1, status: 'paid' }, { id: 'h2', value: 0.2, status: 'paid' }, { id: 'hp', value: 0.1, status: 'pending' }, { id: 'hc', value: 50, status: 'cancelled' }],
    faturas: [{ id: 'f1', total: 0.1, status: 'paid' }, { id: 'f2', total: 0.2, status: 'paid' }, { id: 'fv', total: 0.2, status: 'overdue' }, { id: 'fc', total: 50, status: 'cancelled' }],
    grus: [{ id: 'g1', value: 0.1 }, { id: 'g2', value: 0.2 }], expenses: [{ id: 'e1', value: 0.1 }, { id: 'e2', value: 0.2 }]
  } });
  assert.deepEqual(window.calculateFinancialTotals(), { honorariosPaid: 0.3, honorariosPending: 0.3, faturasPaid: 0.3, grusPaid: 0.3, expenses: 0.3, netIncome: 0.3 });
});

test('importação de carteira é atômica e reimportar RPI não duplica despachos', async () => {
  const before = JSON.stringify(store.data);
  assert.throws(() => imports.importPortfolio('marca;titular;classes\nPRIMEIRA;Cliente;35\nINVALIDA;;', 'teste.csv'));
  assert.equal(JSON.stringify(store.data), before);
  const xml = await fs.readFile('amostras/RM-DEMO.xml', 'utf8');
  imports.importRpiXml(xml, 'RM-DEMO.xml'); const count = store.data.movements.length;
  imports.importRpiXml(xml, 'RM-DEMO.xml'); assert.equal(store.data.movements.length, count); assert.equal(count, 1);
});

for (const blankColumns of [false, true]) {
  test(`reimportar CSV preserva dados opcionais ${blankColumns ? 'vazios' : 'ausentes'} sem duplicar processo`, t => {
    const previous = structuredClone(store.data);
    t.after(() => { store.setData(previous); store.save(); resetListFilters(); });
    const process = store.data.processes[0], owner = store.data.clients.find(item => item.id === process.clientId);
    const preserved = { status: 'Registrado', flowStage: 'Registro', notes: 'Observação a preservar', legalDeadline: '2027-01-15', internalDeadline: '2027-01-10', lastRpi: 'RPI QA', lastPublicationDate: '2026-12-02', lastDispatchCode: 'QA', lastDispatchName: 'Registro sintético', specification: 'Especificação a preservar', filingDate: '2026-01-05', nextAction: 'Próxima ação a preservar' };
    Object.assign(process, preserved); store.save();
    const count = store.data.processes.length;
    const header = 'numero_processo;marca;titular;classes' + (blankColumns ? ';status;observacoes;prazo_legal;prazo_interno;ultima_rpi;data_publicacao;nome_despacho;etapa' : '');
    const row = `${process.number};MARCA REVISADA;${owner.name};42` + (blankColumns ? ';;;;;;;;' : '');
    imports.importPortfolio(header + '\n' + row, 'atualizacao.csv');
    const saved = store.load().processes.find(item => item.id === process.id);
    assert.equal(store.data.processes.length, count); assert.equal(saved.brand, 'MARCA REVISADA'); assert.equal(saved.classes, '42');
    for (const [key, value] of Object.entries(preserved)) assert.equal(saved[key], value, key);
    assert.deepEqual(store.load().financial, previous.financial);
  });
}

test('carteira JSON aceita número de processo numérico e atualiza somente campos preenchidos', t => {
  const previous = structuredClone(store.data);
  t.after(() => { store.setData(previous); store.save(); resetListFilters(); });
  const process = store.data.processes[0], owner = store.data.clients.find(item => item.id === process.clientId);
  Object.assign(process, { status: 'Registrado', notes: 'Antes', legalDeadline: '2027-01-15' }); store.save();
  const count = store.data.processes.length;
  imports.importPortfolio(JSON.stringify({ processes: [{ number: Number(process.number), brand: 'JSON REVISADO', client: owner.name, classes: '35', notes: 'Depois', nextAction: 'Conferir atualização' }] }), 'carteira.json');
  const saved = store.load().processes.find(item => item.id === process.id);
  assert.equal(store.data.processes.length, count); assert.equal(saved.number, String(Number(process.number)));
  assert.equal(saved.notes, 'Depois'); assert.equal(saved.nextAction, 'Conferir atualização');
  assert.equal(saved.status, 'Registrado'); assert.equal(saved.legalDeadline, '2027-01-15');
});

test('número de processo malformado em JSON rejeita o lote sem aplicar a linha anterior', () => {
  const before = structuredClone(store.data), cached = localStorage.getItem(store.workspaceKey(null));
  for (const number of [null, {}, [927845610], 927845610.5, -927845610, 1e30]) {
    const records = [{ number: '999999998', brand: 'LINHA VALIDA', client: 'Cliente sintético', classes: '35' }, { number, brand: 'LINHA INVALIDA', client: 'Cliente sintético', classes: '35' }];
    assert.throws(() => imports.importPortfolio(JSON.stringify(records), 'lote.json'), /Número de processo inválido/);
    assert.deepEqual(store.data, before); assert.equal(localStorage.getItem(store.workspaceKey(null)), cached);
  }
});

for (const field of ['filingDate', 'legalDeadline', 'internalDeadline', 'lastPublicationDate']) {
  test(`carteira JSON rejeita ${field} inválido antes de alterar dados ou cache`, t => {
    const previous = structuredClone(store.data), cached = localStorage.getItem(store.workspaceKey(null));
    t.after(() => { store.setData(previous); store.save(); resetListFilters(); });
    const process = store.data.processes[0], owner = store.data.clients.find(item => item.id === process.clientId);
    for (const invalid of ['2026-02-30', '2026-13-01', '03/12/2026', 'data-invalida', {}, true, 20261203]) {
      const record = { number: process.number, brand: 'NÃO APLICAR', client: owner.name, classes: '35', [field]: invalid };
      assert.throws(() => imports.importPortfolio(JSON.stringify([record]), 'data-invalida.json'), /Data inválida/i);
      assert.deepEqual(store.data, previous); assert.equal(localStorage.getItem(store.workspaceKey(null)), cached);
    }
  });
}

test('CSV com data inválida rejeita todas as linhas do lote', t => {
  const previous = structuredClone(store.data), cached = localStorage.getItem(store.workspaceKey(null));
  t.after(() => { store.setData(previous); store.save(); resetListFilters(); });
  for (const column of ['data_deposito', 'prazo_legal', 'prazo_interno', 'data_publicacao']) {
    const csv = `numero_processo;marca;titular;classes;${column}\n999999987;LINHA VALIDA;Titular data sintética;35;2026-12-03\n999999988;LINHA INVALIDA;Titular data sintética;35;2026-02-30`;
    assert.throws(() => imports.importPortfolio(csv, 'lote-data-invalida.csv'), /Data inválida/i);
    assert.deepEqual(store.data, previous); assert.equal(localStorage.getItem(store.workspaceKey(null)), cached);
  }
});

test('carteira aceita datas válidas de ano bissexto em todos os campos', t => {
  const previous = structuredClone(store.data);
  t.after(() => { store.setData(previous); store.save(); resetListFilters(); });
  const record = { number: '999999986', brand: 'MARCA BISSEXTA', client: 'Titular data sintética', classes: '35', filingDate: '2028-02-29', lastPublicationDate: '2028-02-29', legalDeadline: '2028-02-29', internalDeadline: '2028-02-29' };
  imports.importPortfolio(JSON.stringify([record]), 'data-valida.json');
  const saved = store.load().processes.find(item => item.number === record.number);
  for (const field of ['filingDate', 'lastPublicationDate', 'legalDeadline', 'internalDeadline']) assert.equal(saved[field], record[field]);
});

test('datas nulas ou vazias no JSON não apagam datas existentes do processo', t => {
  const previous = structuredClone(store.data);
  t.after(() => { store.setData(previous); store.save(); resetListFilters(); });
  const process = store.data.processes[0], owner = store.data.clients.find(item => item.id === process.clientId);
  const dates = { filingDate: '2026-01-10', lastPublicationDate: '2026-12-02', legalDeadline: '2027-01-10', internalDeadline: '2027-01-05' };
  Object.assign(process, dates); store.save();
  imports.importPortfolio(JSON.stringify([{ number: process.number, brand: process.brand, client: owner.name, classes: process.classes, filingDate: null, lastPublicationDate: '', legalDeadline: null, internalDeadline: '' }]), 'datas-vazias.json');
  const saved = store.load().processes.find(item => item.id === process.id);
  for (const [field, value] of Object.entries(dates)) assert.equal(saved[field], value);
});

function useSameNameClients(t) {
  const previous = structuredClone(store.data);
  t.after(() => { store.setData(previous); store.save(); resetListFilters(); });
  store.setData({ ...previous, clients: [
    { id: 'same-name-1', name: 'Titular sintético igual', document: '000.000.000-01' },
    { id: 'same-name-2', name: 'Titular sintético igual', document: '000.000.000-02' }
  ], processes: [{ id: 'known-owner-process', number: '999999990', brand: 'MARCA EXISTENTE', classes: '35', clientId: 'same-name-2' }] });
  store.save();
}

test('documento prevalece sobre nome igual e aceita diferenças de pontuação', t => {
  useSameNameClients(t);
  imports.importPortfolio('numero_processo;marca;titular;classes;cpf_cnpj\n999999991;MARCA DOCUMENTO;Titular sintético igual;35;00000000002', 'documento.csv');
  assert.equal(store.load().processes.find(item => item.number === '999999991').clientId, 'same-name-2');
  assert.equal(store.load().clients.length, 2);
  assert.equal(buildPortalPayload(store.data, 'same-name-1').processes.length, 0);
  assert.ok(buildPortalPayload(store.data, 'same-name-2').processes.some(item => item.brand === 'MARCA DOCUMENTO'));
});

test('documento diferente cria outro cliente mesmo quando o nome coincide', t => {
  useSameNameClients(t);
  imports.importPortfolio('numero_processo;marca;titular;classes;cpf_cnpj\n999999992;NOVO TITULAR;Titular sintético igual;35;00000000003', 'novo-documento.csv');
  const owner = store.load().clients.find(item => item.document === '00000000003');
  assert.ok(owner); assert.equal(store.load().clients.length, 3);
  assert.equal(store.load().processes.find(item => item.number === '999999992').clientId, owner.id);
  assert.equal(store.load().clients.find(item => item.id === 'same-name-1').document, '000.000.000-01');
});

test('nome ambíguo sem documento rejeita o lote sem aplicar a linha anterior', t => {
  useSameNameClients(t);
  const before = structuredClone(store.data), cached = localStorage.getItem(store.workspaceKey(null));
  const csv = 'numero_processo;marca;titular;classes\n999999993;VALIDA;Outro titular sintético;35\n999999994;AMBIGUA;Titular sintético igual;35';
  assert.throws(() => imports.importPortfolio(csv, 'ambiguo.csv'), /ambíguo|CPF.*CNPJ/i);
  assert.deepEqual(store.data, before); assert.equal(localStorage.getItem(store.workspaceKey(null)), cached);
});

test('reimportação sem documento mantém o cliente conhecido entre titulares de mesmo nome', t => {
  useSameNameClients(t);
  imports.importPortfolio('numero_processo;marca;titular;classes\n999999990;MARCA REVISADA;Titular sintético igual;42', 'vinculo.csv');
  assert.equal(store.load().processes[0].clientId, 'same-name-2');
  assert.equal(store.load().processes[0].brand, 'MARCA REVISADA'); assert.equal(store.load().clients.length, 2);
});

test('documento duplicado em dois clientes exige revisão em vez de escolher o primeiro', t => {
  useSameNameClients(t); store.data.clients[1].document = '00000000001'; store.save();
  const before = structuredClone(store.data);
  const csv = 'numero_processo;marca;titular;classes;cpf_cnpj\n999999995;DOCUMENTO DUPLICADO;Titular sintético igual;35;000.000.000-01';
  assert.throws(() => imports.importPortfolio(csv, 'duplicado.csv'), /mesmo documento|duplicado/i);
  assert.deepEqual(store.data, before);
});

test('documento de titular malformado rejeita o lote sem alterações parciais', t => {
  useSameNameClients(t);
  const before = structuredClone(store.data), cached = localStorage.getItem(store.workspaceKey(null));
  for (const clientDocument of [null, {}, [123], -1, 0.5, 1e30, '...']) {
    const records = [{ number: '999999996', brand: 'LINHA VALIDA', client: 'Outro titular', classes: '35' }, { number: '999999997', brand: 'LINHA INVALIDA', client: 'Titular sintético igual', classes: '35', clientDocument }];
    assert.throws(() => imports.importPortfolio(JSON.stringify(records), 'documento-invalido.json'), /Documento do titular inválido/);
    assert.deepEqual(store.data, before); assert.equal(localStorage.getItem(store.workspaceKey(null)), cached);
  }
});

test('editar processo mantém a última publicação e impede regressão por RPI antiga', t => {
  const previous = structuredClone(store.data);
  t.after(() => { store.setData(previous); store.save(); resetListFilters(); });
  const process = store.data.processes[0];
  imports.importMonitorReportJson(JSON.stringify({ rpi: 'QA-RECENTE', publicationDate: '2026-12-02', movements: [{
    processNumber: process.number, dispatchCode: 'QA-REGISTRO', dispatchName: 'Registro sintético',
    status: 'Registrado', legalDeadline: '2027-01-20', internalDeadline: '2027-01-10'
  }] }), 'recente.json');
  const publication = Object.fromEntries(['lastRpi', 'lastDispatchCode', 'lastDispatchName', 'lastPublicationDate'].map(key => [key, process[key]]));
  resetListFilters(); click('.process-row'); click('#edit-process-btn');
  const form = document.getElementById('process-form');
  fill(form, { notes: 'Anotação após importação', nextAction: 'Conferir documento sintético' }); submit(form);
  const saved = store.load().processes.find(item => item.id === process.id);
  for (const [key, value] of Object.entries(publication)) assert.equal(saved[key], value, key);
  assert.equal(saved.notes, 'Anotação após importação');
  assert.equal(saved.nextAction, 'Conferir documento sintético');
  imports.importMonitorReportJson(JSON.stringify({ rpi: 'QA-ANTERIOR', publicationDate: '2026-01-01', movements: [{
    processNumber: process.number, dispatchCode: 'QA-ANTIGO', dispatchName: 'Exame anterior', status: 'Em exame',
    legalDeadline: '2026-02-01', internalDeadline: '2026-01-20'
  }] }), 'anterior-apos-edicao.json');
  imports.importRpiXml(`<revista numero="QA-XML-ANTIGA" data="03/01/2026"><processo numero="${process.number}"><despachos><despacho codigo="QA-XML-ANTIGO" nome="Exigência formal"/></despachos></processo></revista>`, 'anterior-apos-edicao.xml');
  const current = store.load().processes.find(item => item.id === process.id);
  assert.equal(current.status, 'Registrado');
  assert.equal(current.legalDeadline, '2027-01-20');
  assert.equal(current.internalDeadline, '2027-01-10');
  for (const [key, value] of Object.entries(publication)) assert.equal(current[key], value, key);
  assert.ok(store.load().movements.some(item => item.dispatchCode === 'QA-ANTIGO'));
  assert.ok(store.load().movements.some(item => item.dispatchCode === 'QA-XML-ANTIGO'));
});

test('relatório RPI rejeita datas de publicação impossíveis sem alterar a carteira', () => {
  const before = structuredClone(store.data), cached = localStorage.getItem(store.workspaceKey(null));
  for (const publicationDate of ['2026-02-30', '2025-02-29', '2026-04-31', '2026-13-01', '2026-00-10', '2026-01-00']) {
    assert.throws(() => imports.importMonitorReportJson(JSON.stringify({ rpi: 'QA-DATA', publicationDate, movements: [] }), 'data-invalida.json'), /data de publicação válida/i);
    assert.deepEqual(store.data, before); assert.equal(localStorage.getItem(store.workspaceKey(null)), cached);
  }
});

for (const field of ['publicationDate', 'legalDeadline', 'internalDeadline']) {
  test(`data inválida em ${field} rejeita todas as movimentações antes de alterar o processo`, () => {
    const before = structuredClone(store.data), cached = localStorage.getItem(store.workspaceKey(null));
    const number = store.data.processes[0].number;
    for (const invalid of ['2026-02-30', '2026-13-01', 'data-invalida', [], false, 0]) {
      const report = { rpi: 'QA-DATA-MOVIMENTO', publicationDate: '2026-12-03', movements: [
        { processNumber: number, dispatchCode: 'VALIDO', status: 'Deferido' },
        { processNumber: number, dispatchCode: 'INVALIDO', status: 'Indeferido', [field]: invalid }
      ] };
      assert.throws(() => imports.importMonitorReportJson(JSON.stringify(report), 'movimento-invalido.json'), /data inválida/i);
      assert.deepEqual(store.data, before); assert.equal(localStorage.getItem(store.workspaceKey(null)), cached);
    }
  });
}

test('relatório RPI aceita ano bissexto e datas opcionais vazias sem perder a publicação', t => {
  const previous = structuredClone(store.data);
  t.after(() => { store.setData(previous); store.save(); resetListFilters(); });
  const process = store.data.processes[0];
  imports.importMonitorReportJson(JSON.stringify({ rpi: 'QA-BISSEXTO', publicationDate: '2028-02-29', movements: [
    { processNumber: process.number, dispatchCode: 'QA-LEAP', status: 'Registrado', publicationDate: '', legalDeadline: null, internalDeadline: '' }
  ] }), 'bissexto.json');
  assert.equal(store.load().processes.find(item => item.id === process.id).lastPublicationDate, '2028-02-29');
});

test('XML rejeita data impossível ou inválida antes de registrar a importação', () => {
  const before = structuredClone(store.data), cached = localStorage.getItem(store.workspaceKey(null));
  for (const date of ['30/02/2026', '31/04/2026', '29/02/2025', '2026-13-01', 'data-invalida']) {
    assert.throws(() => imports.importRpiXml(`<revista numero="QA-DATA-XML" data="${date}"></revista>`, 'data-invalida.xml'), /Data de publicação inválida/);
    assert.deepEqual(store.data, before); assert.equal(localStorage.getItem(store.workspaceKey(null)), cached);
  }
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

test('paginação permite acessar todos os processos sem duplicar nem omitir e preserva foco', t => {
  usePortfolio(t, { clients: 51, processes: 80 });
  const seen = [];
  for (let page = 1; page <= 4; page++) {
    change('#processes-page-select', String(page));
    const rows = [...document.querySelectorAll('#process-table .process-row')];
    assert.equal(rows.length, page === 4 ? 5 : 25);
    seen.push(...rows.map(row => row.dataset.id));
    assert.equal(document.activeElement.id, 'processes-page-select');
  }
  assert.equal(new Set(seen).size, 80); assert.equal(seen[79], 'synthetic-p-79');
  assert.equal(document.getElementById('processes-page-next').disabled, true);
  click('#processes-page-previous');
  assert.equal(document.activeElement.id, 'processes-page-previous');
  assert.equal(document.querySelector('.process-row').dataset.id, 'synthetic-p-50');
  store.data.processes = store.data.processes.slice(0, 10); window.render();
  assert.equal(document.querySelectorAll('.process-row').length, 10);
  assert.equal(document.getElementById('processes-page-select').value, '1');
});

test('busca e atualização da carteira preservam filtros combinados e atualizam o total', t => {
  usePortfolio(t, { clients: 51, processes: 80 });
  change('#processes-page-select', '3');
  change('#status-filter', 'Registrado'); change('#stage-filter', 'Registro'); change('#class-filter', '25');
  assert.equal(document.querySelectorAll('.process-row').length, 13);
  assert.match(document.getElementById('processes-list-summary').textContent, /de 13 processos/);
  change('#global-search', 'Marca Sintética 0009', 'input');
  window.dispatchEvent(new CustomEvent('marcaflow:workspace'));
  assert.equal(document.querySelectorAll('.process-row').length, 1);
  assert.equal(document.querySelector('.process-row').dataset.id, 'synthetic-p-9');
  assert.equal(document.getElementById('status-filter').value, 'Registrado');
  assert.equal(document.getElementById('stage-filter').value, 'Registro');
  assert.equal(document.getElementById('class-filter').value, '25');
  change('#global-search', 'Marca Sintética 0008', 'input');
  assert.equal(document.querySelectorAll('.process-row').length, 0);
  assert.match(document.getElementById('processes-list-summary').textContent, /0–0 de 0 processos/);
  assert.equal(document.getElementById('processes-page-previous').disabled, true);
  assert.equal(document.getElementById('processes-page-next').disabled, true);
  click('#open-process-modal');
  const form = document.getElementById('process-form');
  fill(form, { brand: 'NOVO PROCESSO VISIVEL', clientId: 'synthetic-c-0', classes: '35', nextAction: 'Conferir' }); submit(form);
  assert.match(document.querySelector('.process-row').textContent, /NOVO PROCESSO VISIVEL/);
  assert.equal(document.getElementById('status-filter').value, '');
  assert.equal(document.getElementById('global-search').value, '');
});

test('clientes paginados mostram a contagem completa e exclusão ajusta a última página', t => {
  usePortfolio(t, { clients: 26, processes: 52 });
  click('[data-view="clients"]'); click('#clients-page-next');
  assert.equal(document.querySelectorAll('.client-card').length, 1);
  assert.match(document.querySelector('.client-card-footer').textContent, /2 processo\(s\)/);
  assert.equal(document.activeElement.id, 'clients-list-summary');
  click('[data-client-edit]');
  assert.equal(document.getElementById('client-form').elements.name.value, 'Titular Sintético 0025');
  click('#delete-client-btn');
  assert.equal(document.getElementById('clients-page-select').value, '1');
  assert.equal(document.querySelectorAll('.client-card').length, 25);
  assert.equal(store.data.processes.length, 52);
  change('#global-search', 'Titular Sintético 0009', 'input');
  assert.equal(document.querySelectorAll('.client-card').length, 1);
  assert.match(document.getElementById('clients-list-summary').textContent, /de 1 cliente/);
  click('#page-new-client');
  const form = document.getElementById('client-form');
  fill(form, { name: 'NOVO CLIENTE VISIVEL', document: 'TESTE', discountCategory: 'nao_elegivel' }); submit(form);
  assert.match(document.querySelector('.client-card').textContent, /NOVO CLIENTE VISIVEL/);
  assert.equal(document.getElementById('global-search').value, '');
  assert.equal(document.getElementById('clients-page-select').value, '2');
});

test('quota mantém formulário e exportação; reenviar cliente não duplica cadastro nem gera erro solto', t => {
  click('[data-view="clients"]'); click('#page-new-client');
  const form = document.getElementById('client-form'), count = store.data.clients.length, errors = browserErrors.length;
  const release = blockWorkspaceStorage(t);
  fill(form, { name: 'CLIENTE QUOTA', document: 'TESTE', discountCategory: 'nao_elegivel' }); submit(form);
  assert.equal(document.getElementById('client-modal').open, true);
  assert.equal(form.elements.name.value, 'CLIENTE QUOTA');
  assert.equal(document.getElementById('cloud-auth-label').textContent, 'Não salvo');
  assert.equal(store.workspaceSession.snapshot().memoryOnly, true);
  assert.equal(store.workspaceSession.snapshot().pending, true);
  assert.equal(Backup.snapshot().clients.at(-1).name, 'CLIENTE QUOTA');
  assert.equal(browserErrors.length, errors);
  release(); fill(form, { name: 'CLIENTE RECUPERADO' }); submit(form);
  assert.equal(store.data.clients.length, count + 1);
  assert.equal(store.load().clients.at(-1).name, 'CLIENTE RECUPERADO');
  assert.equal(store.workspaceSession.hasUnpersistedChanges, false);
  assert.equal(document.getElementById('client-modal').open, false);
});

test('nova tentativa global funciona no modo local e impede troca de conta antes da recuperação', async t => {
  click('[data-view="clients"]'); click('#page-new-client');
  const form = document.getElementById('client-form'), count = store.data.clients.length;
  const release = blockWorkspaceStorage(t);
  fill(form, { name: 'RECUPERAÇÃO LOCAL', discountCategory: 'nao_elegivel' }); submit(form);
  document.getElementById('client-modal').close();
  assert.equal(document.getElementById('retry-sync').hidden, false);
  assert.equal(document.getElementById('retry-sync').textContent, 'Tentar salvar novamente');
  assert.equal(document.getElementById('retry-sync').getAttribute('aria-label'), 'Tentar salvar novamente');
  click('#cloud-auth-button');
  assert.match(messages.at(-1), /antes de entrar/);
  const unload = new dom.window.Event('beforeunload', { cancelable: true }); window.dispatchEvent(unload);
  assert.equal(unload.defaultPrevented, true);
  release(); click('#retry-sync'); await new Promise(resolve => setImmediate(resolve));
  assert.equal(store.workspaceSession.status, 'local');
  assert.equal(store.workspaceSession.snapshot().pending, false);
  assert.equal(store.load().clients.length, count + 1);
  assert.equal(store.load().clients.at(-1).name, 'RECUPERAÇÃO LOCAL');
});

test('nova tentativa do financeiro preserva campos e grava um único lançamento', t => {
  click('[data-view="financial"]'); click('#add-expense');
  const form = document.getElementById('financial-entry-form'), count = store.data.financial.expenses.length, errors = browserErrors.length;
  const release = blockWorkspaceStorage(t);
  fill(form, { description: 'DESPESA QUOTA', value: '50', date: '2026-12-02' }); submit(form);
  assert.equal(form.isConnected, true); assert.equal(form.elements.description.value, 'DESPESA QUOTA');
  assert.equal(browserErrors.length, errors);
  release(); fill(form, { value: '60' }); submit(form);
  assert.equal(store.data.financial.expenses.length, count + 1);
  assert.equal(store.load().financial.expenses.at(-1).value, 60);
  assert.equal(store.workspaceSession.hasUnpersistedChanges, false);
});

test('triagem reenvia a tentativa sem duplicar e preserva histórico de submissões concluídas', t => {
  click('[data-view="availability"]');
  const form = document.getElementById('availability-form'), count = store.data.availabilityChecks.length;
  const release = blockWorkspaceStorage(t);
  fill(form, { brand: 'MARCA QUOTA', classes: '35', candidates: 'MARCA VIZINHA | 35 | Registro' }); submit(form);
  assert.equal(store.data.availabilityChecks.length, count + 1);
  release(); submit(form);
  assert.equal(store.load().availabilityChecks.length, count + 1);
  submit(form); assert.equal(store.load().availabilityChecks.length, count + 2);
});

test('portal revogado após falha local não reaparece na tentativa de recuperação', async t => {
  const release = blockWorkspaceStorage(t), previousCloud = window.marcaFlowCloud, revoked = [];
  window.marcaFlowCloud = { createClientPortal: async () => ({ id: 'portal-sintetico-revogado', token: 'sintetico' }), revokeClientPortal: async id => revoked.push(id) };
  t.after(() => { window.marcaFlowCloud = previousCloud; });
  const owner = store.data.clients[0];
  await assert.rejects(generateClientLink(owner.id), { code: 'workspace/storage-error' });
  assert.deepEqual(revoked, ['portal-sintetico-revogado']);
  assert.equal(store.workspaceSession.snapshot().payload.clients[0].portalIds.includes('portal-sintetico-revogado'), false);
  release(); store.workspaceSession.retrySave();
  assert.equal(store.load().clients[0].portalIds.includes('portal-sintetico-revogado'), false);
});

test('falha ao gravar restauração ou CSV reverte integralmente e não deixa rascunho falso', t => {
  const before = structuredClone(store.data), previousCache = localStorage.getItem(store.workspaceKey(null));
  blockWorkspaceStorage(t);
  assert.throws(() => Backup.importWorkspace(JSON.stringify({ clients: [{ id: 'replacement', name: 'NÃO APLICAR' }] })), { code: 'workspace/storage-error' });
  assert.deepEqual(store.data, before); assert.equal(store.workspaceSession.hasUnpersistedChanges, false);
  assert.throws(() => imports.importPortfolio('marca;titular;classes\nNÃO APLICAR;TITULAR;35', 'teste.csv'), { code: 'workspace/storage-error' });
  assert.deepEqual(store.data, before); assert.equal(store.workspaceSession.hasUnpersistedChanges, false);
  assert.equal(localStorage.getItem(store.workspaceKey(null)), previousCache);
});

for (const [inputId, name, text] of [
  ['rpi-file-input', 'rpi.xml', '<revista numero="QA-LEITURA" data="02/12/2026"></revista>'],
  ['monitor-report-input', 'rpi.json', JSON.stringify({ rpi: 'QA-LEITURA', publicationDate: '2026-12-02', movements: [] })],
  ['portfolio-import-input', 'carteira.csv', 'marca;titular;classes\nCARTEIRA ATRASADA;TITULAR SINTETICO;35'],
  ['backup-restore-input', 'backup.json', JSON.stringify({ clients: [{ id: 'leitura-atrasada', name: 'NÃO APLICAR' }] })]
]) {
  test(`leitura de ${name} não atravessa troca de conta, inclusive ao voltar à conta inicial`, async t => {
    const previousCloud = window.marcaFlowCloud;
    window.marcaFlowCloud = { loadWorkspace: async () => null, saveWorkspace: async () => 1, watchWorkspace: () => () => {} };
    const input = document.getElementById(inputId), originalFiles = Object.getOwnPropertyDescriptor(input, 'files');
    t.after(async () => {
      if (originalFiles) Object.defineProperty(input, 'files', originalFiles); else delete input.files;
      await store.workspaceSession.start(); window.marcaFlowCloud = previousCloud;
    });
    for (const returnToOriginal of [false, true]) {
      await store.workspaceSession.start('qa-import-A');
      let finish;
      Object.defineProperty(input, 'files', { configurable: true, value: [{ name, text: () => new Promise(resolve => { finish = resolve; }) }] });
      input.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
      await store.workspaceSession.start('qa-import-B');
      if (returnToOriginal) await store.workspaceSession.start('qa-import-A');
      const before = structuredClone(store.data), cached = localStorage.getItem(store.workspaceKey(store.workspaceSession.uid));
      finish(text); await new Promise(resolve => setImmediate(resolve));
      assert.deepEqual(store.data, before);
      assert.equal(localStorage.getItem(store.workspaceKey(store.workspaceSession.uid)), cached);
      assert.match(messages.at(-1), /conta.*mudou|sessão.*mudou/i);
    }
    await store.workspaceSession.start('qa-import-active');
    Object.defineProperty(input, 'files', { configurable: true, value: [{ name, text: async () => text }] });
    input.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
    await new Promise(resolve => setImmediate(resolve));
    if (inputId === 'portfolio-import-input') assert.equal(store.data.processes[0].brand, 'CARTEIRA ATRASADA');
    else if (inputId === 'backup-restore-input') assert.equal(store.data.clients[0].id, 'leitura-atrasada');
    else assert.equal(store.data.imports[0].fileName, name);
  });
}

test('nova seleção de carteira vence a leitura anterior mesmo quando termina primeiro', async t => {
  const previousCloud = window.marcaFlowCloud, input = document.getElementById('portfolio-import-input');
  window.marcaFlowCloud = { loadWorkspace: async () => null, saveWorkspace: async () => 1, watchWorkspace: () => () => {} };
  t.after(async () => { delete input.files; await store.workspaceSession.start(); window.marcaFlowCloud = previousCloud; });
  await store.workspaceSession.start('qa-import-selection');
  let finish;
  Object.defineProperty(input, 'files', { configurable: true, value: [{ name: 'primeira.csv', text: () => new Promise(resolve => { finish = resolve; }) }] });
  input.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
  Object.defineProperty(input, 'files', { configurable: true, value: [{ name: 'segunda.csv', text: async () => 'marca;titular;classes\nSEGUNDA SELECAO;TITULAR;35' }] });
  input.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
  await new Promise(resolve => setImmediate(resolve));
  finish('marca;titular;classes\nPRIMEIRA SELECAO;TITULAR;35');
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(store.data.processes.map(item => item.brand), ['SEGUNDA SELECAO']);
  assert.equal(store.workspaceSession.hasUnpersistedChanges, false);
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

test('agentProcessPayload preserva n/r e relatório de anterioridade trata carteira vazia', t => {
  const previous = structuredClone(store.data);
  t.after(() => { store.setData(previous); });
  store.setData({ processes: [{ id: 'p-nr', brand: 'AURORA NORTE', nextAction: 'Renovar\n<b>prazo</b>\u0000' }] });
  const payload = agentProcessPayload('p-nr');
  assert.equal(payload.brand, 'AURORA NORTE');
  assert.equal(payload.nextAction, 'Renovar prazo');
  const emptyReport = renderAnteriorityReport(analyzeAllAgainstTarget('NOVA', ['35']));
  assert.match(emptyReport, /badge gray/);
  assert.equal(emptyReport.includes('undefined'), false);
});

test('ia-Marcas: CSV com mesma marca e duas classes/números não duplica e GRUs pendentes não somam ao total pago', t => {
  const previous = structuredClone(store.data);
  t.after(() => { store.setData(previous); store.save(); window.render(); });
  store.setData({
    ...store.data,
    clients: [],
    processes: [],
    financial: {
      honorarios: [],
      faturas: [],
      grus: [{ id: 'gru-antiga', description: 'GRU antiga preservada', value: 150 }],
      expenses: []
    }
  });

  const csv = [
    'marca;titular;cpf_cnpj;numero_processo;classes;status',
    'AURORA FICTICIA;Titular Sintetico LTDA;12345678000190;930000001;25;Protocolado',
    'AURORA FICTICIA;Titular Sintetico LTDA;12345678000190;930000002;35;Protocolado'
  ].join('\n');

  imports.importPortfolio(csv, 'ia-marcas-ficticio.csv');
  imports.importPortfolio(csv, 'ia-marcas-ficticio.csv');
  assert.equal(store.data.processes.length, 2);
  const proc25 = store.data.processes.find(p => p.number === '930000001');
  const proc35 = store.data.processes.find(p => p.number === '930000002');
  assert.equal(proc25.brand, 'AURORA FICTICIA');
  assert.equal(proc25.classes, '25');
  assert.equal(proc35.brand, 'AURORA FICTICIA');
  assert.equal(proc35.classes, '35');

  click('[data-view="financial"]');
  click('#add-gru');
  let form = document.getElementById('financial-entry-form');
  const optionTexts = [...form.elements.processId.options].map(o => o.textContent);
  assert.ok(optionTexts.includes('AURORA FICTICIA — Processo nº 930000001 — Classe 25'));
  assert.ok(optionTexts.includes('AURORA FICTICIA — Processo nº 930000002 — Classe 35'));
  assert.equal(form.elements.processId.value, '');
  assert.equal(form.elements.status.value, 'pending');
  assert.equal(form.elements.date.value, '');
  assert.equal(form.elements.date.required, false);

  // Não vincula automaticamente se o processo não for selecionado.
  fill(form, { description: 'Sem processo', value: '440' });
  submit(form);
  assert.equal(store.data.financial.grus.length, 1);

  // Lança GRU pendente no processo 930000001 (classe 25) sem data de pagamento.
  fill(form, { processId: proc25.id, description: 'GRU Classe 25', value: '440' });
  submit(form);
  // Lança GRU pendente no processo 930000002 (classe 35) sem data de pagamento.
  click('#add-gru');
  form = document.getElementById('financial-entry-form');
  fill(form, { processId: proc35.id, description: 'GRU Classe 35', value: '860' });
  submit(form);

  const gru25 = store.data.financial.grus.find(g => g.processId === proc25.id);
  const gru35 = store.data.financial.grus.find(g => g.processId === proc35.id);
  assert.equal(gru25.status, 'pending');
  assert.equal(gru25.paymentDate, '');
  assert.equal(gru35.status, 'pending');
  assert.equal(gru35.paymentDate, '');
  assert.equal(window.calculateFinancialTotals().grusPaid, 150);

  // Ação explícita para marcar apenas a GRU do processo 930000002 como paga exige data.
  click(`[data-gru-mark-paid="${gru35.id}"]`);
  form = document.getElementById('financial-entry-form');
  assert.equal(form.elements.status.value, 'paid');
  assert.equal(form.elements.date.required, true);
  submit(form);
  assert.equal(store.data.financial.grus.find(g => g.id === gru35.id).status, 'pending');

  // Informa data explícita de pagamento e confirma.
  fill(form, { date: '2026-12-10' });
  submit(form);
  const saved35 = store.load().financial.grus.find(g => g.id === gru35.id);
  const saved25 = store.load().financial.grus.find(g => g.id === gru25.id);
  const savedLegacy = store.load().financial.grus.find(g => g.id === 'gru-antiga');
  assert.equal(saved35.status, 'paid');
  assert.equal(saved35.paymentDate, '2026-12-10');
  assert.equal(saved35.processId, proc35.id);
  assert.equal(saved25.status, 'pending');
  assert.equal(saved25.paymentDate, '');
  assert.equal(savedLegacy.value, 150);
  assert.equal(savedLegacy.status, undefined);
  assert.equal(window.calculateFinancialTotals().grusPaid, 1010);
  assert.equal(proc35.status, 'Protocolado');
  const renderedText = document.getElementById('app-view').textContent;
  assert.match(renderedText, /GRU antiga preservada/);
  assert.match(renderedText, /150,00/);
  assert.throws(() => window.markGRUPaid(gru25.id, ''), /data de pagamento/);
});

test('atalho de GRU lança pendente com vencimento, alerta até quitação e status Pagamento pendente', t => {
  const previous = structuredClone(store.data);
  t.after(() => { store.setData(previous); store.save(); window.render(); });
  const dueSoon = new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10);
  store.setData({
    ...store.data,
    clients: [{ id: 'c-ia', name: 'Titular IA', discountCategory: 'nao_elegivel' }],
    processes: [{
      id: 'p-ia',
      clientId: 'c-ia',
      brand: 'MARCA IA',
      number: '930000010',
      classes: '35',
      specificationType: 'preApproved',
      status: 'Pagamento pendente',
      flowStage: 'Depósito',
      nextAction: 'Pagar GRU emitida no ia-Marcas'
    }],
    financial: { honorarios: [], faturas: [], grus: [], expenses: [] }
  });
  assert.equal(window.flowStageByStatus['Pagamento pendente'], 'Depósito');

  click('[data-view="processes"]');
  click('.process-row');
  click('#open-gru-modal');
  assert.equal(window.view, 'gru');
  assert.ok(document.querySelector('a[href="https://servico.marcas.ia.inpi.gov.br"]'));
  click('#register-pending-gru');
  assert.equal(window.view, 'financial');
  const created = store.load().financial.grus[0];
  assert.equal(created.processId, 'p-ia');
  assert.equal(created.status, 'pending');
  assert.equal(created.paymentDate, '');

  click(`[data-financial-edit="grus:${created.id}"]`);
  const form = document.getElementById('financial-entry-form');
  fill(form, { dueDate: dueSoon });
  submit(form);

  const alerts = window.checkUpcomingAlerts();
  const gruAlert = alerts.find(item => item.type === 'gru_due' && item.gruId === created.id);
  assert.ok(gruAlert);
  assert.equal(gruAlert.deadline, dueSoon);
  click('[data-view="alerts"]');
  assert.match(document.getElementById('app-view').textContent, /Vencimento GRU/);

  window.markGRUPaid(created.id, dueSoon);
  const afterPay = window.checkUpcomingAlerts().find(item => item.type === 'gru_due' && item.gruId === created.id);
  assert.equal(afterPay, undefined);
});

test('petições geram todos os 6 modelos sem chaves residuais e pré-preenchem da carteira', t => {
  const previous = structuredClone(store.data);
  t.after(() => { store.setData(previous); store.save(); window.render(); });
  store.setData({
    ...previous,
    clients: [{ id: 'pet-c1', name: 'Titular Petição Ltda', document: '12.345.678/0001-90' }],
    processes: [{
      id: 'pet-p1', clientId: 'pet-c1', brand: 'AURORA LEGAL', number: '930123456',
      classes: '35, 42', status: 'Registrado', lastRpi: '2891', lastPublicationDate: '2026-10-01', lastDispatchCode: 'IPAS009'
    }]
  });

  for (const type of Object.keys(window.PETITION_TYPES)) {
    const output = window.generatePetition(type, {
      marca: 'AURORA', processo: '930123456', processo_oposicao: '930123456', classes: '35',
      opositor: 'Opositor', oposto: 'Oposto', titular: 'Titular', cedente: 'Cedente', cessionario: 'Cessionário',
      licenciante: 'Licenciante', licenciado: 'Licenciado', fundamentos: 'Texto', indeferimento: 'Indef.',
      exigencia: 'Exig.', motivo: 'Acordo', valor: '1000', terreno: 'Brasil', prazo: '24 meses'
    });
    assert.doesNotMatch(output, /Tipo de petição inválido/);
    assert.doesNotMatch(output, /\{\{[^}]*\}?/);
  }

  click('[data-view="petitions"]');
  click('[data-petition-type="licenciamento"]');
  const select = document.getElementById('petition-process-select-licenciamento');
  select.value = 'pet-p1';
  select.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
  const form = document.getElementById('petition-form-licenciamento');
  assert.equal(form.elements.marca.value, 'AURORA LEGAL');
  assert.equal(form.elements.licenciante.value, 'Titular Petição Ltda');
  assert.equal(form.elements.cpf_licenciante.value, '12.345.678/0001-90');
  fill(form, { licenciado: 'Licenciada SA', terreno: 'Brasil', prazo: '12 meses', valor: '5000' });
  submit(form);
  const resultText = document.querySelector('#petition-result textarea').value;
  assert.match(resultText, /CONTRATO PARTICULAR DE LICENCIAMENTO DE USO DE MARCA/);
  assert.match(resultText, /AURORA LEGAL/);
  assert.ok(document.getElementById('copy-petition-licenciamento'));
  assert.ok(document.getElementById('download-petition-licenciamento'));
});

test('alertas configuram canais/antecedência, exibem mais de 6 itens e GRUs aparecem na Agenda', t => {
  const previous = structuredClone(store.data);
  t.after(() => { store.setData(previous); store.save(); window.render(); });
  const daysAhead = days => {
    const date = new Date(); date.setDate(date.getDate() + days);
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  };
  const processes = Array.from({ length: 8 }, (_, idx) => ({
    id: `al-p${idx}`, clientId: 'al-c1', brand: `MARCA ALERTA ${idx}`, number: `93100000${idx}`,
    classes: '35', internalDeadline: daysAhead(idx), status: 'Em exame', nextAction: `Ação ${idx}`
  }));
  store.setData({
    ...previous,
    clients: [{ id: 'al-c1', name: 'Cliente Alertas' }],
    processes,
    financial: {
      honorarios: [], faturas: [], expenses: [],
      grus: [{ id: 'al-gru-1', processId: 'al-p0', clientId: 'al-c1', description: 'GRU Agenda', value: 440, status: 'pending', dueDate: daysAhead(3) }]
    },
    alertConfig: undefined
  });

  const timerA = window.startAlertChecker();
  const timerB = window.startAlertChecker();
  assert.equal(timerA, timerB);

  click('[data-view="alerts"]');
  assert.equal(document.querySelectorAll('#app-view .alert-card').length, 9);
  const configForm = document.getElementById('alert-config-form');
  configForm.elements.calendar.checked = false;
  configForm.elements.thresholds.value = '10, 3, 0';
  submit(configForm);
  assert.equal(store.load().alertConfig.channels.calendar, false);
  assert.deepEqual(store.load().alertConfig.thresholds, [10, 3, 0]);
  assert.equal(document.querySelectorAll('[data-calendar-alert]').length, 0);

  click('[data-view="deadlines"]');
  const deadlinesText = document.getElementById('app-view').textContent;
  assert.match(deadlinesText, /Vencimentos de GRUs pendentes/);
  assert.match(deadlinesText, /GRU Agenda/);
});

test('GRU seleciona processo e renovação na tela; Financeiro cria fatura multi-item e filtra lançamentos; busca e relatório funcionam', async t => {
  const previous = structuredClone(store.data);
  t.after(() => { store.setData(previous); store.save(); window.render(); });
  store.setData({
    ...previous,
    clients: [
      { id: 'c-ux1', name: 'Titular UX', discountCategory: 'mei' },
      { id: 'c-ux2', name: 'Outro Cliente', discountCategory: 'nao_elegivel' }
    ],
    processes: [
      { id: 'p-reg', clientId: 'c-ux1', brand: 'MARCA REGISTRADA', number: '932000001', classes: '25, 35', specificationType: 'preApproved', status: 'Registrado', flowStage: 'Registro' }
    ],
    financial: { honorarios: [], faturas: [], grus: [], expenses: [] }
  });

  click('[data-view="gru"]');
  const procSelect = document.getElementById('gru-process-select');
  procSelect.value = 'p-reg';
  procSelect.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
  assert.equal(document.getElementById('gru-service-select').value, 'renovacao');
  assert.match(document.getElementById('app-view').textContent, /880/);
  click('#register-pending-gru');
  assert.equal(window.view, 'financial');
  assert.equal(store.load().financial.grus[0].code, '374');

  click('#add-fatura');
  let form = document.getElementById('financial-entry-form');
  fill(form, { clientId: 'c-ux1', description: 'Serviço 1', value: '0.10', date: '2026-12-20', status: 'pending' });
  click('#add-invoice-item');
  assert.equal(form.elements.value.readOnly, true);
  fill(form, { 'invoice-description-1': 'Serviço 2', 'invoice-value-1': '0.20' });
  form.elements['invoice-value-1'].dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  assert.equal(form.elements.value.value, '0.30');
  submit(form);
  const createdInvoice = store.load().financial.faturas[0];
  assert.equal(createdInvoice.items.length, 2);
  assert.equal(createdInvoice.total, 0.3);
  assert.equal(Object.keys(createdInvoice).some(key => key.startsWith('invoice-')), false);

  const kindFilter = document.getElementById('financial-kind-filter');
  kindFilter.value = 'faturas';
  kindFilter.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
  assert.match(document.getElementById('app-view').textContent, /Serviço 1/);
  assert.doesNotMatch(document.getElementById('app-view').textContent, /GRU - MARCA REGISTRADA/);
  const resetFilter = document.getElementById('financial-kind-filter');
  resetFilter.value = '';
  resetFilter.dispatchEvent(new dom.window.Event('change', { bubbles: true }));

  click('[data-view="clients"]');
  assert.ok(document.querySelector('[data-client-report="c-ux1"]'));
  assert.equal(document.querySelector('[data-client-report="c-ux2"]'), null);
  click('[data-client-report="c-ux1"]');

  click('[data-view="search"]');
  const searchForm = document.getElementById('automated-search-form');
  fill(searchForm, { brand: 'MARCA REGISTRADA', classes: '25' });
  submit(searchForm);
  await new Promise(resolve => setImmediate(resolve));
  assert.notEqual(searchForm.style.display, 'none');
  assert.match(document.getElementById('automated-search-result').textContent, /MARCA REGISTRADA/);
  click('#clear-portfolio-search');
  assert.match(document.getElementById('automated-search-result').textContent, /Realize uma busca/);
});

test('detalhe do processo e dashboard exibem movimentações, financeiro e referências seguras de documentos', t => {
  const previous = structuredClone(store.data);
  t.after(() => {
    store.setData(previous);
    store.save();
    const clearSearch = document.getElementById('financial-search-filter');
    if (clearSearch) {
      clearSearch.value = '';
      clearSearch.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    }
    window.render();
  });
  const dueSoon = new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10);
  store.setData({
    ...previous,
    clients: [{ id: 'det-c1', name: 'Cliente Detalhe' }],
    processes: [
      { id: 'det-p1', clientId: 'det-c1', brand: 'MARCA DETALHE', number: '933000001', classes: '35', status: 'Em exame', flowStage: 'Exame', nextAction: 'Acompanhar' },
      { id: 'det-p2', clientId: 'det-c1', brand: 'OUTRA MARCA', number: '933000002', classes: '42', status: 'Protocolado', flowStage: 'Depósito', nextAction: 'Aguardar' }
    ],
    documents: [
      { id: 'det-d1', processId: 'det-p1', name: 'Comprovante seguro', type: 'GRU', date: '2026-12-01', reference: 'https://exemplo.inpi.local/guia', notes: 'Anexo validado' },
      { id: 'det-d2', processId: 'det-p1', name: 'Referência bloqueada', type: 'Outro', date: '2026-12-02', reference: 'javascript:alert(1)' }
    ],
    movements: [
      { id: 'det-m1', processId: 'det-p1', processNumber: '933000001', rpi: 'RPI 2891', dispatchCode: 'IPAS009', dispatchName: 'Publicação de pedido', publicationDate: '2026-12-01', tone: 'blue' }
    ],
    financial: {
      honorarios: [{ id: 'det-h1', processId: 'det-p1', clientId: 'det-c1', description: 'Honorário exame', value: 1200, status: 'pending', date: '2026-12-01' }],
      faturas: [],
      grus: [{ id: 'det-g1', processId: 'det-p1', clientId: 'det-c1', description: 'GRU Depósito', value: 440, status: 'pending', dueDate: dueSoon, paymentDate: '' }],
      expenses: []
    }
  });

  click('[data-view="dashboard"]');
  const dashText = document.getElementById('app-view').textContent;
  assert.match(dashText, /GRUs pendentes/);
  assert.match(dashText, /440,00/);
  assert.match(dashText, /1\.200,00/);
  assert.match(dashText, /Pagar GRU/);

  click('[data-view="processes"]');
  click('.process-row');
  const detail = document.getElementById('detail-content');
  assert.match(detail.textContent, /Publicação de pedido/);
  assert.match(detail.textContent, /GRU Depósito/);
  assert.match(detail.textContent, /Honorário exame/);
  assert.match(detail.textContent, /Anexo validado/);
  assert.ok(detail.querySelector('a[href="https://exemplo.inpi.local/guia"]'));
  assert.equal(detail.querySelector('a[href^="javascript:"]'), null);

  click('#detail-add-document');
  const docForm = document.getElementById('document-form');
  assert.equal(docForm.elements.processId.value, 'det-p1');
  fill(docForm, { name: 'Novo despacho', reference: 'https://exemplo.inpi.local/doc', notes: 'Protocolado' });
  submit(docForm);
  const createdDoc = store.load().documents.find(d => d.name === 'Novo despacho');
  assert.equal(createdDoc.reference, 'https://exemplo.inpi.local/doc');
  assert.equal(createdDoc.notes, 'Protocolado');

  click('[data-view="processes"]');
  click('.process-row');
  click('#detail-open-financial');
  assert.equal(window.view, 'financial');
  assert.match(document.getElementById('app-view').textContent, /GRU Depósito/);
});

test('RPI, Documentos paginam/filtram corretamente e Clientes gerencia links do portal', async t => {
  const previous = structuredClone(store.data);
  const previousCloud = dom.window.marcaFlowCloud;
  t.after(() => {
    store.setData(previous);
    store.save();
    dom.window.marcaFlowCloud = previousCloud;
    window.render();
  });

  const movements = Array.from({ length: 30 }, (_, idx) => ({
    id: `mv-${idx}`, processId: 'pg-p1', processNumber: '934000001',
    rpi: idx < 5 ? 'RPI 2891' : 'RPI 2890', brand: `MARCA MV ${idx}`,
    dispatchCode: `COD${idx}`, dispatchName: `Despacho ${idx}`, importedAt: '2026-12-01', tone: 'blue'
  }));
  const documents = Array.from({ length: 27 }, (_, idx) => ({
    id: `doc-${idx}`, processId: idx < 3 ? 'pg-p2' : 'pg-p1',
    name: `Arquivo ${idx}`, type: idx < 3 ? 'Certificado' : 'Protocolo', date: '2026-12-01'
  }));

  store.setData({
    ...previous,
    clients: [{ id: 'pg-c1', name: 'Cliente Portal', document: '11.111.111/0001-11' }],
    processes: [
      { id: 'pg-p1', clientId: 'pg-c1', brand: 'MARCA UM', number: '934000001', classes: '35', status: 'Em exame' },
      { id: 'pg-p2', clientId: 'pg-c1', brand: 'MARCA DOIS', number: '934000002', classes: '42', status: 'Registrado' }
    ],
    movements,
    imports: [
      { id: 'imp-2', rpi: 'RPI 2891', date: '2026-12-08', fileName: 'RM2891.xml', totalProcesses: 100, matches: 1, movements: 5 },
      { id: 'imp-1', rpi: 'RPI 2890', date: '2026-12-01', fileName: 'RM2890.xml', totalProcesses: 90, matches: 1, movements: 25 }
    ],
    documents
  });

  click('[data-view="rpi"]');
  assert.match(document.getElementById('movements-list-summary').textContent, /Mostrando 1–25 de 30 movimentações/);
  assert.match(document.getElementById('app-view').textContent, /Histórico recente/);
  click('#movements-page-next');
  assert.match(document.getElementById('movements-list-summary').textContent, /Mostrando 26–30 de 30 movimentações/);
  const rpiFilter = document.getElementById('rpi-edition-filter');
  rpiFilter.value = 'RPI 2891';
  rpiFilter.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
  assert.match(document.getElementById('movements-list-summary').textContent, /Mostrando 1–5 de 5 movimentações/);
  const rpiReset = document.getElementById('rpi-edition-filter');
  rpiReset.value = '';
  rpiReset.dispatchEvent(new dom.window.Event('change', { bubbles: true }));

  click('[data-view="documents"]');
  assert.match(document.getElementById('documents-list-summary').textContent, /Mostrando 1–25 de 27 documentos/);
  click('#documents-page-next');
  assert.match(document.getElementById('documents-list-summary').textContent, /Mostrando 26–27 de 27 documentos/);
  const docType = document.getElementById('doc-type-filter');
  docType.value = 'Certificado';
  docType.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
  assert.match(document.getElementById('documents-list-summary').textContent, /Mostrando 1–3 de 3 documentos/);
  const docReset = document.getElementById('doc-type-filter');
  docReset.value = '';
  docReset.dispatchEvent(new dom.window.Event('change', { bubbles: true }));

  const revokedIds = [];
  dom.window.marcaFlowCloud = {
    emulator: true,
    createClientPortal: async () => ({ id: 'portal-abc', token: 'a'.repeat(64) }),
    revokeClientPortal: async (id) => { revokedIds.push(id); }
  };
  click('[data-view="clients"]');
  click('[data-client-portal="pg-c1"]');
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(store.load().clients[0].portalIds, ['portal-abc']);
  assert.match(document.getElementById('app-view').textContent, /1 link\(s\)/);
  click('[data-client-revoke-portals="pg-c1"]');
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(revokedIds, ['portal-abc']);
  assert.deepEqual(store.load().clients[0].portalIds, []);
  assert.equal(document.querySelector('[data-client-revoke-portals="pg-c1"]'), null);
});

test('serviço próprio INPI + IA extrai texto-complementar, analisa colidências na RPI e consulta índice no Search', async t => {
  const previous = structuredClone(store.data);
  const previousCloud = dom.window.marcaFlowCloud;
  const originalFetch = globalThis.fetch;
  t.after(() => {
    store.setData(previous);
    store.save();
    dom.window.marcaFlowCloud = previousCloud;
    globalThis.fetch = originalFetch;
    window.render();
  });

  store.setData({
    ...previous,
    clients: [{ id: 'srv-c1', name: 'Titular Próprio' }],
    processes: [
      { id: 'srv-p1', clientId: 'srv-c1', brand: 'AURORA LEGAL', number: '936917970', classes: '35', status: 'Em exame', flowStage: 'Exame', nextAction: 'Acompanhar' }
    ],
    movements: [],
    imports: []
  });

  imports.importRpiXml(
    `<revista numero="2998" data="04/12/2026"><processo numero="936917970"><despachos><despacho codigo="IPAS136" nome="Exigência de mérito"><texto-complementar>Apresente procuração simples</texto-complementar></despacho></despachos></processo></revista>`,
    'RM2998.xml'
  );
  assert.equal(store.load().movements[0].complementaryText, 'Apresente procuração simples');
  assert.match(document.getElementById('app-view').textContent, /Apresente procuração simples/);

  dom.window.marcaFlowCloud = { getIdToken: async () => 'synthetic-jwt' };
  globalThis.fetch = async (url, init) => {
    if (String(url).includes('/api/inpi-monitor')) {
      if (!init?.method || init.method === 'GET') {
        return new Response(JSON.stringify({ configured: true, ok: true, lastRpi: '2999', lastPublicationDate: '2026-12-11', totalProcesses: 1200 }), { status: 200 });
      }
      return new Response(JSON.stringify({
        rpi: '2999',
        publicationDate: '2026-12-11',
        totalProcesses: 1200,
        matchedProcesses: 1,
        movements: [{
          rpi: '2999', publicationDate: '2026-12-11', processNumber: '936917970',
          dispatchCode: 'IPAS029', dispatchName: 'Deferimento do pedido',
          complementaryText: 'Deferimento automático', severity: 'informativo',
          status: 'Deferido', flowStage: 'Concessão', nextAction: 'Acompanhar concessão'
        }],
        collisions: [{
          targetBrand: 'AURORA LEGAL', candidateNumber: '999888777',
          candidateBrand: 'AURORA BRASIL', candidateClasses: ['35'],
          similarity: 0.85, risk: 'Alto'
        }],
        aiAnalysis: { summary: 'RPI 2999: 1 deferimento e 1 colidência detectada pela IA.', model: 'deepseek-v4-flash', fallback: false }
      }), { status: 200 });
    }
    if (String(url).includes('/api/inpi-search')) {
      return new Response(JSON.stringify({
        lastRpi: '2999',
        results: [{ number: '999888777', brand: 'AURORA BRASIL', classes: ['35'], lastDispatchName: 'Publicado', holders: 'TERCEIRO LTDA' }]
      }), { status: 200 });
    }
    throw new Error(`Unexpected fetch: ${url}`);
  };

  click('[data-view="rpi"]');
  click('#sync-own-rpi');
  await new Promise(resolve => setImmediate(resolve));
  await new Promise(resolve => setImmediate(resolve));
  const rpiText = document.getElementById('app-view').textContent;
  assert.match(rpiText, /Análise da IA e colidências/);
  assert.match(rpiText, /AURORA BRASIL/);
  assert.match(rpiText, /RPI 2999: 1 deferimento/);
  const latestImport = store.load().imports[0];
  assert.equal(latestImport.aiAnalysis.model, 'deepseek-v4-flash');
  assert.equal(latestImport.collisions.length, 1);

  click('[data-view="search"]');
  const form = document.getElementById('automated-search-form');
  fill(form, { brand: 'AURORA', classes: '35' });
  click('#search-own-inpi-index');
  await new Promise(resolve => setImmediate(resolve));
  await new Promise(resolve => setImmediate(resolve));
  const searchText = document.getElementById('automated-search-result').textContent;
  assert.match(searchText, /Índice próprio INPI/);
  assert.match(searchText, /AURORA BRASIL/);
});

test('central privada permite monitorar investigação, filtrar e marcar leitura sem expor o HTML da RPI',async t=>{
  const oldFetch=globalThis.fetch,oldCloud=window.marcaFlowCloud;
  t.after(()=>{globalThis.fetch=oldFetch;window.marcaFlowCloud=oldCloud;click('[data-view="dashboard"]');});
  const flush=async()=>{await new Promise(resolve=>setImmediate(resolve));await new Promise(resolve=>setImmediate(resolve));};
  window.marcaFlowCloud={getIdToken:async()=>'synthetic',auth:{currentUser:{uid:'QA'}}};
  const calls=[];
  const event={key:'k',kind:'citation',number:'900000009',title:'<img src=x> teste',rpi:'3000',date:'2026-10-10',references:['900000001'],priority:'Alta'};
  const rule={id:'watch1',brand:'SINAL',classes:['30'],numbers:['900000001'],afterRpi:2999,history:[],expiries:{},events:[event]};
  globalThis.fetch=async(url,options)=>{
    assert.equal(url,'/api/inpi-watches');
    const body=JSON.parse(options.body);calls.push(body);
    if(body.action==='read')event.read=true;
    return Response.json({watches:[rule],unread:event.read?0:1,lastRpi:'3000'});
  };
  const {bindReportWatch}=await import('../public/rpi-center.js');
  const root=document.createElement('section');
  root.innerHTML='<details data-report-watch></details>';document.body.append(root);
  bindReportWatch(root,{focus:'SINAL',companies:[{selected:[{number:'900000001',classes:['30']}]},{selected:[]}]});
  submit(root.querySelector('form'));await flush();
  assert.deepEqual(calls[0],{action:'create',brand:'SINAL',numbers:['900000001'],classes:['30']});
  assert.match(root.querySelector('output').textContent,/ativado/);
  root.remove();
  click('#notification-button');await flush();
  assert.ok(document.querySelector('#rpi-center'));
  assert.equal(document.querySelector('.watch-event img'),null);
  assert.match(document.querySelector('.watch-event').textContent,/900000001/);
  change('.watch-filters [name=kind]','movement');assert.equal(document.querySelector('.watch-event'),null);
  change('.watch-filters [name=kind]','citation');click('.watch-event [data-action=read]');await flush();
  assert.ok(document.querySelector('.watch-event.is-read'));
  assert.equal(calls.length,3);assert.equal(calls[2].key,'k');
  click('.watch-filters [name=onlyNew]');assert.equal(document.querySelector('.watch-event'),null);
});

test('link de monitoramento apenas prepara dados escapados e exige ativação',async t=>{
  const previous=window.marcaFlowCloud;
  const oldFetch=globalThis.fetch;
  const {appState}=await import('../public/app-state.js?v=2026.12.01');
  const {prepareWatchLink}=await import('../public/rpi-center.js');
  const initial=appState.cloudUser;
  t.after(()=>{appState.cloudUser=initial;appState.watchDraft=null;window.marcaFlowCloud=previous;globalThis.fetch=oldFetch;click('[data-view="dashboard"]');});
  const actions=[];
  window.marcaFlowCloud={getIdToken:async()=>'qa'};
  globalThis.fetch=async(url,options)=>{actions.push(JSON.parse(options.body).action);return Response.json({watches:[],unread:0});};
  appState.cloudUser={uid:'qa'};
  window.history.replaceState(null,'','/#monitorar=CAF%C3%89&processos=900000001,900000002&classes=30,35');
  prepareWatchLink();window.render();
  await new Promise(resolve=>setImmediate(resolve));
  const form=document.querySelector('#rpi-center form');
  assert.equal(form.elements.brand.value,'CAFÉ');
  assert.equal(form.elements.numbers.value,'900000001, 900000002');
  assert.equal(form.elements.classes.value,'30, 35');
  assert.equal(window.location.hash,'');assert.deepEqual(actions,['list']);
});
