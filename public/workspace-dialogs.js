import { data, client, processById, save } from "./store.js?v=2026.12.01";
import { flowStageByStatus, formatDate, formatMoney, statusTone, suggestedDiscountCategory, discountAssessment } from "./business.js?v=2026.12.01";
import { LIST_PAGE_SIZE } from "./portfolio-list.js?v=2026.12.01";
import { escapeHtml, openModal, closeModal, guardWorkspaceAction, safeHttpUrl } from "./utils.js?v=2026.12.01";
import { generateClientLink, revokeClientLinks } from "./client-dashboard.js?v=2026.12.01";
import { generateProcessReport, saveReportHTML } from "./reports.js?v=2026.12.01";
import { appState } from "./app-state.js?v=2026.12.01";

/** Abre o diálogo de criação ou edição de processo. */
export function showProcessForm(prefill = {}, editingId = null, onNavigate) {
  const select = document.getElementById("process-client-select");
  if (!data.clients.length) {
    alert("Cadastre o titular em Clientes antes de criar um processo.");
    appState.view = "clients";
    onNavigate();
    return;
  }
  select.innerHTML = data.clients.map(c => `<option value="${escapeHtml(c.id)}">${escapeHtml(c.name)}</option>`).join("");
  const form = document.getElementById("process-form");
  form.reset();
  Object.entries(prefill).forEach(([key, value]) => {
    if (form.elements[key]) form.elements[key].value = value || "";
  });
  appState.editingProcessId = editingId || (prefill.id || null);
  form.dataset.newRecord = String(!appState.editingProcessId);
  document.getElementById("process-modal-title").textContent = appState.editingProcessId ? "Editar processo" : "Novo processo";
  openModal("process-modal");
}

