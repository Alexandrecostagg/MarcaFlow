import { data, client, iso } from "./store.js?v=2026.12.01";
import {
  funnelStages, riskLabels, formatDate, urgentProcesses,
  processRisk, legalRisk, riskTone, formatMoney,
  discountCategoryOptions, discountStatusBadge,
  calculateEstimate, filterProcesses, OFFICIAL_FEES
} from "./business.js?v=2026.12.01";
import { metric, processTable, deadlineList, alertList, deadlineAlertCards, movementList, knowledgeSources, paginationControls } from "./views.js?v=2026.12.01";
import { paginate, selectProcesses, selectClients, selectDocuments, selectMovements, processCountsByClient } from "./portfolio-list.js?v=2026.12.01";
import { escapeHtml, safeHttpUrl } from "./utils.js?v=2026.12.01";
import { agentIntro } from "./agent.js?v=2026.12.01";
import { INPI_SEARCH_URL } from "./search.js?v=2026.12.01";
import { alertsView } from "./alerts.js?v=2026.12.01";
import { renderGRUPanel } from "./gru.js?v=2026.12.01";
import { petitionsView } from "./petitions.js?v=2026.12.01";
import { renderSyncPanel } from "./emarcas.js?v=2026.12.01";
import { financialView, formatProcessOptionLabel, calculateFinancialTotals } from "./financial.js?v=2026.12.01";
import { appState } from "./app-state.js?v=2026.12.01";

export const VIEW_TITLES = {
  dashboard: "Visão geral",
  diagnosis: "Diagnóstico",
  availability: "Disponibilidade",
  search: "Busca Prévia",
  alerts: "Alertas",
  gru: "GRU",
  antteriority: "Anterioridade",
  petitions: "Petições",
  emarcas: "e-Marcas",
  financial: "Financeiro",
  processes: "Processos",
  funnel: "Funil",
  clients: "Clientes",
  deadlines: "Agenda",
  documents: "Documentos",
  rpi: "Monitor RPI",
  agent: "Agente INPI"
};

function emarcasView() {
  return `
    <div class="page-head"><div><h2>Consulta no e-Marcas</h2><p>Acesse o portal oficial e registre as atualizações na carteira.</p></div></div>
    <div class="notice">A sincronização automática com e-Marcas ainda não está conectada. Use o Monitor RPI para importar publicações oficiais.</div>
    ${renderSyncPanel()}
  `;
}

function antteriorityView() {
  return `
    <div class="page-head"><div><h2>Análise de Anterioridade</h2><p>Compare uma marca contra todas as outras da carteira.</p></div></div>
    <div class="notice">Esta análise usa algoritmos de similaridade fonética, visual e conceitual para identificar riscos de conflito entre marcas na sua carteira.</div>
    <section class="diagnosis-grid" style="margin-top:15px">
      <article class="panel"><div class="panel-header"><div><h3>Marca para analisar</h3><p>Informe a marca e classes que deseja comparar</p></div></div><div class="panel-body">
        <form id="antteriority-form" class="agent-form">
          <div class="form-grid">
            <label><span>Marca alvo</span><input required name="brand" placeholder="Ex.: AURORA" /></label>
            <label><span>Classes alvo</span><input required name="classes" placeholder="Ex.: 25, 35" /></label>
          </div>
          <button class="primary-button" type="submit">Analisar contra carteira</button>
        </form>
      </div></article>
      <article class="panel"><div class="panel-header"><div><h3>Resultado</h3><p>Análise de risco e similaridades</p></div></div><div class="panel-body" id="antteriority-result"><div class="empty">Realize uma análise para ver os resultados.</div></div></article>
    </section>
  `;
}

function gruView() {
  const currentGRUProcess = appState.currentGRUProcess
    ? (data.processes.find(p => p.id === appState.currentGRUProcess.id) || appState.currentGRUProcess)
    : null;
  const serviceType = appState.currentGRUService === "renovacao" ? "renovacao" : "pedido_registro";

  if (!data.processes.length && !currentGRUProcess) {
    return `
      <div class="page-head"><div><h2>Preparar emissão da GRU</h2><p>Estime a taxa e acesse o portal oficial para emitir a Guia de Recolhimento da União.</p></div></div>
      <div class="notice">Cadastre ao menos um processo na lista de Processos para preparar a GRU.</div>
      <div class="page-actions" style="margin-top: 15px;">
        <button class="primary-button" data-go="processes">Ir para Processos →</button>
      </div>
    `;
  }

  return `
    <div class="page-head"><div><h2>Gerar GRU</h2><p>${currentGRUProcess ? `Marca: ${escapeHtml(currentGRUProcess.brand)}` : "Selecione um processo e o serviço INPI"}</p></div><button class="secondary-button" data-go="processes">← Processos</button></div>
    <article class="panel"><div class="panel-body"><div class="form-grid">
      <label><span>Processo da carteira</span><select id="gru-process-select"><option value="">Selecione um processo...</option>${data.processes.map(p => `<option value="${escapeHtml(p.id)}" ${currentGRUProcess?.id === p.id ? "selected" : ""}>${escapeHtml(formatProcessOptionLabel(p))}</option>`).join("")}</select></label>
      <label><span>Serviço INPI</span><select id="gru-service-select"><option value="pedido_registro" ${serviceType === "pedido_registro" ? "selected" : ""}>Pedido de registro de marca</option><option value="renovacao" ${serviceType === "renovacao" ? "selected" : ""}>Renovação / prorrogação</option></select></label>
    </div></div></article>
    ${currentGRUProcess ? `<div class="notice quiet" style="margin-top: 15px;">
      <strong>Processo:</strong> ${escapeHtml(currentGRUProcess.brand)} |
      <strong>Cliente:</strong> ${escapeHtml(client(currentGRUProcess.clientId).name)} |
      <strong>Status:</strong> ${escapeHtml(currentGRUProcess.status)}
    </div>${renderGRUPanel(currentGRUProcess, serviceType)}` : '<div class="empty" style="margin-top: 15px;">Selecione um processo acima para estimar a GRU.</div>'}
    <div id="gru-details-container"></div>
  `;
}

