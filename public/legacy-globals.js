import { data, client, processById, save } from "./store.js?v=2026.12.01";
import { flowStageByStatus, filterProcesses } from "./business.js?v=2026.12.01";
import { searchINPI, analyzeResults, renderSearchReport, handleAutomatedSearch, INPI_SEARCH_URL } from "./search.js?v=2026.12.01";
import { checkUpcomingAlerts, renderAlertsPanel, alertsView, requestNotificationPermission, startAlertChecker } from "./alerts.js?v=2026.12.01";
import { calculateGRUForRegistration, calculateGRUForRenewal, renderGRUPanel, handleDownloadGRUPDF, handleCopyGRUDetails } from "./gru.js?v=2026.12.01";
import { analyzeAllAgainstTarget, renderAnteriorityReport } from "./antteriority.js?v=2026.12.01";
import { petitionsView, showPetitionForm, handlePetitionSubmit } from "./petitions.js?v=2026.12.01";
import { generateClientToken, validateClientToken, getClientProcesses, renderClientDashboard, generateClientLink } from "./client-dashboard.js?v=2026.12.01";
import { syncWithEMarcas, renderSyncPanel, handleFullSync, handleIncrementalSync, handleSyncStatus } from "./emarcas.js?v=2026.12.01";
import { addHonorario, addFatura, addGRU, addGRUPaid, markGRUPaid, addExpense, calculateFinancialTotals, renderFinancialPanel, financialView, exportFinancialData } from "./financial.js?v=2026.12.01";
import { generateProcessReport, generateClientSummaryReport, saveReportHTML } from "./reports.js?v=2026.12.01";
import { appState } from "./app-state.js?v=2026.12.01";

/** Registra propriedades e funções globais esperadas por módulos legados, testes e importações. */
export function registerLegacyGlobals(renderFn) {
  Object.assign(window, {
    searchINPI, analyzeResults, renderSearchReport, handleAutomatedSearch, INPI_SEARCH_URL,
    checkUpcomingAlerts, renderAlertsPanel, alertsView, requestNotificationPermission, startAlertChecker,
    calculateGRUForRegistration, calculateGRUForRenewal, renderGRUPanel, handleDownloadGRUPDF, handleCopyGRUDetails,
    analyzeAllAgainstTarget, renderAnteriorityReport,
    petitionsView, showPetitionForm, handlePetitionSubmit,
    generateClientToken, validateClientToken, getClientProcesses, renderClientDashboard, generateClientLink,
    syncWithEMarcas, renderSyncPanel, handleFullSync, handleIncrementalSync, handleSyncStatus,
    addHonorario, addFatura, addGRU, addGRUPaid, markGRUPaid, addExpense, calculateFinancialTotals, renderFinancialPanel, financialView, exportFinancialData,
    generateProcessReport, generateClientSummaryReport, saveReportHTML,
    data, save, processById, client, flowStageByStatus, FILTER_PROCESSES: filterProcesses,
    render: renderFn
  });
  Object.defineProperty(window, "view", { configurable: true, get: () => appState.view, set: next => { appState.view = next; } });
  Object.defineProperty(window, "query", { configurable: true, get: () => appState.query, set: next => { appState.query = next; } });
}
