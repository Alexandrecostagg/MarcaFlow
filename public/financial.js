/**
 * MarcaFlow - Módulo de Faturamento + Honorários
 * Controle financeiro de processos e clientes
 */

import { data, client, save } from "./store.js?v=2026.12.01";
import { escapeHtml, downloadJson, guardWorkspaceAction } from "./utils.js?v=2026.12.01";
import { formatMoney } from "./business.js?v=2026.12.01";

function financialData() { return data.financial; }
function saveFinancialData() { save(); }
// Somar centavos inteiros evita resíduos decimais nos totais e no saldo.
function sumCents(entries, field) { return entries.reduce((sum, entry) => sum + Math.round(entry[field] * 100), 0); }
function positiveAmount(value) {
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount <= 0 || amount > 999999999) throw new Error("Informe um valor positivo e válido.");
  return Math.round(amount * 100) / 100;
}

/**
 * Adiciona honorário a um processo
 */
function addHonorario(processId, details, staged = () => {}) {
  const honorario = {
    id: crypto.randomUUID(),
    processId,
    clientId: data.processes.find(p => p.id === processId)?.clientId,
    type: details.type || "honorarios", // honorarios, consultoria, petition
    value: positiveAmount(details.value),
    description: details.description || "",
    date: details.date || new Date().toISOString().slice(0, 10),
    status: details.status || "pending" // pending, paid, cancelled
  };
  
  financialData().honorarios.push(honorario);
  staged(honorario);
  saveFinancialData();
  return honorario;
}

/**
 * Adiciona fatura
 */
function addFatura(clientId, items = [], details = {}, staged = () => {}) {
  const normalizedItems = items.map(item => ({ ...item, value: positiveAmount(item.value) }));
  const fatura = {
    id: crypto.randomUUID(),
    clientId,
    clientName: client(clientId).name,
    items: normalizedItems,
    total: sumCents(normalizedItems, "value") / 100,
    dueDate: details.dueDate || "",
    status: details.status || "pending", // pending, paid, overdue
    issueDate: new Date().toISOString().slice(0, 10)
  };
  
  financialData().faturas.push(fatura);
  staged(fatura);
  saveFinancialData();
  return fatura;
}

function formatProcessOptionLabel(process) {
  const brand = process?.brand || "Marca não informada";
  const number = process?.number ? String(process.number).trim() : "Pré-depósito";
  const classes = process?.classes ? String(process.classes).trim() : "Não informada";
  return `${brand} — Processo nº ${number} — Classe ${classes}`;
}
function findProcessById(processId) {
  if (!processId || typeof processId !== "string") return null;
  return data.processes.find(p => p.id === processId) || null;
}

/**
 * Adiciona GRU (pendente por padrão; paga exige ação explícita e data de pagamento)
 */
function addGRU(processId, details = {}, staged = () => {}) {
  const process = findProcessById(processId);
  if (!process) throw new Error("Selecione um processo válido para vincular a GRU.");
  const status = details.status === "paid" ? "paid" : "pending";
  const paymentDate = status === "paid" ? String(details.paymentDate || "").trim() : "";
  if (status === "paid" && !paymentDate) throw new Error("Informe a data de pagamento para marcar a GRU como paga.");
  const gru = {
    id: crypto.randomUUID(),
    processId: process.id,
    clientId: process.clientId || "",
    code: details.code || "",
    description: details.description || "",
    value: positiveAmount(details.value),
    dueDate: String(details.dueDate || "").trim(),
    paymentDate,
    receipt: details.receipt || "",
    status
  };

  financialData().grus.push(gru);
  staged(gru);
  saveFinancialData();
  return gru;
}

/**
 * Adiciona GRU paga
 */
function addGRUPaid(processId, details = {}, staged = () => {}) {
  return addGRU(processId, {
    ...details,
    status: "paid",
    paymentDate: details.paymentDate || new Date().toISOString().slice(0, 10)
  }, staged);
}

/**
 * Marca uma GRU pendente como paga mediante data explícita (não altera status do processo no INPI)
 */
function markGRUPaid(gruId, paymentDate, details = {}) {
  const gru = financialData().grus.find(item => item.id === gruId);
  if (!gru) throw new Error("GRU não encontrada.");
  const paidAt = String(paymentDate || "").trim();
  if (!paidAt) throw new Error("Informe a data de pagamento para marcar a GRU como paga.");
  gru.status = "paid";
  gru.paymentDate = paidAt;
  if (details.receipt !== undefined) gru.receipt = details.receipt;
  if (details.code !== undefined) gru.code = details.code;
  saveFinancialData();
  return gru;
}