function searchView() {
  return `
    <div class="page-head"><div><h2>Busca de marcas</h2><p>Consulte processos por CNPJ ou compare marcas com a sua carteira e o índice INPI.</p></div><a class="link-button" href="${INPI_SEARCH_URL}" target="_blank" rel="noreferrer">Abrir busca oficial ↗</a></div>
    <article class="panel"><div class="panel-header"><div><h3>Processos da empresa</h3><p>Titularidade, situação, andamento e vigência por CNPJ</p></div></div><div class="panel-body">
      <form id="owner-search-form" class="agent-form"><label><span>CNPJ do titular</span><input required name="cnpj" autocomplete="off" maxlength="18" placeholder="00.000.000/0000-00" /></label><button type="submit" class="primary-button">Consultar processos pelo CNPJ</button></form>
      <div id="owner-search-result" aria-live="polite"><p class="subtle">A busca descobre os processos na consulta pública do INPI e mantém o resultado em nuvem, sem cadastro prévio da empresa.</p></div>
    </div></article>
    <article class="panel" style="margin-top:15px"><div class="panel-header"><div><h3>Investigação de marcas</h3><p>Comparar empresas · 2 a 6 CNPJs · imagens, linha do tempo e classificação de risco</p></div></div><div class="panel-body">
      <form id="company-comparison-form" class="agent-form">
        <div class="form-grid" id="company-documents">
          <label><span>CNPJ da empresa 1</span><input required name="leftCnpj" maxlength="18" autocomplete="off" /></label>
          <label><span>CNPJ da empresa 2</span><input required name="rightCnpj" maxlength="18" autocomplete="off" /></label>
        </div>
        <div class="page-actions">
          <button type="button" id="add-company" class="secondary-button">+ Adicionar empresa</button>
          <button type="button" id="remove-company" class="text-button" hidden>Remover última</button>
        </div>
        <label><span>Marca em análise (opcional)</span><input name="focus" maxlength="120" placeholder="Em branco, compara o portfólio disponível" /></label>
        <label><span>Contexto e evidências de uso (opcional)</span><textarea name="context" maxlength="2000" placeholder="Descreva os produtos e o que consta nas embalagens."></textarea></label>
        <p class="subtle">Você pode fechar a página durante a coleta. Abra o relatório em até 24 horas. Após a primeira abertura, a cópia na nuvem expira em até 15 minutos. Baixe o PDF ou HTML para guardar.</p>
        <div class="page-actions"><button type="submit" class="primary-button">Investigar e gerar relatório</button>
          <button type="button" id="latest-company-report" class="secondary-button">Abrir último relatório</button></div>
      </form>
      <div id="company-comparison-result" aria-live="polite"></div>
    </div></article>
    <section class="diagnosis-grid" style="margin-top:15px">
      <article class="panel"><div class="panel-header"><div><h3>Pesquisar marca</h3><p>Informe a marca e as classes de Nice pretendidas</p></div></div><div class="panel-body">
        <form id="automated-search-form" class="agent-form">
          <div class="form-grid">
            <label><span>Marca pretendida</span><input required name="brand" placeholder="Ex.: AURORA" /></label>
            <label><span>Classes pretendidas</span><input required name="classes" placeholder="Ex.: 25, 35" /></label>
          </div>
          <div class="page-actions">
            <button class="primary-button" type="submit">Comparar com a carteira</button>
            <button class="secondary-button" type="button" id="search-own-inpi-index">Consultar índice próprio INPI</button>
          </div>
        </form>
      </div></article>
      <article class="panel"><div class="panel-header"><div><h3>Resultado da busca</h3><p>Análise de risco e recomendação</p></div></div><div class="panel-body" id="automated-search-result"><div class="empty">Realize uma busca para ver os resultados.</div></div></article>
    </section>
  `;
}

