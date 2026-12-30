import {prepareWatchLink,refreshVisibleCenter} from './rpi-center.js';
import { data, save, ensureCollections } from "./store.js?v=2026.12.01";
import { urgentProcesses } from "./business.js?v=2026.12.01";
import { closeModal, guardWorkspaceAction } from "./utils.js?v=2026.12.01";
import { copyClientUpdate } from "./agent.js?v=2026.12.01";
import { exportTrackedPortfolio, syncWithOwnRpiService } from "./imports.js?v=2026.12.01";
import { handleAutomatedSearch, handleOwnInpiSearch } from "./search.js?v=2026.12.01";
import { handleOwnerSearch } from './owner-search.js';
import { bindComparison } from './company-comparison.js';
import { bindAlertActions, startAlertChecker } from "./alerts.js?v=2026.12.01";
import { calculateGRUForRegistration, calculateGRUForRenewal, handleDownloadGRUPDF, handleCopyGRUDetails } from "./gru.js?v=2026.12.01";
import { showPetitionForm } from "./petitions.js?v=2026.12.01";
import { addGRU, bindFinancialEvents } from "./financial.js?v=2026.12.01";
import { generateClientSummaryReport, saveReportHTML } from "./reports.js?v=2026.12.01";
import { generateClientLink, revokeClientLinks } from "./client-dashboard.js?v=2026.12.01";
import A11y from "./a11y.js?v=2026.12.01";
import Backup from "./backup.js?v=2026.12.01";
import { appState } from "./app-state.js?v=2026.12.01";
import { VIEW_TITLES, renderViewContent } from "./main-views.js?v=2026.12.01";
import { showProcessForm, showDetails, showClientForm, showDocumentForm, bindWorkspaceDialogs } from "./workspace-dialogs.js?v=2026.12.01";
import {
  handleAntterioritySearch, handleDiagnosis, syncDiagnosisDiscountFromClient,
  handleAvailability, requestDiagnosisInsight, requestAvailabilityInsight,
  startProcessFromDiagnosis, submitAgentQuestion, handleAgentSubmit
} from "./diagnosis-actions.js?v=2026.12.01";
import { updateCloudUi, changeAccount, bindCloudAndImportEvents } from "./cloud-ui.js?v=2026.12.01";
import { registerLegacyGlobals } from "./legacy-globals.js?v=2026.12.01";

function applyProcessFilters(event) {
  Object.assign(appState.processFilters, {
    status: document.getElementById("status-filter").value,
    stage: document.getElementById("stage-filter").value,
    className: document.getElementById("class-filter").value
  });
  appState.listPages.processes = 1;
  render();
  document.getElementById(event.currentTarget.id)?.focus();
}

function changeListPage(name, page, focusId) {
  appState.listPages[name] = page;
  render();
  const control = document.getElementById(focusId);
  (control && !control.disabled ? control : document.getElementById(`${name}-list-summary`))?.focus();
}

function render() {
  document.getElementById("page-title").textContent = VIEW_TITLES[appState.view];
  document.getElementById("app-view").innerHTML = renderViewContent(appState.view);
  document.querySelectorAll(".nav-item[data-view]").forEach((button) => button.classList.toggle("active", button.dataset.view === appState.view));
  const badge=document.getElementById('alert-count');
  badge.dataset.deadlines=String(urgentProcesses().length);
  badge.textContent=Number(badge.dataset.deadlines)+appState.rpiUnread;
  bindViewEvents();
  updateCloudUi();
}