/**
 * Adiciona despesa
 */
function addExpense(details, staged = () => {}) {
  const expense = {
    id: crypto.randomUUID(),
    type: details.type || "other",
    description: details.description || "",
    value: positiveAmount(details.value),
    date: details.date || new Date().toISOString().slice(0, 10),
    category: details.category || "other"
  };
  
  financialData().expenses.push(expense);
  staged(expense);
  saveFinancialData();
  return expense;
}

/**
 * Calcula totais financeiros
 */
function calculateFinancialTotals() {
  const financial = financialData();
  const honorariosTotal = sumCents(financial.honorarios.filter(item => item.status === "paid"), "value");
  const faturasTotal = sumCents(financial.faturas.filter(item => item.status === "paid"), "total");
  // Guias pendentes não entram no total pago; lançamentos antigos sem status permanecem preservados sem reclassificação.
  const grusTotal = sumCents(financial.grus.filter(item => item.status !== "pending" && item.status !== "cancelled"), "value");
  const expensesTotal = sumCents(financial.expenses, "value");
  const receivable = sumCents(financial.honorarios.filter(item => ["pending", "overdue"].includes(item.status)), "value")
    + sumCents(financial.faturas.filter(item => ["pending", "overdue"].includes(item.status)), "total");
  return {
    honorariosPaid: honorariosTotal / 100,
    honorariosPending: receivable / 100,
    faturasPaid: faturasTotal / 100,
    grusPaid: grusTotal / 100,
    expenses: expensesTotal / 100,
    netIncome: (honorariosTotal + faturasTotal - expensesTotal) / 100
  };
}

/**
 * Renderiza painel financeiro
 */
function renderFinancialPanel() {
  const totals = calculateFinancialTotals();
  const grusPending = sumCents(financialData().grus.filter(item => item.status === "pending"), "value") / 100;
  
  return `
    <div class="metric-grid" style="margin-top: 15px;">
      <div class="metric">
        <div class="metric-top"><span>Honorários Recebidos</span><span class="metric-icon">💰</span></div>
        <strong>${formatMoney(totals.honorariosPaid)}</strong>
        <small>A receber: ${formatMoney(totals.honorariosPending)}</small>
      </div>
      <div class="metric">
        <div class="metric-top"><span>Faturas Recebidas</span><span class="metric-icon">📄</span></div>
        <strong>${formatMoney(totals.faturasPaid)}</strong>
      </div>
      <div class="metric">
        <div class="metric-top"><span>GRUs Pagas</span><span class="metric-icon">🧾</span></div>
        <strong>${formatMoney(totals.grusPaid)}</strong>
        <small>Pendentes: ${formatMoney(grusPending)}</small>
      </div>
      <div class="metric">
        <div class="metric-top"><span>Despesas</span><span class="metric-icon">📉</span></div>
        <strong>${formatMoney(totals.expenses)}</strong>
      </div>
    </div>
    
    <div class="panel" style="margin-top: 15px;">
      <div class="panel-header"><div><h3>Renda Líquida</h3></div></div>
      <div class="panel-body">
        <strong style="font-size: 24px; color: #126b52;">${formatMoney(totals.netIncome)}</strong>
        <p class="subtle" style="margin-top: 5px;">Honorários + Faturas - Despesas</p>
      </div>
    </div>
    <div class="notice quiet" style="margin-top: 15px;">Guias pendentes não entram no total pago. O pagamento registrado confirma apenas a guia financeira e não significa concessão da marca pelo INPI.</div>
    
    <div class="page-actions" style="margin-top: 15px;">
      <button class="primary-button" id="add-honorario">➕ Adicionar Honorário</button>
      <button class="secondary-button" id="add-fatura">📄 Nova Fatura</button>
      <button class="secondary-button" id="add-gru">🧾 Registrar GRU</button>
      <button class="secondary-button" id="add-expense">📉 Despesa</button>
      <button class="secondary-button" id="export-financial">⇩ Exportar Dados</button>
    </div>
    
    <div id="financial-forms"></div>${renderEntries()}
  `;
}

/**
 * Renderiza view financeira
 */