function dashboard() {
  const active = data.processes.filter((p) => !["Registrado"].includes(p.status)).length;
  const alerts = urgentProcesses();
  const registered = data.processes.filter((p) => p.status === "Registrado").length;
  const statusCounts = Object.entries(data.processes.reduce((acc, p) => ({ ...acc, [p.status]: (acc[p.status] || 0) + 1 }), {}));
  const legalAlerts = data.processes.filter((item) => ["overdue", "critical", "warning"].includes(legalRisk(item))).length;
  const pendingGrus = (data.financial?.grus || []).filter(g => g.status === "pending");
  const pendingGrusTotal = pendingGrus.reduce((sum, g) => sum + Math.round(Number(g.value || 0) * 100), 0) / 100;
  const totals = calculateFinancialTotals();
  return `
    <div class="page-head"><div><h2>Operação em um só lugar</h2><p>Acompanhe os pedidos, organize prazos e mantenha a carteira sob controle.</p></div><span class="subtle">Atualizado em ${formatDate(iso())}</span></div>
    <section class="metric-grid">
      ${metric("Processos ativos", active, `${data.processes.length} processos na carteira`, "▤")}
      ${metric("Prazos próximos", alerts.length, "Até 7 dias ou vencidos", "◷")}
      ${metric("Risco legal", legalAlerts, "Prazos legais em alerta", "!")}
      ${metric("GRUs pendentes", pendingGrus.length, `${formatMoney(pendingGrusTotal)} a pagar`, "🧾")}
      ${metric("A receber", formatMoney(totals.honorariosPending), `Honorários pagos: ${formatMoney(totals.honorariosPaid)}`, "💰")}
      ${metric("Marcas registradas", registered, `${data.clients.length} cliente(s) cadastrado(s)`, "✓")}
    </section>
    <section class="dashboard-grid">
      <div class="stack">
        <article class="panel"><div class="panel-header"><div><h3>Processos recentes</h3><p>Carteira priorizada por movimentação</p></div><button class="text-button" data-go="processes">Ver todos →</button></div>${processTable(filterProcesses(data.processes).slice(0, 5))}</article>
        <article class="panel"><div class="panel-header"><div><h3>Distribuição da carteira</h3><p>Status atuais dos pedidos</p></div></div><div class="panel-body">${statusCounts.map(([status, count]) => `<div class="progress-row"><span>${escapeHtml(status)}</span><div class="bar"><span style="width:${Math.max(8, count / data.processes.length * 100)}%"></span></div><strong>${count}</strong></div>`).join("")}</div></article>
      </div>
      <div class="stack">
        <article class="panel"><div class="panel-header"><div><h3>Agenda prioritária</h3><p>Prazos internos e GRUs próximas</p></div><button class="text-button" data-go="deadlines">Agenda →</button></div><div class="panel-body timeline">${deadlineList(alerts.slice(0, 4))}</div></article>
        <article class="panel"><div class="panel-header"><div><h3>Alertas operacionais</h3><p>Itens que pedem atenção</p></div><button class="text-button" data-go="financial">Financeiro →</button></div><div class="panel-body alert-list">${alertList()}</div></article>
      </div>
    </section>`;
}

export function diagnosisResult(record) {
  const suggestions = record.suggestions || [];
  const codes = suggestions.map((item) => item.code);
  const preApproved = calculateEstimate(codes.length, "preApproved", record);
  const freeText = calculateEstimate(codes.length, "free", record);
  const clientName = record.clientId ? client(record.clientId).name : "Titular ainda não vinculado";
  return `<div class="proposal-summary"><span class="badge violet">Triagem operacional</span><h3>${escapeHtml(record.brand)}</h3><p class="subtle">${escapeHtml(clientName)} · ${escapeHtml(record.presentation)}</p>
    <div class="coverage-list">${suggestions.length ? suggestions.map((item) => `<div class="coverage-item"><div><strong>Classe ${escapeHtml(item.code)}</strong><span>${escapeHtml(item.title)}</span></div><span class="badge ${item.scope === "expansion" ? "blue" : "green"}">${escapeHtml(item.scope === "expansion" ? "Expansão" : "Atual")}</span></div>`).join("") : '<div class="notice">Não houve correspondência automática suficiente. Consulte a classificação oficial e faça revisão humana.</div>'}</div>
    <div class="estimate-grid"><div><span>Pré-aprovada</span><strong>${formatMoney(preApproved.total)}</strong><small>${formatMoney(preApproved.perClass)} por classe</small></div><div><span>Especificação livre</span><strong>${formatMoney(freeText.total)}</strong><small>${formatMoney(freeText.perClass)} por classe</small></div></div>
    <p>${discountStatusBadge(record)} <span class="subtle">${escapeHtml(preApproved.assessment.note)}</span></p>
    <p class="subtle">Valores oficiais estimados para ${codes.length || 0} classe(s), sem honorários e sem eventos futuros. Primeiro decênio/certificado: ${formatMoney(preApproved.firstDecade)}. A taxa de 100% é estimada apenas para os serviços de entrada elegíveis e exige confirmação no e-INPI. Fonte: <a href="${escapeHtml(OFFICIAL_FEES.sourceUrl)}" target="_blank" rel="noreferrer">${escapeHtml(OFFICIAL_FEES.source)}</a>.</p>
    <div class="notice quiet">Próximo passo: revise a descrição dos produtos/serviços, valide as classes e execute a triagem de disponibilidade. A classe diferente, isoladamente, não elimina risco de conflito.</div>
    <div class="page-actions"><button class="secondary-button" data-diagnosis-ai="${escapeHtml(record.id)}">Explicar com IA</button><button class="secondary-button" data-use-diagnosis="${escapeHtml(record.id)}">Criar pré-processo</button><button class="secondary-button" data-go="availability">Triar disponibilidade</button></div><div id="diagnosis-ai-answer"></div></div>`;
}

