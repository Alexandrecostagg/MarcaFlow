import {centerView,bindCenter} from './rpi-center.js';
/**
 * MarcaFlow - Módulo de Alertas Proativos
 * Notificações push, email e integração com Google Calendar
 */

import { data, client, save } from "./store.js?v=2026.12.01";
import { daysUntil, processRisk, legalRisk, riskLabels, formatDate } from "./business.js?v=2026.12.01";
import { escapeHtml, guardWorkspaceAction } from "./utils.js?v=2026.12.01";

const ALERT_THRESHOLDS = [55, 50, 45, 40, 30, 21, 14, 7, 5, 3, 2, 1, 0];
let alertCheckerTimer = null;
const notifiedAlertKeys = new Set();

/**
 * Configuração de alertas do usuário
 */
function alertConfig() { return data.alertConfig ||= loadAlertConfig(); }

function loadAlertConfig() {
  try {
    if (data.alertConfig) return data.alertConfig;
  } catch (error) {
    console.warn("Erro ao carregar config de alertas:", error);
  }
  return {
    enabled: true,
    channels: { push: true, email: false, calendar: true },
    thresholds: [...ALERT_THRESHOLDS],
    processIds: [] // Vazio = todos os processos
  };
}

function saveAlertConfig() {
  save();
}

function deadlineRisk(daysLeft) {
  if (daysLeft < 0) return "overdue";
  if (daysLeft === 0) return "today";
  if (daysLeft <= 2) return "critical";
  if (daysLeft <= 7) return "warning";
  return "ok";
}

function generateGruDueAlertMessage(brand, processLabel, daysLeft) {
  if (daysLeft < 0) {
    return `⚠️ GRU VENCIDA! Guia de ${brand} (${processLabel}) venceu há ${Math.abs(daysLeft)} dia(s). Sem pagamento tempestivo no ia-Marcas, o pedido é considerado inexistente (art. 157 da LPI).`;
  }
  if (daysLeft === 0) {
    return `🔴 GRU VENCE HOJE! Guia de ${brand} (${processLabel}) vence hoje. Confira e pague até a data limite.`;
  }
  return `🟡 GRU PENDENTE! Guia de ${brand} (${processLabel}) vence em ${daysLeft} dia(s).`;
}

/**
 * Verifica processos com prazos próximos e gera alertas
 * @returns {Array} Lista de alertas gerados
 */
function checkUpcomingAlerts() {
  const config = alertConfig();
  if (!config.enabled) return [];

  const thresholds = Array.isArray(config.thresholds) && config.thresholds.length ? config.thresholds : ALERT_THRESHOLDS;
  const scopedIds = Array.isArray(config.processIds) ? config.processIds : [];
  const alerts = [];

  data.processes.forEach(process => {
    // Verifica se deve monitorar este processo
    if (scopedIds.length > 0 && !scopedIds.includes(process.id)) {
      return;
    }

    // Verifica prazo interno
    if (process.internalDeadline) {
      const daysLeft = daysUntil(process.internalDeadline);
      const risk = processRisk(process);

      if (thresholds.includes(daysLeft) || risk !== "ok") {
        alerts.push({
          type: "internal",
          processId: process.id,
          brand: process.brand,
          client: client(process.clientId).name,
          deadline: process.internalDeadline,
          daysLeft,
          risk,
          action: process.nextAction,
          message: generateInternalAlertMessage(process, daysLeft, risk)
        });
      }
    }

    // Verifica prazo legal
    if (process.legalDeadline) {
      const daysLeft = daysUntil(process.legalDeadline);
      const risk = legalRisk(process);

      if (thresholds.includes(daysLeft) || risk !== "ok") {
        alerts.push({
          type: "legal",
          processId: process.id,
          brand: process.brand,
          client: client(process.clientId).name,
          deadline: process.legalDeadline,
          daysLeft,
          risk,
          action: process.nextAction,
          message: generateLegalAlertMessage(process, daysLeft, risk)
        });
      }
    }
  });

  (data.financial?.grus || []).forEach(gru => {
    if (gru.status !== "pending" || !gru.dueDate) return;
    if (scopedIds.length > 0 && !scopedIds.includes(gru.processId)) return;
    const daysLeft = daysUntil(gru.dueDate);
    const risk = deadlineRisk(daysLeft);
    if (thresholds.includes(daysLeft) || risk !== "ok") {
      const linked = data.processes.find(p => p.id === gru.processId);
      const brand = linked?.brand || gru.description || "GRU pendente";
      const processLabel = linked ? `Processo ${linked.number || "pré-depósito"} · Classe ${linked.classes || "N/A"}` : "Processo não identificado";
      alerts.push({
        type: "gru_due",
        gruId: gru.id,
        processId: gru.processId || gru.id,
        brand,
        client: client(gru.clientId || linked?.clientId).name,
        deadline: gru.dueDate,
        daysLeft,
        risk,
        action: `Pagar GRU pendente (${processLabel})`,
        message: generateGruDueAlertMessage(brand, processLabel, daysLeft)
      });
    }
  });

  // Ordena por urgência (menor daysLeft primeiro)
  alerts.sort((a, b) => a.daysLeft - b.daysLeft);
  return alerts;
}

