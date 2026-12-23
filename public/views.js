import {
  data, client, processById
} from "./store.js?v=2026.12.01";
import {
  flowStageByStatus, funnelStages, riskLabels,
  formatDate, daysUntil, statusTone, urgentProcesses,
  processRisk, legalRisk, riskTone, formatMoney,
  suggestedDiscountCategory, discountAssessment,
  discountCategoryOptions, discountStatusBadge,
  classByCode, recommendedClasses, calculateEstimate,
  availabilityRisk, parseClasses, filterProcesses,
  addDays
} from "./business.js?v=2026.12.01";
import { escapeHtml } from "./utils.js?v=2026.12.01";

function metric(label, value, note, icon) {
  return `<article class="metric"><div class="metric-top"><span>${label}</span><span class="metric-icon">${icon}</span></div><strong>${value}</strong><small>${note}</small></article>`;
}

function processRows(items) {
  if (!items.length) return `<tr><td colspan="7" class="empty">Nenhum processo encontrado.</td></tr>`;
  const clientNames = new Map(data.clients.map(item => [item.id, item.name]));
  return items.map((item) => {
    const deadlineDays = daysUntil(item.internalDeadline);
    const deadlineClass = deadlineDays < 0 ? "deadline overdue" : "deadline";
    const deadline = item.internalDeadline ? formatDate(item.internalDeadline) : "Sem prazo";
    return `<tr data-id="${escapeHtml(item.id)}" class="process-row">
      <td><button type="button" class="text-button brand-name" aria-label="Abrir processo ${escapeHtml(item.brand)}">${escapeHtml(item.brand)}</button><br><span class="subtle">${escapeHtml(clientNames.get(item.clientId) ?? "Cliente não informado")}</span></td>
      <td>${item.number ? escapeHtml(item.number) : '<span class="subtle">Pré-depósito</span>'}</td>
      <td>${escapeHtml(item.classes)}</td>
      <td>${escapeHtml(item.flowStage)}</td>
      <td><span class="badge ${statusTone(item.status)}">${escapeHtml(item.status)}</span></td>
      <td>${escapeHtml(item.nextAction)}</td>
      <td class="${item.internalDeadline ? deadlineClass : ""}">${deadline}</td>
    </tr>`;
  }).join("");
}

function processTable(items) {
  return `<div class="table-wrap"><table><thead><tr><th>Marca / cliente</th><th>Processo</th><th>Classe</th><th>Etapa</th><th>Status</th><th>Próxima ação</th><th>Prazo interno</th></tr></thead><tbody>${processRows(items)}</tbody></table></div>`;
}

function pendingGruAlerts() {
  const processMap = new Map(data.processes.map(p => [p.id, p]));
  return (data.financial?.grus || [])
    .filter(gru => gru.status === "pending" && gru.dueDate && daysUntil(gru.dueDate) <= 7)
    .map(gru => {
      const linked = processMap.get(gru.processId);
      return {
        brand: linked?.brand || gru.description || "GRU pendente",
        nextAction: `Pagar GRU (${formatMoney(gru.value)})`,
        internalDeadline: gru.dueDate
      };
    });
}

function deadlineList(items) {
  const combined = [...items, ...pendingGruAlerts()].sort((a, b) => daysUntil(a.internalDeadline) - daysUntil(b.internalDeadline));
  if (!combined.length) return `<div class="empty">Nenhum prazo próximo.</div>`;
  return combined.slice(0, 5).map((item) => {
    const days = daysUntil(item.internalDeadline);
    const label = days < 0 ? `${Math.abs(days)}d atrasado` : days === 0 ? "Hoje" : `${days}d`;
    return `<div class="timeline-item"><div class="timeline-date ${days <= 2 ? "urgent" : ""}">${label}</div><div><strong>${escapeHtml(item.nextAction)}</strong><span>${escapeHtml(item.brand)} · ${formatDate(item.internalDeadline)}</span></div></div>`;
  }).join("");
}