function diagnosis() {
  const latest = data.diagnoses[0];
  return `<div class="page-head"><div><h2>Diagnóstico de proteção</h2><p>Transforme a conversa com o cliente em escopo, classes candidatas e estimativa inicial.</p></div><a class="link-button" href="https://www.gov.br/inpi/pt-br/servicos/marcas/classificacao-marcas" target="_blank" rel="noreferrer">Classificação oficial ↗</a></div>
    <div class="notice">As sugestões são uma triagem operacional. Confirme itens e classes na lista vigente do INPI e submeta risco de colidência, estratégia ou descrição livre à revisão especializada.</div>
    <section class="diagnosis-grid" style="margin-top:15px">
      <article class="panel"><div class="panel-header"><div><h3>Briefing inteligente</h3><p>Fale do negócio; o MarcaFlow organiza a cobertura possível.</p></div></div><div class="panel-body">
        <form id="diagnosis-form" class="agent-form">
          <div class="form-grid">
            <label><span>Marca pretendida</span><input required name="brand" placeholder="Ex.: Nome da marca" /></label>
            <label><span>Titular já cadastrado</span><select name="clientId"><option value="">Ainda não cadastrado</option>${data.clients.map((item) => `<option value="${escapeHtml(item.id)}">${escapeHtml(item.name)}</option>`).join("")}</select></label>
            <label><span>Apresentação</span><select name="presentation"><option>Nominativa</option><option>Mista</option><option>Figurativa</option><option>Tridimensional</option><option>Posição</option></select></label>
            <label><span>Enquadramento de desconto INPI</span><select name="discountCategory">${discountCategoryOptions()}</select></label>
            <label><span>Pessoa natural sem empresa no mesmo ramo?</span><select name="naturalPersonNoSameSectorParticipation"><option value="">Não se aplica / não informado</option><option>Sim</option><option>Não</option></select></label>
            <label><span>Cotitulares também são elegíveis?</span><select name="coHoldersEligible"><option>Não se aplica</option><option>Sim</option><option>Não</option><option>A confirmar</option></select></label>
          </div>
          <label><span>O que o negócio oferece hoje?</span><textarea required name="currentOffer" rows="3" placeholder="Ex.: roupas autorais vendidas em loja física e e-commerce."></textarea></label>
          <div class="form-grid">
            <label><span>Canais de venda</span><input name="channels" placeholder="Ex.: varejo, marketplace, atendimento online" /></label>
            <label><span>Expansão em 12–24 meses</span><input name="expansion" placeholder="Ex.: cosméticos, cursos, franquias" /></label>
          </div>
          <label><span>Marcas semelhantes já conhecidas</span><textarea name="knownSimilar" rows="2" placeholder="Informe nomes, concorrentes ou deixe em branco."></textarea></label>
          <button class="primary-button" type="submit">Gerar mapa de proteção</button>
        </form>
      </div></article>
      <article class="panel"><div class="panel-header"><div><h3>Última proposta</h3><p>Classes, custo oficial e próximos passos.</p></div></div><div class="panel-body" id="diagnosis-result">${latest ? diagnosisResult(latest) : '<div class="empty">Preencha o briefing para criar a primeira proposta.</div>'}</div></article>
    </section>`;
}

export function availabilityResult(record) {
  const counts = record.candidates.reduce((acc, item) => ({ ...acc, [item.risk]: (acc[item.risk] || 0) + 1 }), {});
  const tone = { Alto: "red", "Médio": "amber", Baixo: "green" };
  return `<div class="proposal-summary"><span class="badge violet">Revisão necessária</span><h3>${escapeHtml(record.brand)}</h3><p class="subtle">Classes pretendidas: ${escapeHtml(record.classes.join(", "))}</p><div class="risk-summary"><span class="badge red">${counts.Alto || 0} alto</span><span class="badge amber">${counts.Médio || 0} médio</span><span class="badge green">${counts.Baixo || 0} baixo</span></div><div class="candidate-list">${record.candidates.map((item) => `<div class="candidate-item"><div><strong>${escapeHtml(item.brand)}</strong><span>Classes ${escapeHtml(item.classes.join(", ") || "não informadas")} · ${escapeHtml(item.status || "status não informado")}</span><small>${escapeHtml(item.notes || "Sem observação")}</small></div><span class="badge ${tone[item.risk]}">${escapeHtml(item.risk)}</span></div>`).join("")}</div><div class="notice quiet">Reveja sinais idênticos ou semelhantes em classes iguais, afins ou complementares. Considere também titular, status, apresentação e eventuais marcas de alto renome antes de decidir pelo depósito.</div><div class="page-actions"><button class="secondary-button" data-availability-ai="${escapeHtml(record.id)}">Resumir com IA</button></div><div id="availability-ai-answer"></div></div>`;
}

function availability() {
  const latest = data.availabilityChecks[0];
  const prefill = appState.availabilityPrefill || {};
  return `<div class="page-head"><div><h2>Triagem de disponibilidade</h2><p>Pesquise as opções de nome antes de fechar a proposta, a taxa e a GRU.</p></div><a class="link-button" href="https://busca.inpi.gov.br/pePI/" target="_blank" rel="noreferrer">Abrir busca INPI ↗</a></div>
    <div class="notice">Faça a busca oficial por palavra-chave, variações, titulares e classes. Cole os resultados relevantes abaixo; o MarcaFlow apenas prioriza a revisão e não declara disponibilidade ou registrabilidade.</div>
    <section class="diagnosis-grid" style="margin-top:15px"><article class="panel"><div class="panel-header"><div><h3>Resultados da busca</h3><p>Uma linha por resultado: marca | classes | status | observação.</p></div></div><div class="panel-body"><form id="availability-form" class="agent-form"><div class="form-grid"><label><span>Marca pesquisada</span><input required name="brand" value="${escapeHtml(prefill.brand || "")}" placeholder="Ex.: AURORA" /></label><label><span>Classes pretendidas</span><input required name="classes" value="${escapeHtml(prefill.classes || "")}" placeholder="Ex.: 25, 35" /></label></div><label><span>Resultados relevantes da busca oficial</span><textarea required name="candidates" rows="7" placeholder="AURORA MODA | 25, 35 | Registro em vigor | Encontrada na busca&#10;AURORA CAFÉ | 43 | Pedido em exame | Segmento distinto"></textarea></label><button class="primary-button" type="submit">Gerar relatório de risco</button></form></div></article><article class="panel"><div class="panel-header"><div><h3>Última triagem</h3><p>Prioridade para revisão humana.</p></div></div><div class="panel-body" id="availability-result">${latest ? availabilityResult(latest) : '<div class="empty">Cole resultados de uma busca oficial para analisar a primeira triagem.</div>'}</div></article></section>`;
}