/** Abre o diálogo com detalhes e ações de um processo. */
export function showDetails(id, onRender) {
  const item = processById(id);
  const relatedDocs = data.documents.filter(d => d.processId === id);
  const cleanNumber = String(item.number || "").replace(/\D/g, "");
  const relatedMovements = (data.movements || []).filter(m => m.processId === id || (cleanNumber && String(m.processNumber || "").replace(/\D/g, "") === cleanNumber));
  const relatedGrus = (data.financial?.grus || []).filter(g => g.processId === id);
  const relatedHonorarios = (data.financial?.honorarios || []).filter(h => h.processId === id);
  const docHtml = relatedDocs.map(d => {
    const safeUrl = safeHttpUrl(d.reference);
    const refPart = safeUrl ? ` · <a href="${escapeHtml(safeUrl)}" target="_blank" rel="noreferrer">Abrir link ↗</a>` : d.reference ? ` · ${escapeHtml(d.reference)}` : "";
    return `<div class="doc-item"><div class="doc-icon">▧</div><div><strong>${escapeHtml(d.name)}</strong><span>${escapeHtml(d.type)} · ${formatDate(d.date)}${refPart}</span>${d.notes ? `<small class="subtle" style="display:block">${escapeHtml(d.notes)}</small>` : ""}</div></div>`;
  }).join("") || '<span class="subtle">Nenhum documento vinculado.</span>';
  const movementsHtml = relatedMovements.slice(0, 5).map(m => `<div class="doc-item"><div class="doc-icon">↻</div><div><strong>${escapeHtml(m.rpi || "RPI")} · ${escapeHtml(m.dispatchCode || "Sem código")}</strong><span>${escapeHtml(m.dispatchName || "Despacho")} · ${formatDate(m.publicationDate || m.importedAt)}</span></div></div>`).join("") || '<span class="subtle">Nenhuma movimentação da RPI vinculada.</span>';
  const financialEntries = [
    ...relatedGrus.map(g => ({ kind: "GRU", label: g.description || g.code || "GRU", value: g.value, status: g.status === "paid" ? `Paga (${g.paymentDate || "data não informada"})` : g.status === "pending" ? `Pendente${g.dueDate ? ` · vence ${formatDate(g.dueDate)}` : ""}` : "Registrada" })),
    ...relatedHonorarios.map(h => ({ kind: "Honorário", label: h.description || h.type || "Honorário", value: h.value, status: ({ paid: "Pago", pending: "Pendente", overdue: "Vencido", cancelled: "Cancelado" })[h.status] || "Registrado" }))
  ];
  const financialHtml = financialEntries.map(f => `<div class="doc-item"><div class="doc-icon">💰</div><div><strong>${escapeHtml(f.kind)}: ${escapeHtml(f.label)}</strong><span>${formatMoney(f.value)} · ${escapeHtml(f.status)}</span></div></div>`).join("") || '<span class="subtle">Nenhum lançamento financeiro vinculado.</span>';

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
    <div class="panel-header"><div><h3>Documentos vinculados</h3><p>${relatedDocs.length} arquivo(s)</p></div><button type="button" class="text-button" id="detail-add-document">＋ Documento</button></div>
    <div class="panel-body doc-list">${docHtml}</div>
    <div class="panel-header"><div><h3>Movimentações RPI</h3><p>${relatedMovements.length} despacho(s)</p></div></div>
    <div class="panel-body doc-list">${movementsHtml}</div>
    <div class="panel-header"><div><h3>Financeiro do processo</h3><p>${financialEntries.length} lançamento(s)</p></div><button type="button" class="text-button" id="detail-open-financial">Abrir Financeiro →</button></div>
    <div class="panel-body doc-list">${financialHtml}</div>
    <div style="margin-top: 15px; padding-top: 15px; border-top: 1px solid var(--line); display: flex; gap: 8px; flex-wrap: wrap;">
      <button class="primary-button" id="edit-process-btn">✎ Editar</button>
      <button class="danger-button" id="delete-process-btn">Excluir</button>
      ${["Preparação", "Pagamento pendente", "Protocolado", "Registrado"].includes(item.status) || item.flowStage === "Renovação" ? `<button class="secondary-button" id="open-gru-modal">🧾 Gerar GRU</button>` : ""}
      <button class="secondary-button" id="open-client-dashboard">Compartilhar acompanhamento por 24h</button><button class="secondary-button" id="revoke-client-links">Revogar links do cliente</button>
      <button class="secondary-button" id="open-report-modal">📄 Gerar Relatório</button>
    </div>`;
  openModal("detail-modal");
  document.getElementById("close-detail").addEventListener("click", () => closeModal("detail-modal"));
  document.getElementById("detail-add-document")?.addEventListener("click", () => {
    closeModal("detail-modal");
    showDocumentForm({ processId: item.id, date: new Date().toISOString().slice(0, 10) });
  });
  document.getElementById("detail-open-financial")?.addEventListener("click", () => {
    closeModal("detail-modal");
    appState.view = "financial";
    Object.assign(appState.financialFilters, { kind: "", status: "", search: item.number || item.brand || "" });
    onRender();
  });
  document.getElementById("edit-process-btn").addEventListener("click", () => {
    closeModal("detail-modal");
    showProcessForm(item, item.id, onRender);
  });
  document.getElementById("delete-process-btn").addEventListener("click", guardWorkspaceAction(() => {
    if (!confirm(`Excluir o processo "${item.brand}"? O registro será removido junto com os documentos vinculados.`)) return;
    data.processes = data.processes.filter(p => p.id !== item.id);
    data.documents = data.documents.filter(d => d.processId !== item.id);
    save();
    closeModal("detail-modal");
    if (["processes", "funnel", "dashboard", "deadlines"].includes(appState.view)) onRender();
  }));
  document.getElementById("open-gru-modal")?.addEventListener("click", () => {
    closeModal("detail-modal");
    appState.view = "gru";
    appState.currentGRUProcess = item;
    appState.currentGRUService = (item.status === "Registrado" || item.flowStage === "Renovação") ? "renovacao" : "pedido_registro";
    onRender();
  });
  const dashboardButton = document.getElementById("open-client-dashboard");
  dashboardButton?.addEventListener("click", async () => {
    dashboardButton.disabled = true;
    try {
      const link = await generateClientLink(item.clientId);
      closeModal("detail-modal");
      try { await navigator.clipboard.writeText(link); alert("Link copiado! O acompanhamento é uma cópia do status atual, válida por 24 horas."); }
      catch { window.prompt("Copie o link de acompanhamento (válido por 24 horas):", link); }
    } catch (error) { alert(error.message); }
    finally { dashboardButton.disabled = false; }
  });
  document.getElementById("revoke-client-links")?.addEventListener("click", async () => {
    if (!confirm("Revogar os links de acompanhamento deste cliente?")) return;
    try { await revokeClientLinks(item.clientId); alert("Links revogados."); }
    catch (error) { alert(error.message); }
  });
  document.getElementById("open-report-modal")?.addEventListener("click", () => {
    const reportHTML = generateProcessReport(item.id);
    saveReportHTML(reportHTML, `relatorio-${item.brand}-${Date.now()}.html`);
    alert("Relatório gerado! Abra no navegador para imprimir/salvar PDF.");
  });
}

/** Abre o diálogo de criação ou edição de cliente. */
export function showClientForm(clientData) {
  appState.editingClientId = clientData ? clientData.id : null;
  const form = document.getElementById("client-form");
  form.reset();
  if (clientData) {
    Object.entries(clientData).forEach(([key, value]) => {
      if (form.elements[key]) form.elements[key].value = value || "";
    });
  }
  document.getElementById("client-modal-title").textContent = appState.editingClientId ? "Editar cliente" : "Novo cliente";
  document.getElementById("delete-client-btn").style.display = appState.editingClientId ? "" : "none";
  openModal("client-modal");
}

/** Abre o diálogo de criação ou edição de documento. */
export function showDocumentForm(docData) {
  appState.editingDocumentId = docData ? docData.id : null;
  const select = document.getElementById("document-process-select");
  select.innerHTML = data.processes.map(p => `<option value="${escapeHtml(p.id)}">${escapeHtml(p.brand)} · ${escapeHtml(p.number || "pré-depósito")}</option>`).join("");
  const form = document.getElementById("document-form");
  form.reset();
  if (docData) {
    Object.entries(docData).forEach(([key, value]) => {
      if (form.elements[key]) form.elements[key].value = value || "";
    });
  }
  document.getElementById("document-modal-title").textContent = appState.editingDocumentId ? "Editar documento" : "Adicionar documento";
  openModal("document-modal");
}

/** Registra os handlers dos formulários modais de processo, cliente e documento. */
export function bindWorkspaceDialogs({ onRender }) {
  document.getElementById("process-form").addEventListener("submit", guardWorkspaceAction(event => {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(event.currentTarget));
    values.flowStage ||= flowStageByStatus[values.status] || "Busca prévia";
    if (appState.editingProcessId) {
      const target = data.processes.find(p => p.id === appState.editingProcessId);
      if (target) {
        Object.assign(target, values);
        save();
        event.currentTarget.reset();
        closeModal("process-modal");
        appState.editingProcessId = null;
        if (event.currentTarget.dataset.newRecord === "true") appState.view = "processes";
        if (["processes", "funnel", "dashboard"].includes(appState.view)) onRender();
        return;
      }
    }
    appState.editingProcessId = crypto.randomUUID();
    data.processes.unshift({ id: appState.editingProcessId, lastDispatchName: "", lastPublicationDate: "", ...values });
    appState.listPages.clients = appState.listPages.processes = 1;
    Object.assign(appState.processFilters, { status: "", stage: "", className: "" });
    appState.query = "";
    document.getElementById("global-search").value = "";
    save();
    event.currentTarget.reset();
    closeModal("process-modal");
    appState.editingProcessId = null;
    appState.view = "processes";
    onRender();
  }));

  document.getElementById("client-form").addEventListener("submit", guardWorkspaceAction(event => {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(event.currentTarget));
    if (values.discountCategory === "a_confirmar") values.discountCategory = suggestedDiscountCategory(values.profile);
    const assessment = discountAssessment(values);
    values.discountEligible = assessment.percent ? "Sim" : values.discountCategory === "nao_elegivel" ? "Não" : "";
    if (appState.editingClientId) {
      const target = data.clients.find(c => c.id === appState.editingClientId);
      if (target) {
        Object.assign(target, values);
        save();
        event.currentTarget.reset();
        closeModal("client-modal");
        appState.editingClientId = null;
        if (appState.view === "clients") onRender();
        return;
      }
    }
    appState.editingClientId = crypto.randomUUID();
    data.clients.push({ id: appState.editingClientId, ...values });
    appState.query = "";
    document.getElementById("global-search").value = "";
    appState.listPages.processes = 1;
    appState.listPages.clients = Math.ceil(data.clients.length / LIST_PAGE_SIZE);
    save();
    event.currentTarget.reset();
    closeModal("client-modal");
    appState.editingClientId = null;
    appState.view = "clients";
    onRender();
  }));

  document.getElementById("delete-client-btn").addEventListener("click", guardWorkspaceAction(() => {
    if (!appState.editingClientId) return;
    const clientData = data.clients.find(c => c.id === appState.editingClientId);
    if (!clientData) return;
    if (!confirm(`Excluir o cliente "${clientData.name}"? Os processos vinculados serão preservados.`)) return;
    data.clients = data.clients.filter(c => c.id !== appState.editingClientId);
    data.processes.forEach(p => { if (p.clientId === appState.editingClientId) p.clientId = ""; });
    save();
    closeModal("client-modal");
    appState.editingClientId = null;
    appState.view = "clients";
    onRender();
  }));

  document.getElementById("document-form").addEventListener("submit", guardWorkspaceAction(event => {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(event.currentTarget));
    values.date ||= new Date().toISOString().slice(0, 10);
    if (appState.editingDocumentId) {
      const target = data.documents.find(d => d.id === appState.editingDocumentId);
      if (target) {
        Object.assign(target, values);
        save();
        event.currentTarget.reset();
        closeModal("document-modal");
        appState.editingDocumentId = null;
        if (appState.view === "documents") onRender();
        return;
      }
    }
    appState.editingDocumentId = crypto.randomUUID();
    data.documents.push({ id: appState.editingDocumentId, ...values });
    save();
    event.currentTarget.reset();
    closeModal("document-modal");
    appState.editingDocumentId = null;
    appState.view = "documents";
    onRender();
  }));
}