/**
 * Gera mensagem de alerta para prazo interno
 */
function generateInternalAlertMessage(process, daysLeft) {
  if (daysLeft < 0) {
    return `⚠️ PRAZO VENCIDO! Prazo interno da marca ${process.brand} venceu há ${Math.abs(daysLeft)} dia(s). Ação: ${process.nextAction}.`;
  }
  if (daysLeft === 0) {
    return `🔴 PRAZO HOJE! Prazo interno da marca ${process.brand} vence hoje. Ação: ${process.nextAction}.`;
  }
  if (daysLeft <= 2) {
    return `🔴 PRAZO CRÍTICO! Prazo interno da marca ${process.brand} vence em ${daysLeft} dia(s). Ação: ${process.nextAction}.`;
  }
  if (daysLeft <= 7) {
    return `🟡 PRAZO ATENÇÃO! Prazo interno da marca ${process.brand} vence em ${daysLeft} dias. Ação: ${process.nextAction}.`;
  }
  return `📅 PRAZO LEMBRETE! Prazo interno da marca ${process.brand} vence em ${daysLeft} dias. Ação: ${process.nextAction}.`;
}

/**
 * Gera mensagem de alerta para prazo legal
 */
function generateLegalAlertMessage(process, daysLeft) {
  if (daysLeft < 0) {
    return `⚠️ PRAZO LEGAL VENCIDO! Prazo legal da marca ${process.brand} venceu há ${Math.abs(daysLeft)} dia(s). Risco de preclusão!`;
  }
  if (daysLeft === 0) {
    return `🔴 PRAZO LEGAL HOJE! Prazo legal da marca ${process.brand} vence hoje. Decida imediatamente!`;
  }
  if (daysLeft <= 2) {
    return `🔴 PRAZO LEGAL CRÍTICO! Prazo legal da marca ${process.brand} vence em ${daysLeft} dia(s). Preclusão iminente!`;
  }
  if (daysLeft <= 7) {
    return `🟡 PRAZO LEGAL ATENÇÃO! Prazo legal da marca ${process.brand} vence em ${daysLeft} dias.`;
  }
  return `📅 PRAZO LEGAL LEMBRETE! Prazo legal da marca ${process.brand} vence em ${daysLeft} dias.`;
}

/**
 * Envia notificação push (se suportado)
 */
async function sendPushNotification(alert) {
  if (!alertConfig().channels.push) return false;
  if (!("Notification" in window)) return false;
  if (Notification.permission !== "granted") return false;

  try {
    const notification = new Notification(`MarcaFlow: ${alert.risk === "overdue" ? "VENCIDO" : alert.daysLeft + " dias"}`, {
      body: alert.message,
      icon: "./assets/icon-192.svg",
      tag: `marcaflow-${alert.gruId || alert.processId}:${alert.type}`
    });

    notification.onclick = () => {
      window.focus();
      window.view = "deadlines";
      window.render?.();
    };

    return true;
  } catch (error) {
    console.error("Erro ao enviar notificação push:", error);
    return false;
  }
}

/**
 * Gera link para Google Calendar
 */