function processes() {
  const result = paginate(selectProcesses(data, { query: appState.query, ...appState.processFilters }), appState.listPages.processes);
  appState.listPages.processes = result.page;
  const options = (values, selected) => [...new Set([...values, selected].filter(Boolean))].map(value => `<option value="${escapeHtml(value)}" ${value === selected ? "selected" : ""}>${escapeHtml(value)}</option>`).join("");
  return `<div class="page-head"><div><h2>Processos de marcas</h2><p>Gerencie depósitos, publicações, exigências, oposições e registros.</p></div><div class="page-actions"><button class="secondary-button" id="import-portfolio"><span>↥</span>Importar carteira</button><button class="primary-button" id="page-new-process"><span>＋</span>Novo processo</button></div></div>
    <div class="notice quiet">Para importar em lote, use o modelo CSV ou JSON da pasta <code>importacoes/</code>. O arquivo deve ter ao menos marca, titular/cliente, classes e, para monitoramento automático, número do processo.</div>
    <article class="panel">
      <div class="filters"><div class="filter-row"><select id="status-filter" aria-label="Status dos processos"><option value="">Todos os status</option>${options(data.processes.map(p => p.status), appState.processFilters.status)}</select><select id="stage-filter" aria-label="Etapa dos processos"><option value="">Todas as etapas</option>${options(data.processes.map(p => p.flowStage), appState.processFilters.stage)}</select><select id="class-filter" aria-label="Classe dos processos"><option value="">Todas as classes</option>${options([...new Set(data.processes.flatMap(p => String(p.classes || "").split(",").map(c => c.trim())))].sort((a, b) => Number(a) - Number(b)), appState.processFilters.className)}</select></div></div>
      <div id="process-table">${processTable(result.items)}</div>
      ${paginationControls(result, "processes", "processos")}
    </article>`;
}

function funnel() {
  const columns = funnelStages.map((stage) => {
    const items = filterProcesses(data.processes.filter((item) => item.flowStage === stage));
    const cards = items.map((item) => {
      const risk = processRisk(item);
      return `<button class="funnel-card process-row" data-id="${escapeHtml(item.id)}">
        <span class="funnel-brand">${escapeHtml(item.brand)}</span>
        <span>${escapeHtml(item.number || "Pré-depósito")} · ${escapeHtml(client(item.clientId).name)}</span>
        <span>${escapeHtml(item.nextAction)}</span>
        <strong class="${riskTone(risk)}">${escapeHtml(riskLabels[risk])} · ${formatDate(item.internalDeadline)}</strong>
      </button>`;
    }).join("");
    return `<section class="funnel-column"><div class="funnel-head"><strong>${escapeHtml(stage)}</strong><span>${items.length}</span></div>${cards || '<div class="funnel-empty">Sem processos</div>'}</section>`;
  }).join("");
  return `<div class="page-head"><div><h2>Funil de marcas</h2><p>Visualize a carteira por etapa operacional e priorize o que precisa andar.</p></div><button class="primary-button" id="page-new-process"><span>＋</span>Novo processo</button></div>
    <section class="funnel-board">${columns}</section>`;
}

function clients() {
  const result = paginate(selectClients(data.clients, appState.query), appState.listPages.clients);
  appState.listPages.clients = result.page;
  const counts = processCountsByClient(data.processes);
  const cards = result.items.map((item) => {
    const count = counts.get(item.id) || 0;
    const portalCount = Array.isArray(item.portalIds) ? item.portalIds.length : 0;
    const portalBadge = portalCount > 0 ? `<span class="badge blue">${portalCount} link(s)</span>` : "";
    return `<article class="client-card"><div class="client-card-top"><div><h3>${escapeHtml(item.name)}</h3><span class="badge gray">${escapeHtml(item.profile)}</span> ${discountStatusBadge(item)} ${portalBadge}</div><button class="icon-button" title="Editar ou excluir cliente" data-client-edit="${escapeHtml(item.id)}">⋯</button></div><p>${escapeHtml(item.document)}</p><p>${escapeHtml(item.email || "E-mail não informado")}</p><p>${escapeHtml(item.phone || "Telefone não informado")}</p><div class="client-card-footer"><span>${count} processo(s)</span><div style="display:flex;gap:8px;flex-wrap:wrap;justify-content:flex-end">${count > 0 ? `<button type="button" class="text-button" data-client-portal="${escapeHtml(item.id)}">🔗 Portal 24h</button><button type="button" class="text-button" data-client-report="${escapeHtml(item.id)}">📄 Relatório</button>` : `<span>${escapeHtml(item.contact || "Sem contato")}</span>`}${portalCount > 0 ? `<button type="button" class="text-button danger-text" data-client-revoke-portals="${escapeHtml(item.id)}">Revogar (${portalCount})</button>` : ""}</div></div></article>`;
  }).join("");
  return `<div class="page-head"><div><h2>Clientes</h2><p>Titulares e contatos vinculados à carteira.</p></div><button class="primary-button" id="page-new-client"><span>＋</span>Novo cliente</button></div><section class="client-grid">${cards || '<div class="empty">Nenhum cliente encontrado.</div>'}</section>${paginationControls(result, "clients", "clientes")}`;
}

