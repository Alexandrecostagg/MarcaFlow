import { data, client, processById, save, ensureCollections, iso, workspaceSession, legacyWorkspace } from "./store.js?v=2026.12.01";
import {
  flowStageByStatus, funnelStages, riskLabels,
  formatDate, daysUntil, statusTone, urgentProcesses,
  processRisk, legalRisk, riskTone, formatMoney,
  suggestedDiscountCategory, discountAssessment,
  discountCategoryOptions, discountStatusBadge,
  classByCode, classAffinity, recommendedClasses, calculateEstimate,
  availabilityRisk, parseClasses, filterProcesses, addDays, OFFICIAL_FEES
} from "./business.js?v=2026.12.01";
import { metric, processRows, processTable, deadlineList, alertList, deadlineAlertCards, movementList, knowledgeSources, paginationControls } from "./views.js?v=2026.12.01";
import { LIST_PAGE_SIZE, paginate, selectProcesses, selectClients, processCountsByClient } from "./portfolio-list.js?v=2026.12.01";
import { escapeHtml, openModal, closeModal, guardWorkspaceAction, stageFormRecord, sanitizeAgentInput, downloadJson } from "./utils.js?v=2026.12.01";
import {
  answerQuestion, agentIntro, renderAgentAnswer,
  agentProcessPayload, answerQuestionWithBackend,
  classificationIntakeAnswer, classificationResultAnswer,
  brandOptionsFor, availabilityDecision, feePaymentPlan,
  bindAgentAnswerEvents, clientUpdateForMovement, copyClientUpdate,
  parseAvailabilityCandidates
} from "./agent.js?v=2026.12.01";
import { dispatchRule, importPortfolio, importMonitorReportJson, importRpiXml, exportTrackedPortfolio } from "./imports.js?v=2026.12.01";
import { searchINPI, analyzeResults, renderSearchReport, handleAutomatedSearch, INPI_SEARCH_URL } from "./search.js?v=2026.12.01";
import { checkUpcomingAlerts, renderAlertsPanel, alertsView, requestNotificationPermission, startAlertChecker, bindAlertActions } from "./alerts.js?v=2026.12.01";
import { calculateGRUForRegistration, calculateGRUForRenewal, renderGRUPanel, handleDownloadGRUPDF, handleCopyGRUDetails } from "./gru.js?v=2026.12.01";
import { analyzeAllAgainstTarget, renderAnteriorityReport } from "./antteriority.js?v=2026.12.01";
import { petitionsView, showPetitionForm, handlePetitionSubmit } from "./petitions.js?v=2026.12.01";
import { generateClientToken, validateClientToken, getClientProcesses, renderClientDashboard, generateClientLink, revokeClientLinks } from "./client-dashboard.js?v=2026.12.01";
import { syncWithEMarcas, renderSyncPanel, handleFullSync, handleIncrementalSync, handleSyncStatus } from "./emarcas.js?v=2026.12.01";
import { addHonorario, addFatura, addGRUPaid, addExpense, calculateFinancialTotals, renderFinancialPanel, financialView, exportFinancialData, bindFinancialEvents } from "./financial.js?v=2026.12.01";
import { generateProcessReport, generateClientSummaryReport, saveReportHTML } from "./reports.js?v=2026.12.01";
import A11y from "./a11y.js?v=2026.12.01";
import Analytics from "./analytics.js?v=2026.12.01";
import Backup from "./backup.js?v=2026.12.01";

// Expor para uso global
window.searchINPI = searchINPI;
window.analyzeResults = analyzeResults;
window.renderSearchReport = renderSearchReport;
window.handleAutomatedSearch = handleAutomatedSearch;
window.INPI_SEARCH_URL = INPI_SEARCH_URL;
window.checkUpcomingAlerts = checkUpcomingAlerts;
window.renderAlertsPanel = renderAlertsPanel;
window.alertsView = alertsView;
window.requestNotificationPermission = requestNotificationPermission;
window.startAlertChecker = startAlertChecker;
window.calculateGRUForRegistration = calculateGRUForRegistration;
window.calculateGRUForRenewal = calculateGRUForRenewal;
window.renderGRUPanel = renderGRUPanel;
window.handleDownloadGRUPDF = handleDownloadGRUPDF;
window.handleCopyGRUDetails = handleCopyGRUDetails;
window.analyzeAllAgainstTarget = analyzeAllAgainstTarget;
window.renderAnteriorityReport = renderAnteriorityReport;
window.petitionsView = petitionsView;
window.showPetitionForm = showPetitionForm;
window.handlePetitionSubmit = handlePetitionSubmit;
window.generateClientToken = generateClientToken;
window.validateClientToken = validateClientToken;
window.getClientProcesses = getClientProcesses;
window.renderClientDashboard = renderClientDashboard;
window.generateClientLink = generateClientLink;
window.syncWithEMarcas = syncWithEMarcas;
window.renderSyncPanel = renderSyncPanel;
window.handleFullSync = handleFullSync;
window.handleIncrementalSync = handleIncrementalSync;
window.handleSyncStatus = handleSyncStatus;
window.addHonorario = addHonorario;
window.addFatura = addFatura;
window.addGRUPaid = addGRUPaid;
window.addExpense = addExpense;
window.calculateFinancialTotals = calculateFinancialTotals;
window.renderFinancialPanel = renderFinancialPanel;
window.financialView = financialView;
window.exportFinancialData = exportFinancialData;
window.generateProcessReport = generateProcessReport;
window.generateClientSummaryReport = generateClientSummaryReport;
window.saveReportHTML = saveReportHTML;

let view = "dashboard";
let query = "";
let cloudUser = null;
let availabilityPrefill = null;
let editingProcessId = null;
let editingClientId = null;
let editingDocumentId = null;
const listPages = { clients: 1, processes: 1 };
const processFilters = { status: "", stage: "", className: "" };

window.data = data;
Object.defineProperty(window, "view", { configurable: true, get: () => view, set: next => { view = next; } });
Object.defineProperty(window, "query", { configurable: true, get: () => query, set: next => { query = next; } });
window.save = save;
window.processById = processById;
window.client = client;
window.flowStageByStatus = flowStageByStatus;
window.FILTER_PROCESSES = filterProcesses;