function financialView() {
  return `
    <div class="page-head"><div><h2>Faturamento & Honorários</h2><p>Controle financeiro de processos e clientes.</p></div></div>
    ${renderFinancialPanel()}
  `;
}

/**
 * Exporta dados financeiros
 */
function exportFinancialData() {
  downloadJson(financialData(), `marcaflow-financial-${new Date().toISOString().slice(0, 10)}.json`);
  alert("Dados financeiros exportados!");
}

const entryKinds = { honorarios: "Honorário", faturas: "Fatura", grus: "GRU", expenses: "Despesa" };
function renderEntries() {
  const rows = Object.entries(entryKinds).flatMap(([kind, title]) => financialData()[kind].map(entry => {
    const hasProcess = ["honorarios", "grus"].includes(kind);
    const linkedProcess = hasProcess ? findProcessById(entry.processId) : null;
    const processNote = hasProcess ? `<br><span class="subtle">${escapeHtml(linkedProcess ? formatProcessOptionLabel(linkedProcess) : "Processo não identificado")}</span>` : "";
    const statusLabel = ({ paid: kind === "grus" ? "Paga" : "Pago", pending: "Pendente", cancelled: "Cancelado", overdue: "Vencido" })[entry.status] || "Registrado";
    const paymentNote = kind === "grus" && entry.paymentDate
      ? `<br><span class="subtle">Pago em ${escapeHtml(entry.paymentDate)}</span>`
      : kind === "grus" && entry.status === "pending" && entry.dueDate
        ? `<br><span class="subtle">Vence em ${escapeHtml(entry.dueDate)}</span>`
        : "";
    const markPaidBtn = kind === "grus" && entry.status === "pending" ? `<button type="button" class="secondary-button" data-gru-mark-paid="${escapeHtml(entry.id)}">Marcar como paga</button> ` : "";
    return `<tr><td>${title}</td><td>${escapeHtml(entry.description || entry.items?.map(item => item.description).join(", ") || entry.code || "—")}${processNote}</td><td>${formatMoney(entry.total ?? entry.value)}</td><td>${escapeHtml(statusLabel)}${paymentNote}</td><td>${markPaidBtn}<button type="button" class="secondary-button" data-financial-edit="${kind}:${escapeHtml(entry.id)}">Editar</button> <button type="button" class="secondary-button" data-financial-remove="${kind}:${escapeHtml(entry.id)}">Excluir</button></td></tr>`;
  }));
  return `<div class="panel"><div class="panel-header"><h3>Lançamentos</h3></div><div class="table-wrap"><table><thead><tr><th>Tipo</th><th>Descrição</th><th>Valor</th><th>Status</th><th>Ações</th></tr></thead><tbody>${rows.join("") || '<tr><td colspan="5">Nenhum lançamento.</td></tr>'}</tbody></table></div></div>`;
}
function showFinancialForm(kind, id, { markPaid = false } = {}) {
  let current = financialData()[kind].find(item => item.id === id);
  const isGru = kind === "grus";
  const needsProcess = ["honorarios", "grus"].includes(kind);
  const needsClient = kind === "faturas";
  if ((needsProcess && !data.processes.length) || (needsClient && !data.clients.length)) {
    alert(needsProcess ? "Cadastre um processo para vincular este lançamento." : "Cadastre um cliente para emitir a fatura.");
    return;
  }
  const matchedProcess = needsProcess ? findProcessById(current?.processId) : null;
  const processOptions = needsProcess ? data.processes.map(p => `<option value="${escapeHtml(p.id)}">${escapeHtml(formatProcessOptionLabel(p))}</option>`) : [];
  if (isGru) {
    const emptyLabel = current && !matchedProcess ? "Processo não identificado — selecione..." : "Selecione o processo (marca, número e classe)...";
    processOptions.unshift(`<option value="">${emptyLabel}</option>`);
  } else if (needsProcess && current && !matchedProcess) {
    processOptions.unshift('<option value="">Processo não identificado — selecione...</option>');
  }
  const options = needsProcess ? processOptions : data.clients.map(c => `<option value="${escapeHtml(c.id)}">${escapeHtml(c.name)}</option>`);
  const originalItems = kind === "faturas" && Array.isArray(current?.items) ? structuredClone(current.items) : [];
  const detailedInvoice = originalItems.length > 1;
  const invoiceItemsMarkup = detailedInvoice ? `<fieldset><legend>Itens da fatura</legend><p class="subtle">Edite cada item abaixo. O total é calculado automaticamente.</p>${originalItems.map((item, index) => `<div class="form-grid"><label>Descrição do item ${index + 1}<input required maxlength="300" name="invoice-description-${index}" value="${escapeHtml(item.description)}"></label><label>Valor do item ${index + 1} (R$)<input required type="number" min="0.01" max="999999999" step="0.01" name="invoice-value-${index}" value="${escapeHtml(item.value)}"></label></div>`).join("")}</fieldset>` : "";
  const statusSelectMarkup = isGru
    ? '<label>Status<select name="status"><option value="pending">Pendente</option><option value="paid">Paga</option></select></label>'
    : ["honorarios", "faturas"].includes(kind)
      ? '<label>Status<select name="status"><option value="pending">Pendente</option><option value="paid">Pago</option><option value="overdue">Vencido</option><option value="cancelled">Cancelado</option></select></label>'
      : "";
  const formArea = document.getElementById("financial-forms");
  formArea.innerHTML = `<form id="financial-entry-form" class="panel dialog-form"><h3>${markPaid ? "Marcar GRU como paga" : `${current ? "Editar" : "Novo"} ${entryKinds[kind].toLowerCase()}`}</h3><div class="form-grid">${needsProcess || needsClient ? `<label>${needsProcess ? "Processo" : "Cliente"}<select required name="${needsProcess ? "processId" : "clientId"}">${options.join("")}</select></label>` : ""}<label>${detailedInvoice ? "Resumo dos itens" : "Descrição"}<input required name="description" maxlength="300"></label><label>${detailedInvoice ? "Total (R$)" : "Valor (R$)"}<input required name="value" type="number" min="0.01" max="999999999" step="0.01"></label><label>${isGru ? "Data de pagamento" : "Data"}<input ${isGru ? "" : "required "}name="date" type="date"></label>${isGru ? '<label>Vencimento da guia<input name="dueDate" type="date"></label>' : ""}${statusSelectMarkup}${isGru ? '<label>Código da guia<input name="code" maxlength="40"></label><label>Referência do comprovante<input name="receipt" maxlength="300"></label>' : ""}</div>${invoiceItemsMarkup}<div class="dialog-actions"><button type="button" class="secondary-button" id="cancel-financial">Cancelar</button><button type="submit" class="primary-button">${markPaid ? "Confirmar pagamento" : "Salvar lançamento"}</button></div></form>`;
  const form = document.getElementById("financial-entry-form");
  const gruStatus = markPaid ? "paid" : (current ? (current.status || (current.paymentDate ? "paid" : "pending")) : "pending");
  const values = isGru
    ? {
        processId: matchedProcess ? matchedProcess.id : "",
        description: current?.description || "",
        value: current?.value ?? "",
        dueDate: current?.dueDate || "",
        date: current?.paymentDate || "",
        status: gruStatus,
        code: current?.code || "",
        receipt: current?.receipt || ""
      }
    : { description: current?.description || current?.items?.[0]?.description || "", value: current?.total ?? current?.value ?? "", date: current?.dueDate || current?.paymentDate || current?.date || new Date().toISOString().slice(0, 10), status: "pending", ...current };
  for (const [name, value] of Object.entries(values)) if (form.elements[name]) form.elements[name].value = value;
  if (isGru) {
    const syncDateRequirement = () => {
      form.elements.date.required = form.elements.status.value === "paid";
    };
    syncDateRequirement();
    form.elements.status.addEventListener("change", syncDateRequirement);
  }
  if (detailedInvoice) {
    form.elements.description.readOnly = true;
    form.elements.description.value = current.description || originalItems.map(item => item.description).join("; ");
    form.elements.value.readOnly = true;
    const updateTotal = () => {
      const values = originalItems.map((_, index) => ({ value: Number(form.elements[`invoice-value-${index}`].value) }));
      form.elements.value.value = values.every(item => Number.isFinite(item.value) && item.value >= 0) ? (sumCents(values, "value") / 100).toFixed(2) : "";
    };
    form.querySelector("fieldset").addEventListener("input", updateTotal);
    updateTotal();
  }
  document.getElementById("cancel-financial").addEventListener("click", () => formArea.replaceChildren());
  form.addEventListener("submit", guardWorkspaceAction(event => {
    event.preventDefault();
    const fields = Object.fromEntries(new FormData(form));
    let value, invoiceItems;
    try {
      if (detailedInvoice) {
        invoiceItems = originalItems.map((item, index) => {
          const description = fields[`invoice-description-${index}`] || "";
          if (!description.trim()) throw new Error("Informe a descrição de cada item da fatura.");
          return { ...item, description, value: positiveAmount(fields[`invoice-value-${index}`]) };
        });
        value = sumCents(invoiceItems, "value") / 100;
        originalItems.forEach((_, index) => { delete fields[`invoice-description-${index}`]; delete fields[`invoice-value-${index}`]; });
      } else {
        value = positiveAmount(fields.value);
        if (kind === "faturas") invoiceItems = [{ ...originalItems[0], description: fields.description, value }];
      }
    } catch (error) { alert(error.message); return; }
    const details = { ...fields, value, dueDate: fields.date, paymentDate: fields.date };
    if (detailedInvoice) delete details.description;
    if (needsClient) {
      const owner = data.clients.find(item => item.id === fields.clientId);
      if (!owner) { alert("Selecione um cliente válido para esta fatura."); return; }
      details.clientName = owner.name;
    }
    if (needsProcess) {
      const process = findProcessById(fields.processId);
      if (!process) { alert("Selecione um processo válido para este lançamento."); return; }
      details.processId = process.id;
      details.clientId = process.clientId || "";
    }
    if (isGru) {
      const status = fields.status === "paid" ? "paid" : "pending";
      const paymentDate = status === "paid" ? String(fields.date || "").trim() : "";
      if (status === "paid" && !paymentDate) {
        alert("Informe a data de pagamento para marcar a GRU como paga.");
        return;
      }
      details.status = status;
      details.paymentDate = paymentDate;
      details.dueDate = String(fields.dueDate || "").trim();
      delete details.date;
    }
    if (current) {
      Object.assign(current, details);
      if (kind === "faturas") { current.total = value; current.items = invoiceItems; }
      save();
    } else if (kind === "honorarios") addHonorario(fields.processId, details, entry => { current = entry; });
    else if (kind === "faturas") addFatura(fields.clientId, invoiceItems, details, entry => { current = entry; });
    else if (kind === "grus") addGRU(fields.processId, details, entry => { current = entry; });
    else addExpense(details, entry => { current = entry; });
    window.render();
  }));
  (markPaid ? form.elements.date : form.querySelector("input:not([readonly])")).focus();
}
function bindFinancialEvents() {
  for (const [id, kind] of Object.entries({ "add-honorario": "honorarios", "add-fatura": "faturas", "add-gru": "grus", "add-expense": "expenses" })) document.getElementById(id)?.addEventListener("click", () => showFinancialForm(kind));
  document.getElementById("export-financial")?.addEventListener("click", exportFinancialData);
  document.querySelectorAll("[data-gru-mark-paid]").forEach(button => button.addEventListener("click", () => showFinancialForm("grus", button.dataset.gruMarkPaid, { markPaid: true })));
  document.querySelectorAll("[data-financial-edit]").forEach(button => button.addEventListener("click", () => { const [kind, id] = button.dataset.financialEdit.split(":"); showFinancialForm(kind, id); }));
  document.querySelectorAll("[data-financial-remove]").forEach(button => button.addEventListener("click", guardWorkspaceAction(() => {
    if (!confirm("Excluir este lançamento?")) return;
    const [kind, id] = button.dataset.financialRemove.split(":");
    data.financial[kind] = data.financial[kind].filter(item => item.id !== id);
    save(); window.render();
  })));
}

// Expor para uso global
window.addHonorario = addHonorario;
window.addFatura = addFatura;
window.addGRU = addGRU;
window.addGRUPaid = addGRUPaid;
window.markGRUPaid = markGRUPaid;
window.addExpense = addExpense;
window.calculateFinancialTotals = calculateFinancialTotals;
window.renderFinancialPanel = renderFinancialPanel;
window.financialView = financialView;
window.exportFinancialData = exportFinancialData;

export {
  bindFinancialEvents,
  addHonorario,
  addFatura,
  addGRU,
  addGRUPaid,
  markGRUPaid,
  addExpense,
  formatProcessOptionLabel,
  calculateFinancialTotals,
  renderFinancialPanel,
  financialView,
  exportFinancialData
};