function deadlines() {
  const sorted = data.processes.filter(p => p.internalDeadline).sort((a, b) => a.internalDeadline.localeCompare(b.internalDeadline));
  const alerts = sorted.filter((item) => processRisk(item) !== "ok" || legalRisk(item) !== "ok");
  const queryText = String(appState.query || "").trim().toLowerCase();
  const pendingGrus = (data.financial?.grus || [])
    .filter(gru => gru.status === "pending" && gru.dueDate)
    .map(gru => ({ gru, process: data.processes.find(p => p.id === gru.processId) || null }))
    .filter(({ gru, process }) => !queryText || [gru.description, gru.code, process?.brand, process?.number, client(gru.clientId || process?.clientId).name].join(" ").toLowerCase().includes(queryText))
    .sort((a, b) => a.gru.dueDate.localeCompare(b.gru.dueDate));
  const gruSection = pendingGrus.length
    ? `<article class="panel" style="margin-top: 15px;"><div class="panel-header"><div><h3>Vencimentos de GRUs pendentes</h3><p>Guias aguardando pagamento no ia-Marcas / e-INPI</p></div><button type="button" class="text-button" data-go="financial">Financeiro →</button></div><div class="table-wrap"><table><thead><tr><th>Marca / processo</th><th>Descrição</th><th>Valor</th><th>Vencimento</th></tr></thead><tbody>${pendingGrus.map(({ gru, process }) => `<tr><td><strong>${escapeHtml(process?.brand || "GRU pendente")}</strong><br><span class="subtle">${escapeHtml(process ? `Processo ${process.number || "Pré-depósito"} · Classe ${process.classes || "N/A"}` : "Processo não identificado")}</span></td><td>${escapeHtml(gru.description || gru.code || "—")}</td><td>${formatMoney(gru.value)}</td><td class="deadline">${formatDate(gru.dueDate)}</td></tr>`).join("")}</tbody></table></div></article>`
    : "";
  return `<div class="page-head"><div><h2>Agenda de prazos</h2><p>Datas internas e vencimentos de GRUs antecipam a entrega e reduzem risco operacional.</p></div></div>
    <section class="alert-grid">${deadlineAlertCards(alerts)}</section>
    <article class="panel">${processTable(filterProcesses(sorted))}</article>${gruSection}`;
}

function documents() {
  const filtered = selectDocuments(data.documents, data.processes, { query: appState.query, ...appState.documentFilters });
  const result = paginate(filtered, appState.listPages.documents);
  appState.listPages.documents = result.page;
  const docTypes = [...new Set(data.documents.map(d => d.type).filter(Boolean))];
  const processMap = new Map(data.processes.map(p => [p.id, p]));
  const rows = result.items.map(d => {
    const process = processMap.get(d.processId);
    const safeUrl = safeHttpUrl(d.reference);
    const refMarkup = safeUrl
      ? `<a href="${escapeHtml(safeUrl)}" target="_blank" rel="noreferrer">Abrir referência ↗</a>`
      : d.reference ? `<span class="subtle">${escapeHtml(d.reference)}</span>` : '<span class="subtle">—</span>';
    return `<tr><td><span class="doc-icon">▧</span></td><td><span class="brand-name">${escapeHtml(d.name)}</span><br><span class="subtle">${escapeHtml(process?.brand || "Sem processo")}${d.notes ? ` · ${escapeHtml(d.notes)}` : ""}</span></td><td>${escapeHtml(d.type)}</td><td>${refMarkup}</td><td>${formatDate(d.date)}</td><td class="doc-actions"><button class="text-button" data-doc-edit="${escapeHtml(d.id)}">Editar</button><button class="text-button danger-text" data-doc-remove="${escapeHtml(d.id)}">Remover</button></td></tr>`;
  }).join("");
  return `<div class="page-head"><div><h2>Documentos</h2><p>Central de protocolos, GRUs, despachos e certificados.</p></div><button class="secondary-button" id="add-document">＋ Adicionar documento</button></div>
    <article class="panel">
      <div class="filters"><div class="filter-row">
        <select id="doc-type-filter" aria-label="Filtrar documentos por tipo"><option value="">Todos os tipos</option>${docTypes.map(type => `<option value="${escapeHtml(type)}" ${appState.documentFilters.type === type ? "selected" : ""}>${escapeHtml(type)}</option>`).join("")}</select>
        <select id="doc-process-filter" aria-label="Filtrar documentos por processo"><option value="">Todos os processos</option>${data.processes.map(p => `<option value="${escapeHtml(p.id)}" ${appState.documentFilters.processId === p.id ? "selected" : ""}>${escapeHtml(p.brand)} (${escapeHtml(p.number || "Pré-depósito")})</option>`).join("")}</select>
      </div></div>
      <div class="table-wrap"><table><thead><tr><th></th><th>Arquivo / marca</th><th>Tipo</th><th>Referência</th><th>Data</th><th></th></tr></thead><tbody>${rows || '<tr><td colspan="6" class="empty">Nenhum documento encontrado.</td></tr>'}</tbody></table></div>
      ${paginationControls(result, "documents", "documentos")}
    </article>`;
}