function updateCloudUi() {
  const label = document.getElementById("cloud-auth-label");
  const dot = document.querySelector(".cloud-dot");
  if (!label || !dot) return;
  const status = workspaceSession.status;
  const labels = { local: "Modo local", loading: "Carregando conta…", pending: "Alterações pendentes", saving: "Salvando…", synced: "Sincronizado", offline: "Sem sincronização", conflict: "Conflito de versões", error: "Verificar sincronização", unsaved: "Não salvo" };
  label.textContent = labels[status] || "Modo local";
  dot.classList.toggle("online", status === "synced");
  document.getElementById("cloud-auth-button").setAttribute("aria-label", cloudUser ? "Sair da conta" : "Entrar para sincronizar dados");
  const locked = ["loading", "conflict", "error", "unsaved"].includes(status);
  document.getElementById("app-view").inert = locked;
  document.getElementById("open-process-modal").disabled = locked;
  document.getElementById("restore-data").disabled = locked;
  const notice = document.getElementById("sync-notice");
  notice.hidden = !["loading", "pending", "saving", "offline", "conflict", "error", "unsaved"].includes(status);
  const messages = {
    loading: "Carregando os dados desta conta. Aguarde para editar.",
    pending: "Alterações salvas neste navegador, aguardando confirmação da nuvem.",
    saving: "Enviando alterações para a nuvem…",
    offline: "A sincronização está indisponível. As alterações locais serão reenviadas quando a conexão voltar.",
    conflict: "Outra sessão alterou esta carteira. Exporte suas alterações antes de carregar a versão da nuvem.",
    error: "Não foi possível salvar com segurança. Exporte os dados e verifique o acesso ou o espaço do navegador.",
    unsaved: "As últimas alterações estão apenas na memória desta página. Exporte os dados antes de fechar, recarregar ou sair. Libere espaço e tente salvar novamente."
  };
  document.getElementById("sync-message").textContent = messages[status] || "";
  document.getElementById("use-cloud-version").hidden = status !== "conflict";
  const retryButton = document.getElementById("retry-sync");
  retryButton.hidden = (!cloudUser && status !== "unsaved") || ["loading", "saving"].includes(status);
  retryButton.textContent = status === "unsaved" ? "Tentar salvar novamente" : "Tentar sincronizar";
  retryButton.setAttribute("aria-label", retryButton.textContent);
  document.getElementById("legacy-data-notice").hidden = !localStorage.getItem("marcaflow-v1");
  const drafts = workspaceSession.pendingDrafts();
  document.getElementById("pending-drafts-notice").hidden = drafts.length === 0;
  document.getElementById("pending-draft-select").innerHTML = drafts.map(draft => `<option value="${escapeHtml(draft.id)}">${escapeHtml(draft.savedAt || "Sem data")} — ${draft.payload.processes.length} processo(s)</option>`).join("");
}

async function changeAccount(user) {
  cloudUser = user;
  editingProcessId = editingClientId = editingDocumentId = null;
  currentGRUProcess = null;
  view = "dashboard"; query = "";
  listPages.clients = listPages.processes = 1;
  Object.assign(processFilters, { status: "", stage: "", className: "" });
  document.getElementById("global-search").value = "";
  document.querySelectorAll("dialog[open]").forEach(dialog => dialog.close());
  document.querySelectorAll("dialog form").forEach(form => form.reset());
  await workspaceSession.start(user?.uid || null);
  if (workspaceSession.ready) Backup.checkAndBackup();
  updateCloudUi();
}

let currentGRUProcess = null;
let currentAntteriorityBrand = "";
let currentAntteriorityClasses = [];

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

function handleAntterioritySearch(event) {
  event.preventDefault();
  const formData = new FormData(event.currentTarget);
  const brand = formData.get("brand");
  const classes = formData.get("classes") ? formData.get("classes").split(",").map(c => c.trim()).filter(Boolean) : [];
  
  const resultContainer = document.getElementById("antteriority-result");
  resultContainer.innerHTML = '<div class="empty">Analisando...</div>';
  
  const analysis = analyzeAllAgainstTarget(brand, classes);
  resultContainer.innerHTML = renderAnteriorityReport(analysis);
}

function gruView() {
  if (!currentGRUProcess) {
    return `
      <div class="page-head"><div><h2>Preparar emissão da GRU</h2><p>Estime a taxa e acesse o portal oficial para emitir a Guia de Recolhimento da União.</p></div></div>
      <div class="notice">Selecione um processo na lista de Processos para gerar a GRU.</div>
      <div class="page-actions" style="margin-top: 15px;">
        <button class="primary-button" data-go="processes">Ir para Processos →</button>
      </div>
    `;
  }

  return `
    <div class="page-head"><div><h2>Gerar GRU</h2><p>Marca: ${escapeHtml(currentGRUProcess.brand)}</p></div><button class="secondary-button" data-go="processes">← Voltar</button></div>
    <div class="notice quiet">
      <strong>Processo:</strong> ${escapeHtml(currentGRUProcess.brand)} | 
      <strong>Cliente:</strong> ${escapeHtml(client(currentGRUProcess.clientId).name)} |
      <strong>Status:</strong> ${escapeHtml(currentGRUProcess.status)}
    </div>
    ${renderGRUPanel(currentGRUProcess)}
    <div id="gru-details-container"></div>
  `;
}

function searchView() {
  const latest = data.availabilityChecks[0];
  return `
    <div class="page-head"><div><h2>Busca na carteira</h2><p>Compare com os processos desta conta e complete a pesquisa no portal do INPI.</p></div><a class="link-button" href="${INPI_SEARCH_URL}" target="_blank" rel="noreferrer">Abrir busca oficial ↗</a></div>
    <div class="notice">Esta comparação usa apenas a sua carteira. Depois de pesquisar na base oficial, registre os resultados em Disponibilidade para a triagem de risco.</div>
    <section class="diagnosis-grid" style="margin-top:15px">
      <article class="panel"><div class="panel-header"><div><h3>Pesquisar marca</h3><p>Informe a marca e as classes de Nice pretendidas</p></div></div><div class="panel-body">
        <form id="automated-search-form" class="agent-form">
          <div class="form-grid">
            <label><span>Marca pretendida</span><input required name="brand" placeholder="Ex.: AURORA" /></label>
            <label><span>Classes pretendidas</span><input required name="classes" placeholder="Ex.: 25, 35" /></label>
          </div>
          <button class="primary-button" type="submit">Comparar com a carteira</button>
        </form>
      </div></article>
      <article class="panel"><div class="panel-header"><div><h3>Resultado da busca</h3><p>Análise de risco e recomendação</p></div></div><div class="panel-body" id="automated-search-result">${latest ? latest.brand ? `Última busca: ${escapeHtml(latest.brand)}` : '' : '<div class="empty">Realize uma busca para ver os resultados.</div>'}</div></article>
    </section>
  `;
}