function alertList() {
  const alerts = [...urgentProcesses(), ...pendingGruAlerts()].sort((a, b) => daysUntil(a.internalDeadline) - daysUntil(b.internalDeadline));
  if (!alerts.length) return `<div class="empty">Nenhum alerta crítico.</div>`;
  return alerts.slice(0, 4).map((item) => `<div class="alert-item"><div class="alert-icon">!</div><div><strong>${escapeHtml(item.brand)}</strong><span>${escapeHtml(item.nextAction)} · prazo ${formatDate(item.internalDeadline)}</span></div></div>`).join("");
}

function deadlineAlertCards(items) {
  if (!items.length) return `<article class="panel"><div class="empty">Nenhum prazo em alerta.</div></article>`;
  return items.slice(0, 6).map((item) => {
    const internal = processRisk(item);
    const legal = legalRisk(item);
    return `<article class="alert-card ${riskTone(internal)}">
      <div><span class="badge ${riskTone(internal)}">${riskLabels[internal]}</span><h3>${escapeHtml(item.brand)}</h3><p>${escapeHtml(item.nextAction)}</p></div>
      <div class="alert-card-dates"><span>Interno: ${formatDate(item.internalDeadline)}</span><span>Legal: ${formatDate(item.legalDeadline)}</span><span>Risco legal: ${riskLabels[legal]}</span></div>
    </article>`;
  }).join("");
}

function movementList(items) {
  if (!items.length) return `<div class="empty">Nenhuma movimentação importada.</div>`;
  return items.map(item => `<div class="movement"><div class="movement-top"><strong>${escapeHtml(item.brand)}</strong><span class="badge ${escapeHtml(item.tone)}">${escapeHtml(item.rpi)}</span></div><span>${escapeHtml(item.dispatchName)}</span><span>${escapeHtml(item.processNumber)} · importado em ${formatDate(item.importedAt)}</span>${item.complementaryText ? `<span class="subtle">${escapeHtml(item.complementaryText)}</span>` : ""}<div class="movement-footer"><div class="movement-code">${escapeHtml(item.dispatchCode)}</div><button class="text-button" data-copy-client-update="${escapeHtml(item.id)}">Copiar atualização ao cliente</button></div></div>`).join("");
}

function knowledgeSources() {
  return (window.marcaFlowKnowledge || []).map(item => `<a class="source-card" href="${escapeHtml(item.url)}" target="_blank" rel="noreferrer"><strong>${escapeHtml(item.title)}</strong><span>${escapeHtml(item.source)}</span></a>`).join("");
}

function paginationControls(result, name, label) {
  const noun = result.total === 1 ? label.slice(0, -1) : label;
  return `<nav class="list-pagination" aria-label="Paginação de ${label}">
    <span id="${name}-list-summary" class="subtle" role="status" tabindex="-1">Mostrando ${result.from}–${result.to} de ${result.total} ${noun}</span>
    <div class="pagination-actions">
      <button type="button" id="${name}-page-previous" class="secondary-button" data-list-change="${name}" data-page-target="${result.page - 1}" ${result.page === 1 ? "disabled" : ""} aria-label="Página anterior de ${label}">Anterior</button>
      <label class="pagination-select"><span>Página</span><select id="${name}-page-select" data-list-page="${name}" aria-label="Página de ${label}" ${result.pages === 1 ? "disabled" : ""}>${Array.from({ length: result.pages }, (_, index) => `<option value="${index + 1}" ${index + 1 === result.page ? "selected" : ""}>${index + 1}</option>`).join("")}</select><span>de ${result.pages}</span></label>
      <button type="button" id="${name}-page-next" class="secondary-button" data-list-change="${name}" data-page-target="${result.page + 1}" ${result.page === result.pages ? "disabled" : ""} aria-label="Próxima página de ${label}">Próxima</button>
    </div></nav>`;
}

export { metric, processRows, processTable, deadlineList, alertList, deadlineAlertCards, movementList, knowledgeSources, paginationControls };