function rpiServiceStatusText() {
  const status = appState.inpiServiceStatus;
  if (appState.remoteRpiSyncing) return "Analisando última RPI no serviço próprio…";
  if (!status) return "Verificação sob demanda (ou automática após entrar na conta).";
  if (!status.configured) return "Modo local / serviço próprio INPI ainda não configurado (defina INPI_INDEX_URL no Pages).";
  if (!status.ok) return status.error || "Serviço próprio INPI configurado, mas temporariamente indisponível.";
  return `Conectado · Última RPI: ${escapeHtml(status.lastRpi || "nenhuma")} · ${Number(status.totalProcesses || 0)} processo(s) indexado(s)`;
}

function rpiAiAnalysisCard(latest) {
  const summary = latest?.aiAnalysis?.summary;
  const collisions = latest?.collisions || [];
  if (!summary && !collisions.length) return "";
  return `<article class="panel"><div class="panel-header"><div><h3>Análise da IA e colidências (${escapeHtml(latest.rpi)})</h3><p>${latest?.aiAnalysis?.fallback ? "Resumo determinístico operacional" : `Modelo: ${escapeHtml(latest?.aiAnalysis?.model || "IA interna")}`}</p></div></div><div class="panel-body">
    ${summary ? `<div class="notice quiet" style="white-space:pre-line">${escapeHtml(summary)}</div>` : ""}
    ${collisions.length ? `<div class="candidate-list" style="margin-top:12px">${collisions.slice(0, 8).map(col => `<div class="candidate-item"><div><strong>${escapeHtml(col.candidateBrand)}</strong><span>Proc. ${escapeHtml(col.candidateNumber)} · Classes ${escapeHtml((col.candidateClasses || []).join(", ") || "N/A")}</span><small>Semelhante a: ${escapeHtml(col.targetBrand)} (${Math.round(Number(col.similarity || 0) * 100)}%)</small></div><span class="badge ${col.risk === "Alto" ? "red" : "amber"}">${escapeHtml(col.risk)}</span></div>`).join("")}</div>` : ""}
  </div></article>`;
}

function rpi() {
  const latest = data.imports[0];
  const filteredMovements = selectMovements(data.movements, { query: appState.query, ...appState.rpiFilters });
  const result = paginate(filteredMovements, appState.listPages.movements);
  appState.listPages.movements = result.page;
  const rpiOptions = [...new Set(data.movements.map(m => m.rpi).filter(Boolean))];
  const trackedCount = data.processes.filter(item => item.number).length;
  const importHistory = data.imports.length > 1
    ? `<div style="margin-top:12px;border-top:1px solid var(--line);padding-top:10px;"><strong style="font-size:12px">Histórico recente</strong>${data.imports.slice(0, 6).map(item => `<div class="subtle" style="margin-top:4px">${escapeHtml(item.rpi)} · ${formatDate(item.date)} · ${item.matches} na carteira / ${item.movements} despacho(s)</div>`).join("")}</div>`
    : "";
  return `<div class="page-head"><div><h2>Monitor RPI</h2><p>Importe XML oficial, relatório JSON ou sincronize direto com seu serviço próprio INPI + IA.</p></div><div class="page-actions"><a class="link-button" href="https://revistas.inpi.gov.br/rpi/" target="_blank" rel="noreferrer">Abrir portal RPI ↗</a><button class="secondary-button" id="import-portfolio"><span>↥</span>Importar carteira</button><button class="secondary-button" id="export-tracked-portfolio"><span>⇩</span>Exportar carteira</button><button class="secondary-button" id="select-monitor-report"><span>↧</span>Importar relatório</button><button class="primary-button" id="select-rpi-file"><span>↥</span>Importar XML</button></div></div>
    <div class="notice">O XML facilita a triagem, mas não substitui a publicação oficial. Antes de cumprir prazo ou tomar decisão processual, confira o PDF da seção V de Marcas no portal da RPI.</div>
    <article class="panel" style="margin-top:15px"><div class="panel-header"><div><h3>Serviço próprio RPI + IA</h3><p>${rpiServiceStatusText()}</p></div><div class="page-actions"><button type="button" class="secondary-button" id="sync-download-own-rpi" ${appState.remoteRpiSyncing ? "disabled" : ""}>Verificar nova RPI no INPI</button><button type="button" class="primary-button" id="sync-own-rpi" ${appState.remoteRpiSyncing ? "disabled" : ""}>🔄 Buscar e analisar última RPI</button></div></div></article>
    <section class="rpi-grid" style="margin-top:15px">
      <div class="stack">
        ${rpiAiAnalysisCard(latest)}
        <article class="panel"><div class="panel-header"><div><h3>Leitura de arquivo</h3><p>Processamento local: nenhum dado é enviado pela internet</p></div></div><div class="panel-body">
          <div class="upload-zone"><div><div class="upload-icon">↥</div><strong>Selecione XML ou relatório do monitor</strong><span>Use RMxxxx.xml do INPI para triagem manual ou relatorios/monitoramento-RPI-xxxx.json gerado pelo robô semanal.</span><div class="upload-actions"><button class="secondary-button" id="upload-monitor-report">Escolher relatório JSON</button><button class="primary-button" id="upload-rpi-file">Escolher arquivo XML</button></div></div></div>
        </div></article>
        <article class="panel"><div class="panel-header"><div><h3>Movimentações encontradas</h3><p>${filteredMovements.length} despacho(s) vinculado(s) à carteira</p></div></div>
          <div class="filters"><div class="filter-row">
            <select id="rpi-edition-filter" aria-label="Filtrar por edição da RPI"><option value="">Todas as edições</option>${rpiOptions.map(rpiNum => `<option value="${escapeHtml(rpiNum)}" ${appState.rpiFilters.rpi === rpiNum ? "selected" : ""}>${escapeHtml(rpiNum)}</option>`).join("")}</select>
            <input id="rpi-search-filter" type="search" value="${escapeHtml(appState.rpiFilters.search || "")}" placeholder="Filtrar marca, processo ou código" aria-label="Filtrar movimentações da RPI" />
          </div></div>
          <div class="panel-body movement-list">${movementList(result.items)}</div>
          ${paginationControls(result, "movements", "movimentações")}
        </article>
      </div>
      <div class="stack">
        <article class="panel"><div class="panel-header"><div><h3>Carteira do robô</h3><p>${trackedCount} processo(s) numerado(s) prontos para monitoramento</p></div></div><div class="panel-body"><div class="notice quiet">A exportação gera o arquivo carteira-monitorada.json com titular, etapa, classes, prazos e último despacho. Use esse arquivo para alimentar a rotina semanal instalada no macOS.</div><button class="secondary-button full-width" id="export-tracked-portfolio-side"><span>⇩</span>Exportar carteira monitorada</button></div></article>
        <article class="panel"><div class="panel-header"><div><h3>Última importação</h3><p>${latest ? `${escapeHtml(latest.rpi)} · ${formatDate(latest.date)}` : "Nenhum XML processado"}</p></div></div><div class="panel-body">${latest ? `<div class="import-summary"><div><strong>${latest.totalProcesses}</strong><span>Processos no XML</span></div><div><strong>${latest.matches}</strong><span>Na carteira</span></div><div><strong>${latest.movements}</strong><span>Despachos</span></div></div><span class="subtle">${escapeHtml(latest.fileName)}</span>${importHistory}` : '<div class="empty">Importe um XML para iniciar o monitoramento.</div>'}</div></article>
        <article class="panel"><div class="panel-header"><div><h3>Fluxo recomendado</h3><p>Rotina semanal de conferência</p></div></div><div class="panel-body timeline">
          <div class="timeline-item"><div class="timeline-date">1</div><div><strong>Baixar a seção V</strong><span>Obtenha XML e PDF no portal oficial da RPI.</span></div></div>
          <div class="timeline-item"><div class="timeline-date">2</div><div><strong>Importar o XML</strong><span>O painel cruza automaticamente os processos.</span></div></div>
          <div class="timeline-item"><div class="timeline-date">3</div><div><strong>Conferir o PDF</strong><span>Valide cada despacho encontrado na publicação oficial.</span></div></div>
          <div class="timeline-item"><div class="timeline-date">4</div><div><strong>Executar tarefas</strong><span>Trate prazos internos antes das datas legais.</span></div></div>
        </div></article>
      </div>
    </section>`;
}