function dashboard() {
  const active = data.processes.filter((p) => !["Registrado"].includes(p.status)).length;
  const alerts = urgentProcesses();
  const registered = data.processes.filter((p) => p.status === "Registrado").length;
  const statusCounts = Object.entries(data.processes.reduce((acc, p) => ({ ...acc, [p.status]: (acc[p.status] || 0) + 1 }), {}));
  const legalAlerts = data.processes.filter((item) => ["overdue", "critical", "warning"].includes(legalRisk(item))).length;
  return `
    <div class="page-head"><div><h2>Operação em um só lugar</h2><p>Acompanhe os pedidos, organize prazos e mantenha a carteira sob controle.</p></div><span class="subtle">Atualizado em ${formatDate(iso())}</span></div>
    <section class="metric-grid">
      ${metric("Processos ativos", active, `${data.processes.length} processos na carteira`, "▤")}
      ${metric("Prazos próximos", alerts.length, "Até 7 dias ou vencidos", "◷")}
      ${metric("Risco legal", legalAlerts, "Prazos legais em alerta", "!")}
      ${metric("Clientes", data.clients.length, "Titulares cadastrados", "♙")}
      ${metric("Marcas registradas", registered, "Certificados arquivados", "✓")}
    </section>
    <section class="dashboard-grid">
      <div class="stack">
        <article class="panel"><div class="panel-header"><div><h3>Processos recentes</h3><p>Carteira priorizada por movimentação</p></div><button class="text-button" data-go="processes">Ver todos →</button></div>${processTable(filterProcesses(data.processes).slice(0, 5))}</article>
        <article class="panel"><div class="panel-header"><div><h3>Distribuição da carteira</h3><p>Status atuais dos pedidos</p></div></div><div class="panel-body">${statusCounts.map(([status, count]) => `<div class="progress-row"><span>${escapeHtml(status)}</span><div class="bar"><span style="width:${Math.max(8, count / data.processes.length * 100)}%"></span></div><strong>${count}</strong></div>`).join("")}</div></article>
      </div>
      <div class="stack">
        <article class="panel"><div class="panel-header"><div><h3>Agenda prioritária</h3><p>Prazos internos mais próximos</p></div><button class="text-button" data-go="deadlines">Agenda →</button></div><div class="panel-body timeline">${deadlineList(alerts.slice(0, 4))}</div></article>
        <article class="panel"><div class="panel-header"><div><h3>Alertas operacionais</h3><p>Itens que pedem atenção</p></div></div><div class="panel-body alert-list">${alertList()}</div></article>
      </div>
    </section>`;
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

function diagnosisResult(record) {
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

function availability() {
  const latest = data.availabilityChecks[0];
  const prefill = availabilityPrefill || {};
  return `<div class="page-head"><div><h2>Triagem de disponibilidade</h2><p>Pesquise as opções de nome antes de fechar a proposta, a taxa e a GRU.</p></div><a class="link-button" href="https://busca.inpi.gov.br/pePI/" target="_blank" rel="noreferrer">Abrir busca INPI ↗</a></div>
    <div class="notice">Faça a busca oficial por palavra-chave, variações, titulares e classes. Cole os resultados relevantes abaixo; o MarcaFlow apenas prioriza a revisão e não declara disponibilidade ou registrabilidade.</div>
    <section class="diagnosis-grid" style="margin-top:15px"><article class="panel"><div class="panel-header"><div><h3>Resultados da busca</h3><p>Uma linha por resultado: marca | classes | status | observação.</p></div></div><div class="panel-body"><form id="availability-form" class="agent-form"><div class="form-grid"><label><span>Marca pesquisada</span><input required name="brand" value="${escapeHtml(prefill.brand || "")}" placeholder="Ex.: AURORA" /></label><label><span>Classes pretendidas</span><input required name="classes" value="${escapeHtml(prefill.classes || "")}" placeholder="Ex.: 25, 35" /></label></div><label><span>Resultados relevantes da busca oficial</span><textarea required name="candidates" rows="7" placeholder="AURORA MODA | 25, 35 | Registro em vigor | Encontrada na busca&#10;AURORA CAFÉ | 43 | Pedido em exame | Segmento distinto"></textarea></label><button class="primary-button" type="submit">Gerar relatório de risco</button></form></div></article><article class="panel"><div class="panel-header"><div><h3>Última triagem</h3><p>Prioridade para revisão humana.</p></div></div><div class="panel-body" id="availability-result">${latest ? availabilityResult(latest) : '<div class="empty">Cole resultados de uma busca oficial para analisar a primeira triagem.</div>'}</div></article></section>`;
}

function availabilityResult(record) {
  const counts = record.candidates.reduce((acc, item) => ({ ...acc, [item.risk]: (acc[item.risk] || 0) + 1 }), {});
  const tone = { Alto: "red", "Médio": "amber", Baixo: "green" };
  return `<div class="proposal-summary"><span class="badge violet">Revisão necessária</span><h3>${escapeHtml(record.brand)}</h3><p class="subtle">Classes pretendidas: ${escapeHtml(record.classes.join(", "))}</p><div class="risk-summary"><span class="badge red">${counts.Alto || 0} alto</span><span class="badge amber">${counts.Médio || 0} médio</span><span class="badge green">${counts.Baixo || 0} baixo</span></div><div class="candidate-list">${record.candidates.map((item) => `<div class="candidate-item"><div><strong>${escapeHtml(item.brand)}</strong><span>Classes ${escapeHtml(item.classes.join(", ") || "não informadas")} · ${escapeHtml(item.status || "status não informado")}</span><small>${escapeHtml(item.notes || "Sem observação")}</small></div><span class="badge ${tone[item.risk]}">${escapeHtml(item.risk)}</span></div>`).join("")}</div><div class="notice quiet">Reveja sinais idênticos ou semelhantes em classes iguais, afins ou complementares. Considere também titular, status, apresentação e eventuais marcas de alto renome antes de decidir pelo depósito.</div><div class="page-actions"><button class="secondary-button" data-availability-ai="${escapeHtml(record.id)}">Resumir com IA</button></div><div id="availability-ai-answer"></div></div>`;
}

function processes() {
  const result = paginate(selectProcesses(data, { query, ...processFilters }), listPages.processes);
  listPages.processes = result.page;
  const options = (values, selected) => [...new Set([...values, selected].filter(Boolean))].map(value => `<option value="${escapeHtml(value)}" ${value === selected ? "selected" : ""}>${escapeHtml(value)}</option>`).join("");
  return `<div class="page-head"><div><h2>Processos de marcas</h2><p>Gerencie depósitos, publicações, exigências, oposições e registros.</p></div><div class="page-actions"><button class="secondary-button" id="import-portfolio"><span>↥</span>Importar carteira</button><button class="primary-button" id="page-new-process"><span>＋</span>Novo processo</button></div></div>
    <div class="notice quiet">Para importar em lote, use o modelo CSV ou JSON da pasta <code>importacoes/</code>. O arquivo deve ter ao menos marca, titular/cliente, classes e, para monitoramento automático, número do processo.</div>
    <article class="panel">
      <div class="filters"><div class="filter-row"><select id="status-filter" aria-label="Status dos processos"><option value="">Todos os status</option>${options(data.processes.map(p => p.status), processFilters.status)}</select><select id="stage-filter" aria-label="Etapa dos processos"><option value="">Todas as etapas</option>${options(data.processes.map(p => p.flowStage), processFilters.stage)}</select><select id="class-filter" aria-label="Classe dos processos"><option value="">Todas as classes</option>${options([...new Set(data.processes.flatMap(p => String(p.classes || "").split(",").map(c => c.trim())))].sort((a,b) => Number(a)-Number(b)), processFilters.className)}</select></div></div>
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
  const result = paginate(selectClients(data.clients, query), listPages.clients);
  listPages.clients = result.page;
  const counts = processCountsByClient(data.processes);
  const cards = result.items.map((item) => {
    const count = counts.get(item.id) || 0;
    return `<article class="client-card"><div class="client-card-top"><div><h3>${escapeHtml(item.name)}</h3><span class="badge gray">${escapeHtml(item.profile)}</span> ${discountStatusBadge(item)}</div><button class="icon-button" title="Editar ou excluir cliente" data-client-edit="${escapeHtml(item.id)}">⋯</button></div><p>${escapeHtml(item.document)}</p><p>${escapeHtml(item.email || "E-mail não informado")}</p><p>${escapeHtml(item.phone || "Telefone não informado")}</p><div class="client-card-footer"><span>${count} processo(s)</span><span>${escapeHtml(item.contact || "Sem contato")}</span></div></article>`;
  }).join("");
  return `<div class="page-head"><div><h2>Clientes</h2><p>Titulares e contatos vinculados à carteira.</p></div><button class="primary-button" id="page-new-client"><span>＋</span>Novo cliente</button></div><section class="client-grid">${cards || '<div class="empty">Nenhum cliente encontrado.</div>'}</section>${paginationControls(result, "clients", "clientes")}`;
}

function deadlines() {
  const sorted = data.processes.filter(p => p.internalDeadline).sort((a,b) => a.internalDeadline.localeCompare(b.internalDeadline));
  const alerts = sorted.filter((item) => processRisk(item) !== "ok" || legalRisk(item) !== "ok");
  return `<div class="page-head"><div><h2>Agenda de prazos</h2><p>Datas internas antecipam a entrega e reduzem risco operacional.</p></div></div>
    <section class="alert-grid">${deadlineAlertCards(alerts)}</section>
    <article class="panel">${processTable(filterProcesses(sorted))}</article>`;
}

function documents() {
  const docs = data.documents.filter((d) => {
    const process = processById(d.processId);
    return !query || [d.name, d.type, process?.brand].join(" ").toLowerCase().includes(query.toLowerCase());
  });
  const rows = docs.map(d => `<tr><td><span class="doc-icon">▧</span></td><td><span class="brand-name">${escapeHtml(d.name)}</span><br><span class="subtle">${escapeHtml(processById(d.processId)?.brand || "Sem processo")}</span></td><td>${escapeHtml(d.type)}</td><td>${formatDate(d.date)}</td><td class="doc-actions"><button class="text-button" data-doc-edit="${escapeHtml(d.id)}">Editar</button><button class="text-button danger-text" data-doc-remove="${escapeHtml(d.id)}">Remover</button></td></tr>`).join("");
  return `<div class="page-head"><div><h2>Documentos</h2><p>Central de protocolos, GRUs, despachos e certificados.</p></div><button class="secondary-button" id="add-document">＋ Adicionar documento</button></div><article class="panel"><div class="table-wrap"><table><thead><tr><th></th><th>Arquivo / marca</th><th>Tipo</th><th>Data</th><th></th></tr></thead><tbody>${rows || '<tr><td colspan="5" class="empty">Nenhum documento encontrado.</td></tr>'}</tbody></table></div></article>`;
}

function showDocumentForm(docData) {
  editingDocumentId = docData ? docData.id : null;
  const select = document.getElementById("document-process-select");
  select.innerHTML = data.processes.map(p => `<option value="${escapeHtml(p.id)}">${escapeHtml(p.brand)} · ${escapeHtml(p.number || "pré-depósito")}</option>`).join("");
  const form = document.getElementById("document-form");
  form.reset();
  if (docData) {
    Object.entries(docData).forEach(([key, value]) => {
      if (form.elements[key]) form.elements[key].value = value || "";
    });
  }
  document.getElementById("document-modal-title").textContent = editingDocumentId ? "Editar documento" : "Adicionar documento";
  openModal("document-modal");
}

function rpi() {
  const latest = data.imports[0];
  const movements = data.movements.slice(0, 8);
  const trackedCount = data.processes.filter(item => item.number).length;
  return `<div class="page-head"><div><h2>Monitor RPI</h2><p>Importe XML oficial ou relatório JSON gerado pelo robô semanal.</p></div><div class="page-actions"><a class="link-button" href="https://revistas.inpi.gov.br/rpi/" target="_blank" rel="noreferrer">Abrir portal RPI ↗</a><button class="secondary-button" id="import-portfolio"><span>↥</span>Importar carteira</button><button class="secondary-button" id="export-tracked-portfolio"><span>⇩</span>Exportar carteira</button><button class="secondary-button" id="select-monitor-report"><span>↧</span>Importar relatório</button><button class="primary-button" id="select-rpi-file"><span>↥</span>Importar XML</button></div></div>
    <div class="notice">O XML facilita a triagem, mas não substitui a publicação oficial. Antes de cumprir prazo ou tomar decisão processual, confira o PDF da seção V de Marcas no portal da RPI.</div>
    <section class="rpi-grid" style="margin-top:15px">
      <div class="stack">
        <article class="panel"><div class="panel-header"><div><h3>Leitura de arquivo</h3><p>Processamento local: nenhum dado é enviado pela internet</p></div></div><div class="panel-body">
          <div class="upload-zone"><div><div class="upload-icon">↥</div><strong>Selecione XML ou relatório do monitor</strong><span>Use RMxxxx.xml do INPI para triagem manual ou relatorios/monitoramento-RPI-xxxx.json gerado pelo robô semanal.</span><div class="upload-actions"><button class="secondary-button" id="upload-monitor-report">Escolher relatório JSON</button><button class="primary-button" id="upload-rpi-file">Escolher arquivo XML</button></div></div></div>
        </div></article>
        <article class="panel"><div class="panel-header"><div><h3>Movimentações encontradas</h3><p>Despachos recentes vinculados à carteira</p></div></div><div class="panel-body movement-list">${movementList(movements)}</div></article>
      </div>
      <div class="stack">
        <article class="panel"><div class="panel-header"><div><h3>Carteira do robô</h3><p>${trackedCount} processo(s) numerado(s) prontos para monitoramento</p></div></div><div class="panel-body"><div class="notice quiet">A exportação gera o arquivo carteira-monitorada.json com titular, etapa, classes, prazos e último despacho. Use esse arquivo para alimentar a rotina semanal instalada no macOS.</div><button class="secondary-button full-width" id="export-tracked-portfolio-side"><span>⇩</span>Exportar carteira monitorada</button></div></article>
        <article class="panel"><div class="panel-header"><div><h3>Última importação</h3><p>${latest ? `${escapeHtml(latest.rpi)} · ${formatDate(latest.date)}` : "Nenhum XML processado"}</p></div></div><div class="panel-body">${latest ? `<div class="import-summary"><div><strong>${latest.totalProcesses}</strong><span>Processos no XML</span></div><div><strong>${latest.matches}</strong><span>Na carteira</span></div><div><strong>${latest.movements}</strong><span>Despachos</span></div></div><span class="subtle">${escapeHtml(latest.fileName)}</span>` : '<div class="empty">Importe um XML para iniciar o monitoramento.</div>'}</div></article>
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

function handleDiagnosis(event) {
  event.preventDefault();
  const values = Object.fromEntries(new FormData(event.currentTarget));
  if (values.clientId) {
    const holder = client(values.clientId);
    values.discountCategory = holder.discountCategory || suggestedDiscountCategory(holder.profile);
    values.naturalPersonNoSameSectorParticipation = holder.naturalPersonNoSameSectorParticipation || "";
    values.coHoldersEligible = holder.coHoldersEligible || "Não se aplica";
  }
  const suggestions = recommendedClasses(values);
  const record = stageFormRecord(event.currentTarget, data.diagnoses, { ...values, suggestions });
  save();
  delete event.currentTarget.dataset.stagedId;
  document.getElementById("diagnosis-result").innerHTML = diagnosisResult(record);
  document.querySelector("[data-use-diagnosis]")?.addEventListener("click", () => startProcessFromDiagnosis(record.id));
  document.querySelector("[data-diagnosis-ai]")?.addEventListener("click", () => requestDiagnosisInsight(record.id));
  document.querySelector("#diagnosis-result [data-go]")?.addEventListener("click", () => { view = "availability"; render(); });
}

function syncDiagnosisDiscountFromClient(event) {
  const holder = event.target.value ? client(event.target.value) : null;
  const form = event.target.form;
  if (!holder || !form) return;
  form.elements.discountCategory.value = holder.discountCategory || suggestedDiscountCategory(holder.profile);
  form.elements.naturalPersonNoSameSectorParticipation.value = holder.naturalPersonNoSameSectorParticipation || "";
  form.elements.coHoldersEligible.value = holder.coHoldersEligible || "Não se aplica";
}

function handleAvailability(event) {
  event.preventDefault();
  const values = Object.fromEntries(new FormData(event.currentTarget));
  const target = { brand: values.brand, classes: parseClasses(values.classes) };
  const candidates = parseAvailabilityCandidates(values.candidates).map((item) => ({ ...item, risk: availabilityRisk(target, item) }));
  const record = stageFormRecord(event.currentTarget, data.availabilityChecks, { ...target, candidates });
  availabilityPrefill = null;
  save();
  delete event.currentTarget.dataset.stagedId;
  document.getElementById("availability-result").innerHTML = availabilityResult(record);
  document.querySelector("[data-availability-ai]")?.addEventListener("click", () => requestAvailabilityInsight(record.id));
}

async function requestDiagnosisInsight(id) {
  const record = data.diagnoses.find((item) => item.id === id);
  const answer = document.getElementById("diagnosis-ai-answer");
  if (!record || !answer) return;
  answer.innerHTML = '<div class="empty">A IA está organizando os pontos de revisão...</div>';
  const question = `Para a marca ${record.brand}, cujo negócio oferece ${record.currentOffer}, com canais ${record.channels || "não informados"} e expansão ${record.expansion || "não informada"}, explique os cuidados para revisar as classes ${record.suggestions.map((item) => item.code).join(", ") || "ainda não definidas"}. Não conclua que a marca pode ser registrada; indique dados faltantes, próxima ação e fontes oficiais.`;
  answer.innerHTML = await answerQuestionWithBackend(question);
}

async function requestAvailabilityInsight(id) {
  const record = data.availabilityChecks.find((item) => item.id === id);
  const answer = document.getElementById("availability-ai-answer");
  if (!record || !answer) return;
  answer.innerHTML = '<div class="empty">A IA está preparando a síntese da triagem...</div>';
  const candidates = record.candidates.map((item) => `${item.brand} (${item.classes.join(", ") || "sem classe"}; ${item.status || "sem status"}; risco ${item.risk})`).join("; ");
  const question = `Resuma a triagem de disponibilidade para a marca ${record.brand}, pretendida nas classes ${record.classes.join(", ")}. Resultados relevantes: ${candidates}. Não declare disponibilidade ou registrabilidade. Informe risco principal, dados faltantes, próxima ação e a necessidade de conferir a base e o Manual de Marcas.`;
  answer.innerHTML = await answerQuestionWithBackend(question);
}

function startProcessFromDiagnosis(id) {
  const record = data.diagnoses.find((item) => item.id === id);
  if (!record) return;
  if (!record.clientId) {
    alert("Vincule ou cadastre o titular antes de criar o pré-processo.");
    view = "clients";
    render();
    return;
  }
  showProcessForm({ brand: record.brand, clientId: record.clientId, classes: record.suggestions.map((item) => item.code).join(", "), presentation: record.presentation, nature: "Produto e serviço", flowStage: "Busca prévia", status: "Preparação", nextAction: "Validar classes e concluir busca de anterioridade", specification: record.currentOffer, salesChannels: record.channels, geographicScope: "Brasil", priorRisk: record.knownSimilar ? "Médio" : "Não avaliado", notes: `Diagnóstico criado em ${formatDate(record.createdAt.slice(0, 10))}. Expansão: ${record.expansion || "não informada"}. Marcas semelhantes informadas: ${record.knownSimilar || "nenhuma"}.` });
}

function showProcessForm(prefill = {}, editingId = null) {
  const select = document.getElementById("process-client-select");
  if (!data.clients.length) {
    alert("Cadastre o titular em Clientes antes de criar um processo.");
    view = "clients";
    render();
    return;
  }
  select.innerHTML = data.clients.map(c => `<option value="${escapeHtml(c.id)}">${escapeHtml(c.name)}</option>`).join("");
  const form = document.getElementById("process-form");
  form.reset();
  Object.entries(prefill).forEach(([key, value]) => {
    if (form.elements[key]) form.elements[key].value = value || "";
  });
  editingProcessId = editingId || (prefill.id || null);
  form.dataset.newRecord = String(!editingProcessId);
  document.getElementById("process-modal-title").textContent = editingProcessId ? "Editar processo" : "Novo processo";
  openModal("process-modal");
}

function showDetails(id) {
  const item = processById(id);
  const relatedDocs = data.documents.filter(d => d.processId === id);
  document.getElementById("detail-content").innerHTML = `<div class="dialog-header"><div><p class="eyebrow">Processo ${escapeHtml(item.number || "em preparação")}</p><h2>${escapeHtml(item.brand)}</h2></div><button class="close-button" id="close-detail" title="Fechar">×</button></div>
    <span class="badge ${statusTone(item.status)}">${escapeHtml(item.status)}</span>
    <div class="detail-grid">
      <div class="detail-item"><span>Cliente</span><strong>${escapeHtml(client(item.clientId).name)}</strong></div>
      <div class="detail-item"><span>Classe(s)</span><strong>${escapeHtml(item.classes)}</strong></div>
      <div class="detail-item"><span>Etapa</span><strong>${escapeHtml(item.flowStage)}</strong></div>
      <div class="detail-item"><span>Apresentação</span><strong>${escapeHtml(item.presentation)}</strong></div>
      <div class="detail-item"><span>Data de depósito</span><strong>${formatDate(item.filingDate)}</strong></div>
      <div class="detail-item"><span>Última RPI</span><strong>${escapeHtml(item.lastRpi || "Sem RPI vinculada")}</strong></div>
      <div class="detail-item"><span>Último despacho</span><strong>${escapeHtml(item.lastDispatchCode || "Sem despacho")}</strong></div>
      <div class="detail-item"><span>Próxima ação</span><strong>${escapeHtml(item.nextAction)}</strong></div>
      <div class="detail-item"><span>Prazo legal</span><strong>${formatDate(item.legalDeadline)}</strong></div>
      <div class="detail-item"><span>Prazo interno</span><strong>${formatDate(item.internalDeadline)}</strong></div>
    </div>
    <p class="detail-notes">${escapeHtml(item.notes || "Sem observações.")}</p>
    <div class="panel-header"><div><h3>Documentos vinculados</h3><p>${relatedDocs.length} arquivo(s)</p></div></div>
    <div class="panel-body doc-list">${relatedDocs.map(d => `<div class="doc-item"><div class="doc-icon">▧</div><div><strong>${escapeHtml(d.name)}</strong><span>${escapeHtml(d.type)} · ${formatDate(d.date)}</span></div></div>`).join("") || '<span class="subtle">Nenhum documento vinculado.</span>'}</div>
    <div style="margin-top: 15px; padding-top: 15px; border-top: 1px solid var(--line); display: flex; gap: 8px; flex-wrap: wrap;">
      <button class="primary-button" id="edit-process-btn">✎ Editar</button>
      <button class="danger-button" id="delete-process-btn">Excluir</button>
      ${item.status === "Preparação" || item.status === "Protocolado" ? `<button class="secondary-button" id="open-gru-modal">🧾 Gerar GRU</button>` : ""}
      <button class="secondary-button" id="open-client-dashboard">Compartilhar acompanhamento por 24h</button><button class="secondary-button" id="revoke-client-links">Revogar links do cliente</button>
      <button class="secondary-button" id="open-report-modal">📄 Gerar Relatório</button>
    </div>`;
  openModal("detail-modal");
  document.getElementById("close-detail").addEventListener("click", () => closeModal("detail-modal"));

  // Editar processo
  document.getElementById("edit-process-btn").addEventListener("click", () => {
    closeModal("detail-modal");
    showProcessForm(item, item.id);
  });

  // Excluir processo
  document.getElementById("delete-process-btn").addEventListener("click", guardWorkspaceAction(() => {
    if (!confirm(`Excluir o processo "${item.brand}"? O registro será removido junto com os documentos vinculados.`)) return;
    data.processes = data.processes.filter(p => p.id !== item.id);
    data.documents = data.documents.filter(d => d.processId !== item.id);
    save();
    closeModal("detail-modal");
    if (["processes", "funnel", "dashboard", "deadlines"].includes(view)) render();
  }));
  
  // Handler para botão de GRU
  const gruButton = document.getElementById("open-gru-modal");
  if (gruButton) {
    gruButton.addEventListener("click", () => {
      closeModal("detail-modal");
      window.view = "gru";
      currentGRUProcess = item;
      window.render();
    });
  }
  
  // Handler para botão de dashboard do cliente
  const dashboardButton = document.getElementById("open-client-dashboard");
  if (dashboardButton) {
    dashboardButton.addEventListener("click", async () => {
      dashboardButton.disabled = true;
      try {
        const link = await generateClientLink(item.clientId);
        closeModal("detail-modal");
        try { await navigator.clipboard.writeText(link); alert("Link copiado! O acompanhamento é uma cópia do status atual, válida por 24 horas."); }
        catch { window.prompt("Copie o link de acompanhamento (válido por 24 horas):", link); }
      } catch (error) { alert(error.message); }
      finally { dashboardButton.disabled = false; }
    });
  }
  document.getElementById("revoke-client-links")?.addEventListener("click", async () => {
    if (!confirm("Revogar os links de acompanhamento deste cliente?")) return;
    try { await revokeClientLinks(item.clientId); alert("Links revogados."); }
    catch (error) { alert(error.message); }
  });
  
  // Handler para botão de relatório
  const reportButton = document.getElementById("open-report-modal");
  if (reportButton) {
    reportButton.addEventListener("click", () => {
      const reportHTML = generateProcessReport(item.id);
      const filename = `relatorio-${item.brand}-${Date.now()}.html`;
      saveReportHTML(reportHTML, filename);
      alert("Relatório gerado! Abra no navegador para imprimir/salvar PDF.");
    });
  }
}

async function submitAgentQuestion(form) {
  const answer = document.getElementById("agent-answer");
  answer.innerHTML = `<div class="empty">Consultando agente...</div>`;
  const values = Object.fromEntries(new FormData(form));
  const sanitizedQuestion = sanitizeAgentInput(values.question);
  if (sanitizedQuestion.length < 4) {
    answer.innerHTML = `<div class="empty">Pergunta muito curta. Digite pelo menos 4 caracteres.</div>`;
    return;
  }
  answer.innerHTML = await answerQuestionWithBackend(sanitizedQuestion, values.processId);
  bindAgentAnswerEvents(answer);
}

async function handleAgentSubmit(event) {
  event.preventDefault();
  await submitAgentQuestion(event.currentTarget);
}

function applyProcessFilters(event) {
  Object.assign(processFilters, { status: document.getElementById("status-filter").value, stage: document.getElementById("stage-filter").value, className: document.getElementById("class-filter").value });
  listPages.processes = 1;
  render();
  document.getElementById(event.currentTarget.id)?.focus();
}

function changeListPage(name, page, focusId) {
  listPages[name] = page;
  render();
  const control = document.getElementById(focusId);
  (control && !control.disabled ? control : document.getElementById(`${name}-list-summary`))?.focus();
}

function render() {
  document.getElementById("page-title").textContent = ({ dashboard: "Visão geral", diagnosis: "Diagnóstico", availability: "Disponibilidade", search: "Busca Prévia", alerts: "Alertas", gru: "GRU", antteriority: "Anterioridade", petitions: "Petições", emarcas: "e-Marcas", financial: "Financeiro", processes: "Processos", funnel: "Funil", clients: "Clientes", deadlines: "Agenda", documents: "Documentos", rpi: "Monitor RPI", agent: "Agente INPI" })[view];
  document.getElementById("app-view").innerHTML = ({ dashboard, diagnosis, availability, search: searchView, alerts: alertsView, gru: gruView, antteriority: antteriorityView, petitions: petitionsView, emarcas: emarcasView, financial: financialView, processes, funnel, clients, deadlines, documents, rpi, agent })[view]();
  document.querySelectorAll(".nav-item[data-view]").forEach((button) => button.classList.toggle("active", button.dataset.view === view));
  document.getElementById("alert-count").textContent = urgentProcesses().length;
  bindViewEvents();
  updateCloudUi();
}

function bindViewEvents() {
  document.querySelectorAll("[data-list-change]").forEach(button => button.addEventListener("click", () => changeListPage(button.dataset.listChange, Number(button.dataset.pageTarget), button.id)));
  document.querySelectorAll("[data-list-page]").forEach(select => select.addEventListener("change", () => changeListPage(select.dataset.listPage, Number(select.value), select.id)));
  document.querySelectorAll("[data-petition-type]").forEach(button => button.addEventListener("click", () => showPetitionForm(button.dataset.petitionType)));
  if (view === "gru" && currentGRUProcess) {
    const details = calculateGRUForRegistration(currentGRUProcess);
    document.getElementById("download-gru-pdf")?.addEventListener("click", () => handleDownloadGRUPDF(details));
    document.getElementById("copy-gru-details")?.addEventListener("click", () => handleCopyGRUDetails(details));
  }
  if (view === "alerts") bindAlertActions();
  document.getElementById("antteriority-form")?.addEventListener("submit", handleAntterioritySearch);
  document.getElementById("automated-search-form")?.addEventListener("submit", handleAutomatedSearch);
  if (view === "financial") bindFinancialEvents();
  document.querySelectorAll(".process-row").forEach(row => row.addEventListener("click", () => showDetails(row.dataset.id)));
  document.querySelectorAll("[data-go]").forEach(button => button.addEventListener("click", () => { view = button.dataset.go; render(); }));
  document.getElementById("page-new-process")?.addEventListener("click", () => showProcessForm());
  document.getElementById("page-new-client")?.addEventListener("click", () => showClientForm());
  document.getElementById("add-document")?.addEventListener("click", () => showDocumentForm());
  document.querySelectorAll("[data-client-edit]").forEach(btn => btn.addEventListener("click", () => showClientForm(data.clients.find(c => c.id === btn.dataset.clientEdit))));
  document.querySelectorAll("[data-doc-edit]").forEach(btn => btn.addEventListener("click", () => showDocumentForm(data.documents.find(d => d.id === btn.dataset.docEdit))));
  document.querySelectorAll("[data-doc-remove]").forEach(btn => btn.addEventListener("click", guardWorkspaceAction(() => {
    if (!confirm("Remover este documento?")) return;
    data.documents = data.documents.filter(d => d.id !== btn.dataset.docRemove);
    save();
    render();
  })));
  document.getElementById("status-filter")?.addEventListener("change", applyProcessFilters);
  document.getElementById("stage-filter")?.addEventListener("change", applyProcessFilters);
  document.getElementById("class-filter")?.addEventListener("change", applyProcessFilters);
  document.getElementById("select-rpi-file")?.addEventListener("click", selectRpiFile);
  document.getElementById("upload-rpi-file")?.addEventListener("click", selectRpiFile);
  document.getElementById("select-monitor-report")?.addEventListener("click", selectMonitorReport);
  document.getElementById("upload-monitor-report")?.addEventListener("click", selectMonitorReport);
  document.getElementById("export-tracked-portfolio")?.addEventListener("click", exportTrackedPortfolio);
  document.getElementById("export-tracked-portfolio-side")?.addEventListener("click", exportTrackedPortfolio);
  document.getElementById("import-portfolio")?.addEventListener("click", selectPortfolioImport);
  document.getElementById("diagnosis-form")?.addEventListener("submit", guardWorkspaceAction(handleDiagnosis));
  document.querySelector("#diagnosis-form [name='clientId']")?.addEventListener("change", syncDiagnosisDiscountFromClient);
  document.getElementById("availability-form")?.addEventListener("submit", guardWorkspaceAction(handleAvailability));
  document.querySelectorAll("[data-use-diagnosis]").forEach((button) => button.addEventListener("click", () => startProcessFromDiagnosis(button.dataset.useDiagnosis)));
  document.querySelectorAll("[data-diagnosis-ai]").forEach((button) => button.addEventListener("click", () => requestDiagnosisInsight(button.dataset.diagnosisAi)));
  document.querySelectorAll("[data-availability-ai]").forEach((button) => button.addEventListener("click", () => requestAvailabilityInsight(button.dataset.availabilityAi)));
  document.querySelectorAll("[data-copy-client-update]").forEach((button) => button.addEventListener("click", () => copyClientUpdate(button.dataset.copyClientUpdate)));
  document.getElementById("agent-form")?.addEventListener("submit", handleAgentSubmit);
  document.querySelectorAll("[data-agent-question]").forEach(button => button.addEventListener("click", () => {
    const form = document.getElementById("agent-form");
    form.question.value = button.dataset.agentQuestion;
    submitAgentQuestion(form);
  }));
}

function selectRpiFile() { document.getElementById("rpi-file-input").click(); }
function selectMonitorReport() { document.getElementById("monitor-report-input").click(); }
function selectPortfolioImport() { document.getElementById("portfolio-import-input").click(); }

document.querySelectorAll(".nav-item[data-view]").forEach(button => button.addEventListener("click", () => {
  view = button.dataset.view; render();
  document.querySelector(".sidebar").classList.remove("open");
  document.getElementById("mobile-menu-toggle").setAttribute("aria-expanded", "false");
}));
document.querySelectorAll("[data-close]").forEach(button => button.addEventListener("click", () => closeModal(button.dataset.close)));
document.getElementById("open-process-modal").addEventListener("click", () => showProcessForm());
document.getElementById("global-search").addEventListener("input", event => { query = event.target.value; listPages.clients = listPages.processes = 1; render(); });
document.getElementById("notification-button").addEventListener("click", () => { view = "deadlines"; render(); });
document.getElementById("cloud-auth-button").addEventListener("click", async () => {
  if (cloudUser && window.marcaFlowCloud) {
    await workspaceSession.flush();
    const message = workspaceSession.hasUnpersistedChanges
      ? "As últimas alterações estão somente na memória e serão perdidas ao sair. Exporte os dados antes de continuar. Sair mesmo assim?"
      : "Há alterações salvas apenas neste navegador. Elas continuarão disponíveis nesta conta neste dispositivo. Sair agora?";
    if (workspaceSession.snapshot()?.pending && !confirm(message)) return;
    await window.marcaFlowCloud.logout();
    return;
  }
  if (workspaceSession.hasUnpersistedChanges) {
    alert("Salve novamente ou exporte as alterações em memória antes de entrar em uma conta.");
    return;
  }
  openModal("login-modal");
});
document.getElementById("login-form").addEventListener("submit", async event => {
  event.preventDefault();
  const form = event.currentTarget;
  const error = document.getElementById("login-error");
  const values = Object.fromEntries(new FormData(form));
  error.textContent = "";
  try {
    await window.marcaFlowCloud.login(values.email, values.password);
    form.reset();
    closeModal("login-modal");
  } catch (loginError) {
    console.error(loginError);
    error.textContent = "Não foi possível entrar. Confira e-mail, senha e se o acesso foi autorizado.";
  }
});
window.addEventListener("marcaflow:auth", async event => {
  await changeAccount(event.detail.user);
});
window.addEventListener("marcaflow:cloud-ready", updateCloudUi);
window.addEventListener("marcaflow:workspace", () => { ensureCollections(); render(); });
window.addEventListener("marcaflow:sync", updateCloudUi);
window.addEventListener("marcaflow:storage-error", event => { alert(event.detail.error.message); });
window.addEventListener("online", () => { void workspaceSession.refresh(); });
window.addEventListener("storage", updateCloudUi);
window.addEventListener("beforeunload", event => {
  if (workspaceSession.snapshot()?.pending) { event.preventDefault(); event.returnValue = ""; }
});
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") void workspaceSession.refresh(); });
document.getElementById("retry-sync").addEventListener("click", guardWorkspaceAction(async () => {
  if (workspaceSession.hasUnpersistedChanges) {
    try { workspaceSession.retrySave(); }
    catch (error) { window.dispatchEvent(new CustomEvent("marcaflow:storage-error", { detail: { error } })); throw error; }
  }
  await workspaceSession.refresh(); await workspaceSession.flush();
  render();
}));
document.getElementById("use-cloud-version").addEventListener("click", async () => {
  if (!confirm("Um backup das suas alterações será baixado. Depois, a carteira será substituída pela versão da nuvem. Continuar?")) return;
  downloadJson(data, `marcaflow-alteracoes-locais-${iso()}.json`);
  await workspaceSession.refresh({ discardPending: true });
});
document.getElementById("export-legacy-data").addEventListener("click", () => {
  try { downloadJson(legacyWorkspace(), `marcaflow-dados-anteriores-${iso()}.json`); }
  catch (error) { alert(`Não foi possível recuperar os dados anteriores: ${error.message}`); }
});
document.getElementById("export-pending-draft").addEventListener("click", () => {
  const id = document.getElementById("pending-draft-select").value;
  const draft = workspaceSession.pendingDrafts().find(item => item.id === id);
  if (draft) downloadJson({ format: "marcaflow-backup", version: 2, workspace: draft.payload }, `marcaflow-rascunho-${iso()}.json`);
});
// Uma leitura iniciada em outra sessão ou substituída por nova seleção não altera a carteira.
function bindWorkspaceImport(id, importFile, errorMessage) {
  const input = document.getElementById(id);
  let selection = 0;
  input.addEventListener("change", async () => {
    const selected = ++selection;
    const file = input.files[0];
    if (!file) return;
    const version = workspaceSession.sessionVersion;
    const sessionChanged = () => version !== workspaceSession.sessionVersion || !workspaceSession.ready;
    const notifySessionChange = () => alert("A sessão da conta mudou durante a leitura. Selecione o arquivo novamente na conta correta.");
    try {
      const text = await file.text();
      if (selected !== selection) return;
      if (sessionChanged()) { notifySessionChange(); return; }
      importFile(text, file.name);
    } catch (error) {
      if (selected !== selection) return;
      if (sessionChanged()) notifySessionChange();
      else alert(`${errorMessage}: ${error.message}`);
    } finally {
      if (selected === selection) input.value = "";
    }
  });
}

bindWorkspaceImport("rpi-file-input", importRpiXml, "Não foi possível importar");
bindWorkspaceImport("monitor-report-input", importMonitorReportJson, "Não foi possível importar o relatório");
bindWorkspaceImport("portfolio-import-input", importPortfolio, "Não foi possível importar a carteira");

document.getElementById("export-data").addEventListener("click", () => {
  Backup.exportWorkspace();
});
document.getElementById("restore-data").addEventListener("click", () => document.getElementById("backup-restore-input").click());
bindWorkspaceImport("backup-restore-input", text => {
  if (!Backup.importWorkspace(text)) return;
  alert("Backup restaurado com sucesso.");
  render();
}, "Não foi possível restaurar");

document.getElementById("process-form").addEventListener("submit", guardWorkspaceAction(event => {
  event.preventDefault();
  const values = Object.fromEntries(new FormData(event.currentTarget));
  values.flowStage ||= flowStageByStatus[values.status] || "Busca prévia";
  if (editingProcessId) {
    const target = data.processes.find(p => p.id === editingProcessId);
    if (target) {
      Object.assign(target, values);
      save();
      event.currentTarget.reset();
      closeModal("process-modal");
      editingProcessId = null;
      if (event.currentTarget.dataset.newRecord === "true") view = "processes";
      if (view === "processes" || view === "funnel" || view === "dashboard") render();
      return;
    }
  }
  editingProcessId = crypto.randomUUID();
  data.processes.unshift({ id: editingProcessId, lastDispatchName: "", lastPublicationDate: "", ...values });
  listPages.clients = listPages.processes = 1;
  Object.assign(processFilters, { status: "", stage: "", className: "" });
  query = "";
  document.getElementById("global-search").value = "";
  save();
  event.currentTarget.reset();
  closeModal("process-modal");
  editingProcessId = null;
  view = "processes";
  render();
}));
document.getElementById("client-form").addEventListener("submit", guardWorkspaceAction(event => {
  event.preventDefault();
  const values = Object.fromEntries(new FormData(event.currentTarget));
  if (values.discountCategory === "a_confirmar") values.discountCategory = suggestedDiscountCategory(values.profile);
  const assessment = discountAssessment(values);
  values.discountEligible = assessment.percent ? "Sim" : values.discountCategory === "nao_elegivel" ? "Não" : "";
  if (editingClientId) {
    const target = data.clients.find(c => c.id === editingClientId);
    if (target) {
      Object.assign(target, values);
      save();
      event.currentTarget.reset();
      closeModal("client-modal");
      editingClientId = null;
      if (view === "clients") render();
      return;
    }
  }
  editingClientId = crypto.randomUUID();
  data.clients.push({ id: editingClientId, ...values });
  query = "";
  document.getElementById("global-search").value = "";
  listPages.processes = 1;
  listPages.clients = Math.ceil(data.clients.length / LIST_PAGE_SIZE);
  save();
  event.currentTarget.reset();
  closeModal("client-modal");
  editingClientId = null;
  view = "clients";
  render();
}));

function showClientForm(clientData) {
  editingClientId = clientData ? clientData.id : null;
  const form = document.getElementById("client-form");
  form.reset();
  if (clientData) {
    Object.entries(clientData).forEach(([key, value]) => {
      if (form.elements[key]) form.elements[key].value = value || "";
    });
  }
  document.getElementById("client-modal-title").textContent = editingClientId ? "Editar cliente" : "Novo cliente";
  document.getElementById("delete-client-btn").style.display = editingClientId ? "" : "none";
  openModal("client-modal");
}

document.getElementById("delete-client-btn").addEventListener("click", guardWorkspaceAction(() => {
  if (!editingClientId) return;
  const clientData = data.clients.find(c => c.id === editingClientId);
  if (!clientData) return;
  if (!confirm(`Excluir o cliente "${clientData.name}"? Os processos vinculados serão preservados.`)) return;
  data.clients = data.clients.filter(c => c.id !== editingClientId);
  data.processes.forEach(p => { if (p.clientId === editingClientId) p.clientId = ""; });
  save();
  closeModal("client-modal");
  editingClientId = null;
  view = "clients";
  render();
}));

document.getElementById("document-form").addEventListener("submit", guardWorkspaceAction(event => {
  event.preventDefault();
  const values = Object.fromEntries(new FormData(event.currentTarget));
  values.date ||= new Date().toISOString().slice(0, 10);
  if (editingDocumentId) {
    const target = data.documents.find(d => d.id === editingDocumentId);
    if (target) {
      Object.assign(target, values);
      save();
      event.currentTarget.reset();
      closeModal("document-modal");
      editingDocumentId = null;
      if (view === "documents") render();
      return;
    }
  }
  editingDocumentId = crypto.randomUUID();
  data.documents.push({ id: editingDocumentId, ...values });
  save();
  event.currentTarget.reset();
  closeModal("document-modal");
  editingDocumentId = null;
  view = "documents";
  render();
}));

ensureCollections();
render();
A11y.init();
A11y.addAriaLabels();
A11y.enableKeyboardShortcuts();
// Telemetria opt-in: não acumular eventos de contas distintas no navegador.
Analytics.enabled = false;
Backup.init();
if (window.marcaFlowCloud?.auth.currentUser) void changeAccount(window.marcaFlowCloud.auth.currentUser);

// Mobile menu toggle
document.getElementById('mobile-menu-toggle')?.addEventListener('click', () => {
  const sidebar = document.querySelector('.sidebar');
  sidebar.classList.toggle('open');
  document.getElementById('mobile-menu-toggle').setAttribute('aria-expanded', String(sidebar.classList.contains('open')));
});

// Close menu when clicking outside
document.addEventListener('click', (e) => {
  const sidebar = document.querySelector('.sidebar');
  const toggle = document.getElementById('mobile-menu-toggle');
  
  if (sidebar.classList.contains('open') && 
      !sidebar.contains(e.target) && 
      !toggle.contains(e.target)) {
    sidebar.classList.remove('open');
    toggle.setAttribute('aria-expanded', 'false');
  }
});
document.addEventListener("keydown", event => {
  if (event.key === "Escape" && document.querySelector(".sidebar").classList.contains("open")) {
    document.querySelector(".sidebar").classList.remove("open");
    const toggle = document.getElementById("mobile-menu-toggle");
    toggle.setAttribute("aria-expanded", "false"); toggle.focus();
  }
});

window.render = render;
window.view = view;
window.query = query;

// Register Service Worker for PWA
if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./service-worker.js")
      .then((registration) => {
        console.log("PWA: Service Worker registrado com sucesso", registration.scope);
        
        // Check for updates
        registration.addEventListener("updatefound", () => {
          const newWorker = registration.installing;
          newWorker.addEventListener("statechange", () => {
            if (newWorker.state === "installed" && navigator.serviceWorker.controller) {
              console.log("PWA: Nova versão disponível! Atualize a página.");
              // Could show a notification here
            }
          });
        });
      })
      .catch((error) => {
        console.error("PWA: Erro ao registrar Service Worker:", error);
      });
  });
}