function generateCalendarLink(alert) {
  const startDate = new Date(`${alert.deadline}T09:00:00`);
  const endDate = new Date(`${alert.deadline}T17:00:00`);
  const typeTitle = ({ internal: "Prazo Interno", legal: "Prazo Legal", gru_due: "Vencimento GRU" })[alert.type] || "Prazo";

  const params = new URLSearchParams({
    action: "TEMPLATE",
    text: `MarcaFlow: ${alert.action} - ${alert.brand}`,
    details: `Processo: ${alert.processId}\nCliente: ${alert.client}\nTipo: ${typeTitle}\nRisco: ${riskLabels[alert.risk]}\n\nPrazo: ${formatDate(alert.deadline)}\n\n${alert.message}`,
    dates: `${formatCalendarDate(startDate, "090000")}/${formatCalendarDate(endDate, "170000")}`,
    location: "MarcaFlow - Gestão INPI"
  });

  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

/**
 * Formata data para URL do Google Calendar
 */
function formatCalendarDate(date, time = "090000") {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}${month}${day}T${time}`;
}

/**
 * Gera HTML do painel de alertas
 */
function renderAlertsPanel() {
  const config = alertConfig();
  if (!config.enabled) {
    return '<div class="notice">Alertas proativos estão desativados na configuração abaixo.</div>';
  }
  const alerts = checkUpcomingAlerts();

  if (!alerts.length) {
    return '<div class="empty">Nenhum alerta pendente para os critérios configurados. Todos os prazos estão em dia!</div>';
  }

  const riskTone = {
    overdue: "red",
    today: "red",
    critical: "red",
    warning: "amber",
    ok: "green"
  };

  const typeLabel = type => ({ internal: "Interno", legal: "Legal", gru_due: "Vencimento GRU" })[type] || "Prazo";

  return `
    <div class="alert-grid" style="margin-top: 15px;">
      ${alerts.map(alert => {
        const alertKey = `${escapeHtml(alert.gruId || alert.processId)}:${alert.type}`;
        return `
        <article class="alert-card ${riskTone[alert.risk] || 'gray'}">
          <div>
            <span class="badge ${riskTone[alert.risk] || 'gray'}">${alert.risk === "overdue" ? "VENCIDO" : alert.daysLeft + "d"}</span>
            <h3>${escapeHtml(alert.brand)}</h3>
            <p>${escapeHtml(alert.action)}</p>
          </div>
          <div class="alert-card-dates">
            <span>${typeLabel(alert.type)}: ${formatDate(alert.deadline)}</span>
            <span>${escapeHtml(alert.client)}</span>
            ${config.channels.calendar ? `<button type="button" class="text-button" data-calendar-alert="${alertKey}">📅 Google Calendar</button>` : ""}
            <button type="button" class="text-button" data-copy-alert="${alertKey}">📋 Copiar</button>
          </div>
        </article>`;
      }).join("")}
    </div>
    <div class="notice quiet" style="margin-top: 15px;">
      <strong>Total:</strong> ${alerts.length} alerta(s) |
      <strong>Urgentes:</strong> ${alerts.filter(a => ["overdue", "today", "critical"].includes(a.risk)).length} |
      <strong>Atenção:</strong> ${alerts.filter(a => a.risk === "warning").length}
    </div>
  `;
}

function parseThresholdsInput(value) {
  const parsed = String(value || "")
    .split(",")
    .map(item => Number(item.trim()))
    .filter(num => Number.isInteger(num) && num >= 0 && num <= 3650);
  return parsed.length ? [...new Set(parsed)].sort((a, b) => b - a) : [...ALERT_THRESHOLDS];
}

/**
 * Handler para botões de ação de alertas
 */
function bindAlertActions() {
  bindCenter(document.getElementById('rpi-center'));
  document.getElementById("request-notification-permission")?.addEventListener("click", requestNotificationPermission);
  document.getElementById("alert-config-form")?.addEventListener("submit", guardWorkspaceAction(event => {
    event.preventDefault();
    const form = event.currentTarget;
    const config = alertConfig();
    config.enabled = Boolean(form.elements.enabled.checked);
    config.channels = {
      ...config.channels,
      push: Boolean(form.elements.push.checked),
      calendar: Boolean(form.elements.calendar.checked)
    };
    config.thresholds = parseThresholdsInput(form.elements.thresholds.value);
    const select = form.elements.processIds;
    config.processIds = select ? Array.from(select.selectedOptions).map(opt => opt.value).filter(Boolean) : [];
    saveAlertConfig();
    window.render?.();
  }));
  document.getElementById("reset-alert-process-filter")?.addEventListener("click", () => {
    const select = document.querySelector("#alert-config-form [name='processIds']");
    if (select) Array.from(select.options).forEach(opt => { opt.selected = false; });
  });
  document.querySelectorAll("[data-calendar-alert]").forEach(button => {
    button.addEventListener("click", () => {
      const [id, type] = button.dataset.calendarAlert.split(":");
      const alerts = checkUpcomingAlerts();
      const alert = alerts.find(a => (a.gruId || a.processId) === id && a.type === type);
      if (alert) {
        const calendarUrl = generateCalendarLink(alert);
        window.open(calendarUrl, "_blank");
      }
    });
  });

  document.querySelectorAll("[data-copy-alert]").forEach(button => {
    button.addEventListener("click", () => {
      const [id, type] = button.dataset.copyAlert.split(":");
      const alerts = checkUpcomingAlerts();
      const alert = alerts.find(a => (a.gruId || a.processId) === id && a.type === type);
      if (alert) {
        navigator.clipboard?.writeText(alert.message).then(() => {
          window.alert("Alerta copiado para a área de transferência!");
        }).catch(() => {
          window.prompt("Copie o alerta:", alert.message);
        });
      }
    });
  });
}

/**
 * Renderiza view de alertas
 */
function alertsView() {
  const config = alertConfig();
  const thresholdsText = (Array.isArray(config.thresholds) && config.thresholds.length ? config.thresholds : ALERT_THRESHOLDS).join(", ");
  const scopedIds = new Set(Array.isArray(config.processIds) ? config.processIds : []);
  const processOptions = data.processes.map(process => `<option value="${escapeHtml(process.id)}" ${scopedIds.has(process.id) ? "selected" : ""}>${escapeHtml(process.brand)} — ${escapeHtml(process.number || "Pré-depósito")}</option>`).join("");

  return `
    <div class="page-head"><div><h2>Alertas Proativos</h2><p>Monitore prazos internos, legais e vencimentos de GRUs com antecedência.</p></div></div>
    ${centerView()}
    <div class="notice quiet">
      <strong>Prazos da carteira</strong>
      Alertas: ${config.enabled ? "Ativos" : "Pausados"} |
      Push navegador: ${config.channels.push ? "✅" : "❌"} |
      Google Calendar: ${config.channels.calendar ? "✅" : "❌"}
      <span class="subtle" style="display:block;margin-top:4px;">Notificações automáticas por e-mail exigem servidor SMTP e não são enviadas por este aplicativo.</span>
    </div>
    ${renderAlertsPanel()}
    <article class="panel" style="margin-top: 15px;">
      <div class="panel-header"><div><h3>Configurar alertas</h3><p>Defina canais, dias de antecedência e escopo de processos</p></div></div>
      <div class="panel-body">
        <form id="alert-config-form" class="agent-form">
          <div class="form-grid">
            <label><input type="checkbox" name="enabled" ${config.enabled ? "checked" : ""} /> <span>Ativar alertas proativos</span></label>
            <label><input type="checkbox" name="push" ${config.channels.push ? "checked" : ""} /> <span>Notificações no navegador (Push)</span></label>
            <label><input type="checkbox" name="calendar" ${config.channels.calendar ? "checked" : ""} /> <span>Exibir atalho Google Calendar</span></label>
            <label><span>Antecedência (dias, separados por vírgula)</span><input name="thresholds" value="${escapeHtml(thresholdsText)}" /></label>
          </div>
          ${data.processes.length ? `<label><span>Processos monitorados (nenhum selecionado = todos)</span><select name="processIds" multiple size="${Math.min(4, Math.max(2, data.processes.length))}">${processOptions}</select></label>` : ""}
          <div class="page-actions">
            <button type="submit" class="primary-button">Salvar configurações de alerta</button>
            ${data.processes.length ? '<button type="button" class="secondary-button" id="reset-alert-process-filter">Monitorar todos</button>' : ""}
            <button type="button" class="secondary-button" id="request-notification-permission">🔔 Ativar notificações</button>
          </div>
        </form>
      </div>
    </article>
  `;
}

/**
 * Handler para solicitar permissão de notificações
 */
function requestNotificationPermission() {
  if (!("Notification" in window)) {
    alert("Este navegador não suporta notificações push.");
    return;
  }
  if (Notification.permission === "granted") {
    alert("Notificações já estão ativadas!");
    return;
  }
  if (Notification.permission !== "denied") {
    Notification.requestPermission().then(permission => {
      if (permission === "granted") {
        alert("Notificações ativadas! Você receberá alertas no navegador.");
        alertConfig().channels.push = true;
        saveAlertConfig();
        window.render?.();
      }
    });
  }
}

function notifyUrgentAlertOnce() {
  const config = alertConfig();
  if (!config.enabled || !config.channels.push) return;
  const alerts = checkUpcomingAlerts();
  const next = alerts.find(item => !notifiedAlertKeys.has(`${item.gruId || item.processId}:${item.type}:${item.deadline}`));
  if (!next) return;
  void sendPushNotification(next).then(sent => {
    if (sent) notifiedAlertKeys.add(`${next.gruId || next.processId}:${next.type}:${next.deadline}`);
  });
}

/**
 * Verifica alertas periodicamente
 */
function startAlertChecker() {
  if (alertCheckerTimer) return alertCheckerTimer;
  alertCheckerTimer = setInterval(notifyUrgentAlertOnce, 5 * 60 * 1000);
  alertCheckerTimer.unref?.();
  notifyUrgentAlertOnce();
  return alertCheckerTimer;
}

// Expor para uso global
window.checkUpcomingAlerts = checkUpcomingAlerts;
window.renderAlertsPanel = renderAlertsPanel;
window.alertsView = alertsView;
window.requestNotificationPermission = requestNotificationPermission;
window.startAlertChecker = startAlertChecker;

export {
  checkUpcomingAlerts,
  renderAlertsPanel,
  alertsView,
  requestNotificationPermission,
  startAlertChecker,
  generateCalendarLink,
  alertConfig,
  bindAlertActions,
  saveAlertConfig
};