function bindViewEvents() {
  document.querySelectorAll("[data-list-change]").forEach(button => button.addEventListener("click", () => changeListPage(button.dataset.listChange, Number(button.dataset.pageTarget), button.id)));
  document.querySelectorAll("[data-list-page]").forEach(select => select.addEventListener("change", () => changeListPage(select.dataset.listPage, Number(select.value), select.id)));
  document.querySelectorAll("[data-petition-type]").forEach(button => button.addEventListener("click", () => showPetitionForm(button.dataset.petitionType)));
  if (appState.view === "gru") {
    document.getElementById("gru-process-select")?.addEventListener("change", event => {
      const selected = data.processes.find(p => p.id === event.target.value) || null;
      appState.currentGRUProcess = selected;
      appState.currentGRUService = selected && (selected.status === "Registrado" || selected.flowStage === "Renovação")
        ? "renovacao"
        : "pedido_registro";
      render();
    });
    document.getElementById("gru-service-select")?.addEventListener("change", event => {
      appState.currentGRUService = event.target.value === "renovacao" ? "renovacao" : "pedido_registro";
      render();
    });
    if (appState.currentGRUProcess) {
      const details = appState.currentGRUService === "renovacao"
        ? calculateGRUForRenewal(appState.currentGRUProcess)
        : calculateGRUForRegistration(appState.currentGRUProcess);
      document.getElementById("register-pending-gru")?.addEventListener("click", guardWorkspaceAction(() => {
        if (details.error || !(details.total > 0) || !details.processId) return;
        addGRU(details.processId, {
          code: details.code,
          description: `GRU - ${details.brand}${details.classes?.length ? ` (Classe ${details.classes.join(", ")})` : ""}`,
          value: details.total,
          status: "pending"
        });
        alert("GRU registrada como pendente no Financeiro. Informe a data de pagamento quando quitada.");
        appState.view = "financial";
        render();
      }));
      document.getElementById("download-gru-pdf")?.addEventListener("click", () => handleDownloadGRUPDF(details));
      document.getElementById("copy-gru-details")?.addEventListener("click", () => handleCopyGRUDetails(details));
    }
  }
  if (appState.view === "alerts") bindAlertActions();
  document.getElementById("antteriority-form")?.addEventListener("submit", handleAntterioritySearch);
  document.getElementById("automated-search-form")?.addEventListener("submit", handleAutomatedSearch);
  document.getElementById('owner-search-form')?.addEventListener('submit', handleOwnerSearch);
  bindComparison(document.getElementById('company-comparison-form'));
  document.getElementById("search-own-inpi-index")?.addEventListener("click", handleOwnInpiSearch);
  document.getElementById("sync-own-rpi")?.addEventListener("click", guardWorkspaceAction(async () => {
    try {
      const result = await syncWithOwnRpiService({ syncFirst: false, automatic: false, onRender: render });
      if (result && !result.configured) alert("Serviço próprio INPI não configurado (defina INPI_INDEX_URL no Pages).");
    } catch (error) { alert(error.message); }
  }));
  document.getElementById("sync-download-own-rpi")?.addEventListener("click", guardWorkspaceAction(async () => {
    try {
      const result = await syncWithOwnRpiService({ syncFirst: true, automatic: false, onRender: render });
      if (result && !result.configured) alert("Serviço próprio INPI não configurado (defina INPI_INDEX_URL no Pages).");
    } catch (error) { alert(error.message); }
  }));
  if (appState.view === "financial") bindFinancialEvents();
  document.querySelectorAll(".process-row").forEach(row => row.addEventListener("click", () => showDetails(row.dataset.id, render)));
  document.querySelectorAll("[data-go]").forEach(button => button.addEventListener("click", () => { appState.view = button.dataset.go; render(); }));
  document.getElementById("page-new-process")?.addEventListener("click", () => showProcessForm({}, null, render));
  document.getElementById("page-new-client")?.addEventListener("click", () => showClientForm());
  document.getElementById("add-document")?.addEventListener("click", () => showDocumentForm());
  document.querySelectorAll("[data-client-edit]").forEach(btn => btn.addEventListener("click", () => showClientForm(data.clients.find(c => c.id === btn.dataset.clientEdit))));
  document.querySelectorAll("[data-client-report]").forEach(btn => btn.addEventListener("click", () => {
    const owner = data.clients.find(c => c.id === btn.dataset.clientReport);
    if (!owner) return;
    const html = generateClientSummaryReport(owner.id);
    if (!html || !html.startsWith("\n    <!DOCTYPE html") && !html.includes("<!DOCTYPE html")) {
      alert(html || "Nenhum processo encontrado para este cliente.");
      return;
    }
    saveReportHTML(html, `resumo-${owner.name.toLowerCase().replace(/[^a-z0-9]+/gi, "-")}-${Date.now()}.html`);
  }));
  document.querySelectorAll("[data-doc-edit]").forEach(btn => btn.addEventListener("click", () => showDocumentForm(data.documents.find(d => d.id === btn.dataset.docEdit))));
  document.querySelectorAll("[data-doc-remove]").forEach(btn => btn.addEventListener("click", guardWorkspaceAction(() => {
    if (!confirm("Remover este documento?")) return;
    data.documents = data.documents.filter(d => d.id !== btn.dataset.docRemove);
    save();
    render();
  })));
  document.querySelectorAll("[data-client-portal]").forEach(btn => btn.addEventListener("click", async () => {
    btn.disabled = true;
    try {
      const link = await generateClientLink(btn.dataset.clientPortal);
      render();
      try { await navigator.clipboard.writeText(link); alert("Link copiado! O acompanhamento é uma cópia do status atual, válida por 24 horas."); }
      catch { window.prompt("Copie o link de acompanhamento (válido por 24 horas):", link); }
    } catch (error) { alert(error.message); }
    finally { btn.disabled = false; }
  }));
  document.querySelectorAll("[data-client-revoke-portals]").forEach(btn => btn.addEventListener("click", async () => {
    if (!confirm("Revogar os links de acompanhamento deste cliente?")) return;
    try { await revokeClientLinks(btn.dataset.clientRevokePortals); render(); alert("Links revogados."); }
    catch (error) { alert(error.message); }
  }));
  document.getElementById("doc-type-filter")?.addEventListener("change", event => {
    appState.documentFilters.type = event.target.value;
    appState.listPages.documents = 1;
    render();
    document.getElementById("doc-type-filter")?.focus();
  });
  document.getElementById("doc-process-filter")?.addEventListener("change", event => {
    appState.documentFilters.processId = event.target.value;
    appState.listPages.documents = 1;
    render();
    document.getElementById("doc-process-filter")?.focus();
  });
  document.getElementById("rpi-edition-filter")?.addEventListener("change", event => {
    appState.rpiFilters.rpi = event.target.value;
    appState.listPages.movements = 1;
    render();
    document.getElementById("rpi-edition-filter")?.focus();
  });
  document.getElementById("rpi-search-filter")?.addEventListener("input", event => {
    appState.rpiFilters.search = event.target.value;
    appState.listPages.movements = 1;
    render();
    const input = document.getElementById("rpi-search-filter");
    if (input) {
      input.focus();
      const len = input.value.length;
      input.setSelectionRange?.(len, len);
    }
  });
  document.getElementById("status-filter")?.addEventListener("change", applyProcessFilters);
  document.getElementById("stage-filter")?.addEventListener("change", applyProcessFilters);
  document.getElementById("class-filter")?.addEventListener("change", applyProcessFilters);
  document.getElementById("select-rpi-file")?.addEventListener("click", () => document.getElementById("rpi-file-input").click());
  document.getElementById("upload-rpi-file")?.addEventListener("click", () => document.getElementById("rpi-file-input").click());
  document.getElementById("select-monitor-report")?.addEventListener("click", () => document.getElementById("monitor-report-input").click());
  document.getElementById("upload-monitor-report")?.addEventListener("click", () => document.getElementById("monitor-report-input").click());
  document.getElementById("export-tracked-portfolio")?.addEventListener("click", exportTrackedPortfolio);
  document.getElementById("export-tracked-portfolio-side")?.addEventListener("click", exportTrackedPortfolio);
  document.getElementById("import-portfolio")?.addEventListener("click", () => document.getElementById("portfolio-import-input").click());
  document.getElementById("diagnosis-form")?.addEventListener("submit", guardWorkspaceAction(event => handleDiagnosis(event, render)));
  document.querySelector("#diagnosis-form [name='clientId']")?.addEventListener("change", syncDiagnosisDiscountFromClient);
  document.getElementById("availability-form")?.addEventListener("submit", guardWorkspaceAction(handleAvailability));
  document.querySelectorAll("[data-use-diagnosis]").forEach((button) => button.addEventListener("click", () => startProcessFromDiagnosis(button.dataset.useDiagnosis, render)));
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

function bindShellEvents() {
  document.querySelectorAll(".nav-item[data-view]").forEach(button => button.addEventListener("click", () => {
    appState.view = button.dataset.view;
    render();
    document.querySelector(".sidebar").classList.remove("open");
    document.getElementById("mobile-menu-toggle").setAttribute("aria-expanded", "false");
  }));
  document.querySelectorAll("[data-close]").forEach(button => button.addEventListener("click", () => closeModal(button.dataset.close)));
  document.getElementById("open-process-modal").addEventListener("click", () => showProcessForm({}, null, render));
  document.getElementById("global-search").addEventListener("input", event => {
    appState.query = event.target.value;
    appState.listPages.clients = appState.listPages.processes = appState.listPages.documents = appState.listPages.movements = 1;
    render();
  });
  document.getElementById("notification-button").addEventListener("click", () => { appState.view = "alerts"; render(); });
  document.getElementById("mobile-menu-toggle")?.addEventListener("click", () => {
    const sidebar = document.querySelector(".sidebar");
    sidebar.classList.toggle("open");
    document.getElementById("mobile-menu-toggle").setAttribute("aria-expanded", String(sidebar.classList.contains("open")));
  });
  document.addEventListener("click", (e) => {
    const sidebar = document.querySelector(".sidebar");
    const toggle = document.getElementById("mobile-menu-toggle");
    if (sidebar.classList.contains("open") && !sidebar.contains(e.target) && !toggle.contains(e.target)) {
      sidebar.classList.remove("open");
      toggle.setAttribute("aria-expanded", "false");
    }
  });
  document.addEventListener("keydown", event => {
    if (event.key === "Escape" && document.querySelector(".sidebar").classList.contains("open")) {
      document.querySelector(".sidebar").classList.remove("open");
      const toggle = document.getElementById("mobile-menu-toggle");
      toggle.setAttribute("aria-expanded", "false");
      toggle.focus();
    }
  });
}

registerLegacyGlobals(render);
bindShellEvents();
bindCloudAndImportEvents({ onRender: render });
bindWorkspaceDialogs({ onRender: render });

ensureCollections();
prepareWatchLink();
window.addEventListener('hashchange',()=>{
  if(window.location.hash.startsWith('#monitorar=')){prepareWatchLink();render();}
});
render();
startAlertChecker();
setInterval(refreshVisibleCenter,30*60*1000).unref?.();
A11y.init();
A11y.addAriaLabels();
A11y.enableKeyboardShortcuts();
Backup.init();
if (window.marcaFlowCloud?.auth.currentUser) void changeAccount(window.marcaFlowCloud.auth.currentUser);

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./service-worker.js")
      .then((registration) => {
        console.log("PWA: Service Worker registrado com sucesso", registration.scope);
        registration.addEventListener("updatefound", () => {
          const newWorker = registration.installing;
          newWorker.addEventListener("statechange", () => {
            if (newWorker.state === "installed" && navigator.serviceWorker.controller) {
              console.log("PWA: Nova versão disponível! Atualize a página.");
            }
          });
        });
      })
      .catch((error) => {
        console.error("PWA: Erro ao registrar Service Worker:", error);
      });
  });
}