function agent() {
  return `<div class="page-head"><div><h2>Agente INPI</h2><p>Comece pela proteção necessária, estime o investimento e só então avance para a busca.</p></div><a class="link-button" href="https://manualdemarcas.inpi.gov.br/projects/manual/wiki/Manual_de_Marcas" target="_blank" rel="noreferrer">Manual de Marcas ↗</a></div>
    <section class="agent-grid">
      <article class="panel"><div class="panel-header"><div><h3>Perguntar</h3><p>Busca local em fontes carregadas no MarcaFlow</p></div></div><div class="panel-body">
        <form id="agent-form" class="agent-form">
          <label><span>Processo relacionado</span><select name="processId"><option value="">Sem processo específico</option>${data.processes.map((item) => `<option value="${escapeHtml(item.id)}">${escapeHtml(item.brand)} · ${escapeHtml(item.number || "pré-depósito")}</option>`).join("")}</select></label>
          <textarea name="question" rows="4" placeholder="Ex.: Tenho uma marca de roupas vendidas online. Quais classes preciso proteger e quanto custa?"></textarea>
          <button class="primary-button" type="submit">Responder com fontes</button>
        </form>
        <div class="quick-prompts">
          <button type="button" data-agent-question="Quero entender quais classes preciso proteger e qual será o custo inicial.">Classes e custo</button>
          <button type="button" data-agent-question="Qual o fluxo de um pedido de marca no INPI?">Fluxo do pedido</button>
          <button type="button" data-agent-question="Como controlar prazo de oposição e manifestação?">Oposição</button>
          <button type="button" data-agent-question="O que conferir antes de depositar uma marca?">Pré-depósito</button>
          <button type="button" data-agent-question="O que fazer depois do deferimento?">Deferimento</button>
        </div>
      </div></article>
      <article class="panel"><div class="panel-header"><div><h3>Resposta</h3><p>Rascunho operacional, não parecer jurídico</p></div></div><div class="panel-body" id="agent-answer">${agentIntro()}</div></article>
    </section>
    <article class="panel"><div class="panel-header"><div><h3>Fontes carregadas</h3><p>${(window.marcaFlowKnowledge || []).length} bloco(s) indexado(s)</p></div></div><div class="panel-body source-grid">${knowledgeSources()}</div></article>`;
}

const VIEW_RENDERERS = {
  dashboard,
  diagnosis,
  availability,
  search: searchView,
  alerts: alertsView,
  gru: gruView,
  antteriority: antteriorityView,
  petitions: petitionsView,
  emarcas: emarcasView,
  financial: financialView,
  processes,
  funnel,
  clients,
  deadlines,
  documents,
  rpi,
  agent
};

/** Renderiza o conteúdo HTML da visualização ativa. */
export function renderViewContent(viewName) {
  return VIEW_RENDERERS[viewName]();
}
