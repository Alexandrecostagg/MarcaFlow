// Estado compartilhado da interface (navegação, paginação, filtros e edição ativa).
export const appState = {
  view: "dashboard",
  query: "",
  cloudUser: null,
  availabilityPrefill: null,
  editingProcessId: null,
  editingClientId: null,
  editingDocumentId: null,
  currentGRUProcess: null,
  listPages: { clients: 1, processes: 1 },
  processFilters: { status: "", stage: "", className: "" }
};

/** Reinicia estado transitório de telas e formulários na troca de conta. */
export function resetAccountUiState(user) {
  appState.cloudUser = user;
  appState.editingProcessId = null;
  appState.editingClientId = null;
  appState.editingDocumentId = null;
  appState.currentGRUProcess = null;
  appState.view = "dashboard";
  appState.query = "";
  appState.listPages.clients = 1;
  appState.listPages.processes = 1;
  Object.assign(appState.processFilters, { status: "", stage: "", className: "" });
}
